// supabase/functions/_shared/liveEvents.ts
// 梨Live への自動実況（配信中の梨LogBoard操作）およびイベント自動お祝い通知（レベルアップ・新記録達成）共通ヘルパー

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Supabase Realtime HTTP Broadcast REST API による超軽量即時配信
 * （WebSocket ハンドシェイク不要・数十msで完了・Edge Function 無料枠CPU時間を大幅節約）
 */
export async function sendRealtimeHttpBroadcast(
  topic: string,
  event: string,
  payload: Record<string, unknown>,
): Promise<boolean> {
  const baseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim().replace(/\/+$/, '');
  const serviceKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
  if (!baseUrl || !serviceKey || !topic) return false;

  try {
    const res = await fetch(`${baseUrl}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messages: [
          {
            topic,
            event,
            payload,
          },
        ],
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function broadcastToObsOverlayIfActive(
  admin: SupabaseClient,
  eventName: 'comment' | 'status' | 'revoked',
  payload: Record<string, unknown>,
): Promise<void> {
  try {
    const { data: tok } = await admin
      .from('live_overlay_tokens')
      .select('is_active, broadcast_channel_key')
      .eq('id', 1)
      .maybeSingle<{ is_active: boolean; broadcast_channel_key: string }>();

    if (!tok?.is_active || !tok.broadcast_channel_key) return;

    await sendRealtimeHttpBroadcast(`obs-live-${tok.broadcast_channel_key}`, eventName, payload);
  } catch {
    // OBSブロードキャスト失敗時もメイン処理には影響させない
  }
}

export async function emitLiveLogboardCommentary(
  admin: SupabaseClient,
  params: {
    userId: string;
    authorName: string;
    authorAvatarUrl: string | null;
    message: string;
    meta?: Record<string, unknown>;
  },
): Promise<void> {
  try {
    const { data: st } = await admin
      .from('live_status')
      .select('is_live')
      .eq('id', 1)
      .maybeSingle<{ is_live: boolean }>();

    // ログボ操作の自動実況は配信中（is_live = TRUE）のみ流す仕様
    if (!st?.is_live) return;

    const { data: inserted } = await admin
      .from('live_comments')
      .insert({
        comment_type: 'logboard_action',
        source: 'system',
        user_id: params.userId,
        author_name: params.authorName,
        author_avatar_url: params.authorAvatarUrl,
        author_live_level: 1,
        body_text: params.message,
        style_snapshot: {},
        meta: params.meta ?? {},
      })
      .select('*')
      .maybeSingle();

    if (inserted) {
      await broadcastToObsOverlayIfActive(admin, 'comment', { comment: inserted });
    }
  } catch {
    // 0018マイグレーション適用前でも既存投稿を壊さない
  }
}

export async function emitLiveCelebration(
  admin: SupabaseClient,
  params: {
    userId: string;
    authorName: string;
    authorAvatarUrl: string | null;
    message: string;
    meta?: Record<string, unknown>;
  },
): Promise<void> {
  try {
    const { data: inserted } = await admin
      .from('live_comments')
      .insert({
        comment_type: 'celebration',
        source: 'system',
        user_id: params.userId,
        author_name: params.authorName,
        author_avatar_url: params.authorAvatarUrl,
        author_live_level: 1,
        body_text: params.message,
        style_snapshot: {},
        meta: params.meta ?? {},
      })
      .select('*')
      .maybeSingle();

    if (inserted) {
      await broadcastToObsOverlayIfActive(admin, 'comment', { comment: inserted });
    }
  } catch {
    // 0018マイグレーション適用前でも既存処理を壊さない
  }
}
