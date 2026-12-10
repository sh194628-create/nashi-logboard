// supabase/functions/get-board-data/index.ts
// 所属有効確認済みメンバーにのみ、ボード投稿（短寿命署名URL付）・お題・ログ・4種ランキング・最新バージョンを返却

import { handlePreflight, jsonResponse, resolveCorsHeaders } from '../_shared/cors.ts';
import { createAdminClient, requireActiveMember } from '../_shared/auth.ts';
import { GAME_CONFIG } from '../_shared/gameConfig.ts';

function getJstDateString(date = new Date()): string {
  const jst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return jst.toISOString().slice(0, 10);
}

function hashDateSeed(dateStr: string): number {
  let h = 2166136261;
  for (let i = 0; i < dateStr.length; i++) {
    h ^= dateStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  const cors = resolveCorsHeaders(req);
  if (!cors) {
    return new Response(JSON.stringify({ error: 'ORIGIN_NOT_ALLOWED' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (req.method !== 'GET') {
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405, cors);
  }

  try {
    const admin = createAdminClient();
    const member = await requireActiveMember(req, admin);
    if ('error' in member) {
      return jsonResponse({ error: member.error }, member.status, cors);
    }

    const jstDate = getJstDateString();
    const urlObj = new URL(req.url);
    const loadAll = urlObj.searchParams.get('all') === '1';
    const maxBoardPosts = loadAll ? 1500 : (GAME_CONFIG.limits.visibleBoardPosts ?? 400);

    const [postsRes, topicsRes, rankingsRes, todayXpRes, latestChangelogRes, storageUsageRes] = await Promise.all([
      admin
        .from('posts')
        .select('id, user_id, post_type, body_text, image_path, size_tier, pos_x, pos_y, rotation, deco_id, z_index, meta, created_at, profiles!inner(display_name, avatar_url, equipped_cosmetics)')
        .order('z_index', { ascending: false })
        .limit(maxBoardPosts),
      admin
        .from('daily_topics')
        .select('id, topic_text')
        .eq('is_active', true)
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true }),
      admin.rpc('get_rankings'),
      admin
        .from('xp_ledger')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', member.profile.user_id)
        .eq('jst_date', jstDate)
        .eq('reason', 'post'),
      admin
        .from('changelogs')
        .select('version, release_date_jst')
        .eq('is_published', true)
        .order('release_date_jst', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      admin.rpc('get_storage_usage'),
    ]);

    if (postsRes.error) {
      console.error('posts fetch error:', postsRes.error);
      return jsonResponse({ error: 'BOARD_LOAD_FAILED' }, 500, cors);
    }

    // 最新順で取得した投稿を描画順（z_index 昇順）に戻す
    const rawPosts = ((postsRes.data ?? []) as Array<Record<string, unknown>>).reverse();

    // 画像/手書きパスに対して短寿命署名URLを100件ずつチャンク分割して高速・安全に一括発行（有効期限 600秒）
    const mediaPaths = rawPosts
      .map((p) => (typeof p.image_path === 'string' && p.image_path ? p.image_path : null))
      .filter((p): p is string => Boolean(p));

    const signedUrlMap = new Map<string, string>();
    if (mediaPaths.length > 0) {
      const chunks: string[][] = [];
      for (let i = 0; i < mediaPaths.length; i += 100) {
        chunks.push(mediaPaths.slice(i, i + 100));
      }
      const chunkResults = await Promise.all(
        chunks.map((chunk) =>
          admin.storage
            .from('post-media')
            .createSignedUrls(chunk, GAME_CONFIG.signedUrlTtlSeconds),
        ),
      );
      for (const res of chunkResults) {
        if (!res.error && res.data) {
          for (const item of res.data) {
            if (item.path && item.signedUrl) {
              signedUrlMap.set(item.path, item.signedUrl);
            }
          }
        }
      }
    }

    const myCosmeticsRes = await admin
      .from('profiles')
      .select('equipped_cosmetics')
      .eq('user_id', member.profile.user_id)
      .maybeSingle();
    const myCosmetics = (myCosmeticsRes.data?.equipped_cosmetics ?? {}) as Record<string, string>;

    const posts = rawPosts.map((p) => {
      const prof = p.profiles as {
        display_name?: string;
        avatar_url?: string | null;
        equipped_cosmetics?: Record<string, string> | null;
      } | null;
      const imagePath = typeof p.image_path === 'string' ? p.image_path : null;
      return {
        id: p.id,
        user_id: p.user_id,
        author_name: prof?.display_name ?? 'メンバー',
        author_avatar_url: prof?.avatar_url ?? null,
        author_cosmetics: prof?.equipped_cosmetics ?? {},
        post_type: p.post_type,
        body_text: p.body_text ?? '',
        image_path: imagePath,
        signed_image_url: imagePath ? signedUrlMap.get(imagePath) ?? null : null,
        size_tier: p.size_tier,
        pos_x: Number(p.pos_x),
        pos_y: Number(p.pos_y),
        rotation: Number(p.rotation),
        deco_id: p.deco_id,
        z_index: Number(p.z_index),
        meta: (p.meta ?? {}) as Record<string, unknown>,
        created_at: p.created_at,
      };
    });

    // 今日のお題（JST日付シードで1件決定）
    const topics = topicsRes.data ?? [];
    const todayTopic =
      topics.length > 0
        ? topics[hashDateSeed(jstDate) % topics.length].topic_text
        : '今日のちょっとした出来事を自由に貼ってみよう';

    // クールタイム残秒
    let cooldownRemaining = 0;
    if (member.profile.last_post_at) {
      const elapsedSec = (Date.now() - new Date(member.profile.last_post_at).getTime()) / 1000;
      if (elapsedSec < GAME_CONFIG.cooldownSeconds) {
        cooldownRemaining = Math.ceil(GAME_CONFIG.cooldownSeconds - elapsedSec);
      }
    }

    const recentLogs = [...posts]
      .reverse()
      .slice(0, 20)
      .map((p) => ({
        id: p.id,
        author_name: p.author_name,
        author_avatar_url: p.author_avatar_url,
        author_cosmetics: p.author_cosmetics,
        post_type: p.post_type,
        excerpt: String(p.body_text || '').slice(0, 36),
        created_at: p.created_at,
      }));

    return jsonResponse(
      {
        me: {
          user_id: member.profile.user_id,
          display_name: member.profile.display_name,
          avatar_url: member.profile.avatar_url,
          equipped_cosmetics: myCosmetics,
          level: member.profile.level,
          total_xp: member.profile.total_xp,
          total_login_days: member.profile.total_login_days,
          current_streak: member.profile.current_streak,
          guild_verified_at: member.profile.guild_verified_at,
          cooldown_remaining: cooldownRemaining,
          today_xp_posts: todayXpRes.count ?? 0,
          daily_xp_limit: GAME_CONFIG.dailyXpPostLimit,
        },
        today_topic: {
          date_jst: jstDate,
          text: todayTopic,
        },
        posts,
        recent_logs: recentLogs,
        rankings: rankingsRes.data ?? {
          jst_month: jstDate.slice(0, 7),
          total_xp: [],
          monthly_xp: [],
          total_login_days: [],
          current_streak: [],
        },
        latest_version: latestChangelogRes.data?.version ?? `v${GAME_CONFIG.appVersion}`,
        signed_url_expires_in: GAME_CONFIG.signedUrlTtlSeconds,
        storage_usage: storageUsageRes.data ?? {
          used_bytes: 0,
          limit_bytes: 1048576000,
          usage_percent: 0,
        },
      },
      200,
      cors,
    );
  } catch (err) {
    console.error('get-board-data unexpected error:', err);
    return jsonResponse({ error: 'INTERNAL_ERROR' }, 500, cors);
  }
});
