// supabase/functions/logboard-setlog/index.ts
// 梨LogBoard セットログモード専用エンドポイント（朝4:00リセット日付単位のタイムテーブル・zzz一言メモ・スタンプ＆一言コメント）

import { handlePreflight, jsonResponse, resolveCorsHeaders } from '../_shared/cors.ts';
import { createAdminClient, requireActiveMember } from '../_shared/auth.ts';
import { GAME_CONFIG } from '../_shared/gameConfig.ts';
import { emitLiveLogboardCommentary } from '../_shared/liveEvents.ts';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_STAMPS = new Set(['clap', 'pear', 'sparkle', 'coffee', 'zzz_moon', 'fire']);

const graphemeSegmenter = new Intl.Segmenter('ja', { granularity: 'grapheme' });
function countGraphemes(str: string): number {
  let n = 0;
  for (const _ of graphemeSegmenter.segment(str)) n++;
  return n;
}

function getCurrentSetlogContext(nowMs = Date.now()): {
  todayDayJst: string;
  currentSlotHour: number;
} {
  const jstObj = new Date(nowMs + 9 * 3600 * 1000);
  const h = jstObj.getUTCHours();
  const logicalObj = new Date(nowMs + (9 - 4) * 3600 * 1000);
  return {
    todayDayJst: logicalObj.toISOString().slice(0, 10),
    currentSlotHour: h < 4 ? h + 24 : h,
  };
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

  try {
    const admin = createAdminClient();
    const member = await requireActiveMember(req, admin);
    if ('error' in member) {
      return jsonResponse({ error: member.error }, member.status, cors);
    }

    const { todayDayJst, currentSlotHour } = getCurrentSetlogContext();

    if (req.method === 'GET') {
      const urlObj = new URL(req.url);
      const rawDay = (urlObj.searchParams.get('day') ?? '').trim();
      const targetDay = DATE_RE.test(rawDay) ? rawDay : todayDayJst;

      const [membersRes, postsRes, repliesRes, memosRes, interactionsRes] = await Promise.all([
        admin
          .from('profiles')
          .select('user_id, display_name, avatar_url, level, equipped_cosmetics')
          .eq('is_guild_member', true)
          .order('total_xp', { ascending: false })
          .limit(60),
        admin
          .from('posts')
          .select(
            'id, user_id, post_type, body_text, image_path, size_tier, pos_x, pos_y, rotation, deco_id, z_index, meta, created_at, profiles!inner(display_name, avatar_url, equipped_cosmetics)',
          )
          .eq('meta->>board_mode', 'setlog')
          .eq('meta->>setlog_day_jst', targetDay)
          .order('created_at', { ascending: true }),
        admin
          .from('posts')
          .select(
            'id, user_id, post_type, body_text, image_path, size_tier, pos_x, pos_y, rotation, deco_id, z_index, meta, created_at, profiles!inner(display_name, avatar_url, equipped_cosmetics)',
          )
          .eq('meta->>board_mode', 'setlog_reply')
          .eq('meta->>setlog_day_jst', targetDay)
          .order('created_at', { ascending: true }),
        admin
          .from('setlog_slot_memos')
          .select('id, user_id, setlog_day_jst, slot_hour, memo_text, updated_at')
          .eq('setlog_day_jst', targetDay),
        admin
          .from('setlog_interactions')
          .select(
            'id, target_user_id, setlog_day_jst, slot_hour, actor_user_id, kind, stamp_id, comment_text, created_at, profiles!setlog_interactions_actor_user_id_fkey(display_name, avatar_url)',
          )
          .eq('setlog_day_jst', targetDay)
          .order('created_at', { ascending: true }),
      ]);

      const rawPosts = (postsRes.data ?? []) as Array<Record<string, unknown>>;
      const mediaPaths = rawPosts
        .map((p) => (typeof p.image_path === 'string' && p.image_path ? p.image_path : null))
        .filter((p): p is string => Boolean(p));

      const signedUrlMap = new Map<string, string>();
      if (mediaPaths.length > 0) {
        const { data: signedList } = await admin.storage
          .from('post-media')
          .createSignedUrls(mediaPaths, GAME_CONFIG.signedUrlTtlSeconds);
        for (const item of signedList ?? []) {
          if (item.path && item.signedUrl) {
            signedUrlMap.set(item.path, item.signedUrl);
          }
        }
      }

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

      const rawReplies = (repliesRes.data ?? []) as Array<Record<string, unknown>>;
      const replies = rawReplies.map((p) => {
        const prof = p.profiles as {
          display_name?: string;
          avatar_url?: string | null;
          equipped_cosmetics?: Record<string, string> | null;
        } | null;
        return {
          id: p.id,
          user_id: p.user_id,
          author_name: prof?.display_name ?? 'メンバー',
          author_avatar_url: prof?.avatar_url ?? null,
          author_cosmetics: prof?.equipped_cosmetics ?? {},
          post_type: p.post_type,
          body_text: p.body_text ?? '',
          image_path: null,
          signed_image_url: null,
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

      const interactions = ((interactionsRes.data ?? []) as Array<Record<string, unknown>>).map(
        (row) => {
          const actorProf = row.profiles as {
            display_name?: string;
            avatar_url?: string | null;
          } | null;
          return {
            id: row.id,
            target_user_id: row.target_user_id,
            setlog_day_jst: row.setlog_day_jst,
            slot_hour: Number(row.slot_hour),
            actor_user_id: row.actor_user_id,
            actor_name: actorProf?.display_name ?? 'メンバー',
            actor_avatar_url: actorProf?.avatar_url ?? null,
            kind: row.kind,
            stamp_id: row.stamp_id ?? null,
            comment_text: row.comment_text ?? '',
            created_at: row.created_at,
          };
        },
      );

      return jsonResponse(
        {
          day_jst: targetDay,
          today_day_jst: todayDayJst,
          current_slot_hour: currentSlotHour,
          members: membersRes.data ?? [],
          posts,
          replies,
          memos: memosRes.data ?? [],
          interactions,
        },
        200,
        cors,
      );
    }

    if (req.method !== 'POST') {
      return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405, cors);
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action ?? '');

    if (action === 'save_memo') {
      const dayJst = String(body.setlog_day_jst ?? '').trim();
      const slotHour = Number(body.slot_hour);
      const memoText = String(body.memo_text ?? '').trim();

      if (!DATE_RE.test(dayJst) || dayJst > todayDayJst) {
        return jsonResponse({ error: 'INVALID_DAY' }, 400, cors);
      }
      if (!Number.isInteger(slotHour) || slotHour < 4 || slotHour > 27) {
        return jsonResponse({ error: 'INVALID_SLOT_HOUR' }, 400, cors);
      }
      // 未来の時間帯枠への先回り書き込みを防止
      if (dayJst === todayDayJst && slotHour > currentSlotHour) {
        return jsonResponse({ error: 'FUTURE_SLOT_FORBIDDEN' }, 400, cors);
      }
      const len = countGraphemes(memoText);
      if (len === 0 || len > 60) {
        return jsonResponse({ error: 'INVALID_MEMO_LENGTH' }, 400, cors);
      }

      const { data, error } = await admin.rpc('upsert_setlog_memo_atomic', {
        p_user_id: member.profile.user_id,
        p_setlog_day_jst: dayJst,
        p_slot_hour: slotHour,
        p_memo_text: memoText,
      });

      if (error) {
        const msg = error.message ?? '';
        if (msg.includes('RATE_LIMITED')) {
          return jsonResponse({ error: 'RATE_LIMITED' }, 429, cors);
        }
        if (msg.includes('SETLOG_SLOT_ALREADY_POSTED')) {
          return jsonResponse({ error: 'SETLOG_SLOT_ALREADY_POSTED' }, 409, cors);
        }
        console.error('upsert_setlog_memo_atomic error:', error);
        return jsonResponse({ error: 'MEMO_SAVE_FAILED' }, 500, cors);
      }

      await emitLiveLogboardCommentary(admin, {
        userId: member.profile.user_id,
        authorName: member.profile.display_name,
        authorAvatarUrl: member.profile.avatar_url,
        message: `🌙 【セットログ実況】${member.profile.display_name}さんが未投稿枠（zzz）に一言メモを残しました！`,
        meta: { board_mode: 'setlog', kind: 'memo' },
      });

      return jsonResponse({ memo: data }, 200, cors);
    }

    if (action === 'interact') {
      const targetUserId = String(body.target_user_id ?? '').trim();
      const dayJst = String(body.setlog_day_jst ?? '').trim();
      const slotHour = Number(body.slot_hour);
      const kind = String(body.kind ?? '');
      const stampId = typeof body.stamp_id === 'string' ? body.stamp_id.trim() : null;
      const commentText = String(body.comment_text ?? '').trim();

      if (!UUID_RE.test(targetUserId) || !DATE_RE.test(dayJst) || dayJst > todayDayJst) {
        return jsonResponse({ error: 'INVALID_TARGET_OR_DAY' }, 400, cors);
      }
      if (!Number.isInteger(slotHour) || slotHour < 4 || slotHour > 27) {
        return jsonResponse({ error: 'INVALID_SLOT_HOUR' }, 400, cors);
      }
      if (kind === 'stamp') {
        if (!stampId || !VALID_STAMPS.has(stampId)) {
          return jsonResponse({ error: 'INVALID_STAMP_ID' }, 400, cors);
        }
      } else if (kind === 'comment') {
        const len = countGraphemes(commentText);
        if (len === 0 || len > 60) {
          return jsonResponse({ error: 'INVALID_COMMENT_LENGTH' }, 400, cors);
        }
      } else {
        return jsonResponse({ error: 'INVALID_INTERACTION_KIND' }, 400, cors);
      }

      const { data, error } = await admin.rpc('submit_setlog_interaction_atomic', {
        p_actor_user_id: member.profile.user_id,
        p_target_user_id: targetUserId,
        p_setlog_day_jst: dayJst,
        p_slot_hour: slotHour,
        p_kind: kind,
        p_stamp_id: kind === 'stamp' ? stampId : null,
        p_comment_text: kind === 'comment' ? commentText : '',
      });

      if (error) {
        const msg = error.message ?? '';
        if (msg.includes('RATE_LIMITED')) {
          return jsonResponse({ error: 'RATE_LIMITED' }, 429, cors);
        }
        if (msg.includes('SLOT_COMMENT_LIMIT_REACHED')) {
          return jsonResponse({ error: 'SLOT_COMMENT_LIMIT_REACHED' }, 400, cors);
        }
        console.error('submit_setlog_interaction_atomic error:', error);
        return jsonResponse({ error: 'INTERACTION_FAILED' }, 500, cors);
      }

      return jsonResponse(data, 200, cors);
    }

    return jsonResponse({ error: 'UNKNOWN_ACTION' }, 400, cors);
  } catch (err) {
    console.error('logboard-setlog unexpected error:', err);
    return jsonResponse({ error: 'INTERNAL_ERROR' }, 500, cors);
  }
});
