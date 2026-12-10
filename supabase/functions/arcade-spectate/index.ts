// supabase/functions/arcade-spectate/index.ts
// 梨Arcade リアルタイム観戦セッション管理（ハートビート＆幽霊ルーム自動終了）および観戦者リアクション検証・配信エンドポイント

import { handlePreflight, jsonResponse, resolveCorsHeaders } from '../_shared/cors.ts';
import { createAdminClient, requireActiveMember } from '../_shared/auth.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_GAME_IDS = new Set([
  'slope_nashi',
  'nashipaku_score',
  'nashipaku_time',
  'icchi_owarematen',
]);
const VALID_STAMPS = new Set(['clap', 'wow', 'cheer', 'pear', 'close', 'party']);

const graphemeSegmenter = new Intl.Segmenter('ja', { granularity: 'grapheme' });
function countGraphemes(str: string): number {
  let n = 0;
  for (const _ of graphemeSegmenter.segment(str)) n++;
  return n;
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

    if (req.method === 'GET') {
      const { data, error } = await admin.rpc('get_active_arcade_live_sessions');
      if (error) {
        console.error('get_active_arcade_live_sessions error:', error);
        return jsonResponse({ error: 'SPECTATE_LIST_FAILED' }, 500, cors);
      }
      return jsonResponse({ sessions: data ?? [] }, 200, cors);
    }

    if (req.method !== 'POST') {
      return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405, cors);
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action ?? '');

    // 1. プレイ中ルーム登録＆ハートビート更新
    if (action === 'upsert_session') {
      const gameId = String(body.game_id ?? '').trim();
      if (!VALID_GAME_IDS.has(gameId)) {
        return jsonResponse({ error: 'INVALID_GAME_ID' }, 400, cors);
      }
      const gameTitle = String(body.game_title ?? '梨Arcade').trim().slice(0, 40) || '梨Arcade';
      const status = body.status === 'paused' ? 'paused' : 'playing';
      const scoreLabel = String(body.score_label ?? '').trim().slice(0, 40);
      const stageLabel = String(body.stage_label ?? '').trim().slice(0, 40);
      const nowIso = new Date().toISOString();

      const { error } = await admin.from('arcade_live_sessions').upsert(
        {
          user_id: member.profile.user_id,
          game_id: gameId,
          game_title: gameTitle,
          status,
          score_label: scoreLabel,
          stage_label: stageLabel,
          last_heartbeat_at: nowIso,
        },
        { onConflict: 'user_id' },
      );

      if (error) {
        console.error('arcade_live_sessions upsert error:', error);
        return jsonResponse({ error: 'SESSION_UPSERT_FAILED' }, 500, cors);
      }

      return jsonResponse({ ok: true, heartbeat_at: nowIso }, 200, cors);
    }

    // 2. プレイ終了・画面離脱時の即時クリーンアップ
    if (action === 'end_session') {
      await admin
        .from('arcade_live_sessions')
        .delete()
        .eq('user_id', member.profile.user_id);

      return jsonResponse({ ok: true }, 200, cors);
    }

    // 3. 観戦者からのスタンプ・短文コメント送信（認証済み名前付与・行ロックレート制限・Broadcast配信）
    if (action === 'send_reaction') {
      const targetUserId = String(body.target_user_id ?? '').trim();
      const kind = String(body.kind ?? '');
      const stampId = typeof body.stamp_id === 'string' ? body.stamp_id.trim() : null;
      const commentText = String(body.comment_text ?? '').trim();

      if (!UUID_RE.test(targetUserId)) {
        return jsonResponse({ error: 'INVALID_TARGET_USER' }, 400, cors);
      }
      if (kind === 'stamp') {
        if (!stampId || !VALID_STAMPS.has(stampId)) {
          return jsonResponse({ error: 'INVALID_STAMP_ID' }, 400, cors);
        }
      } else if (kind === 'comment') {
        const len = countGraphemes(commentText);
        if (len === 0 || len > 40) {
          return jsonResponse({ error: 'INVALID_COMMENT_LENGTH' }, 400, cors);
        }
      } else {
        return jsonResponse({ error: 'INVALID_REACTION_KIND' }, 400, cors);
      }

      const { error: rlErr } = await admin.rpc('check_arcade_reaction_rate_limit', {
        p_actor_user_id: member.profile.user_id,
        p_target_user_id: targetUserId,
        p_kind: kind,
      });

      if (rlErr) {
        const msg = rlErr.message ?? '';
        if (msg.includes('REACTION_RATE_LIMITED')) {
          return jsonResponse({ error: 'REACTION_RATE_LIMITED' }, 429, cors);
        }
        if (msg.includes('TARGET_SESSION_ENDED')) {
          return jsonResponse({ error: 'TARGET_SESSION_ENDED' }, 404, cors);
        }
        return jsonResponse({ error: 'REACTION_FAILED' }, 500, cors);
      }

      const reactionEvent = {
        id: crypto.randomUUID(),
        actor_user_id: member.profile.user_id,
        actor_name: member.profile.display_name,
        actor_avatar_url: member.profile.avatar_url,
        kind,
        stamp_id: kind === 'stamp' ? stampId : null,
        comment_text: kind === 'comment' ? commentText : '',
        created_at: new Date().toISOString(),
      };

      // 観戦ルームの Realtime Broadcast へサーバー検証済みリアクションを配信
      const chan = admin.channel(`arcade-watch-${targetUserId}`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => resolve(), 1200);
        chan.subscribe(async (st) => {
          if (st === 'SUBSCRIBED') {
            await chan.send({
              type: 'broadcast',
              event: 'reaction',
              payload: reactionEvent,
            });
            clearTimeout(timer);
            resolve();
          }
        });
      });
      await admin.removeChannel(chan);

      return jsonResponse({ reaction: reactionEvent }, 200, cors);
    }

    return jsonResponse({ error: 'UNKNOWN_ACTION' }, 400, cors);
  } catch (err) {
    console.error('arcade-spectate unexpected error:', err);
    return jsonResponse({ error: 'INTERNAL_ERROR' }, 500, cors);
  }
});
