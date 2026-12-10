// src/api/liveApi.ts
// 梨Live API通信 ＆ Supabase Realtime / Broadcast 購読モジュール

import type { RealtimeChannel } from '@supabase/supabase-js';
import { ENV } from '../config/env';
import type { LiveCommentStyle } from '../config/liveConfig';
import type { EquippedCosmetics } from '../config/rewards';
import { ApiError, callEdgeJson } from './edgeApi';
import { getSupabaseClient } from './supabaseClient';

export interface LiveCommentItem {
  id: number;
  comment_type: 'chat' | 'logboard_action' | 'celebration' | 'system';
  source: 'web' | 'discord' | 'system';
  user_id?: string | null;
  discord_message_id?: string | null;
  author_name: string;
  author_avatar_url?: string | null;
  author_live_level: number;
  body_text: string;
  style_snapshot?: LiveCommentStyle;
  meta?: {
    cosmetics?: EquippedCosmetics;
    [key: string]: unknown;
  };
  created_at: string;
}

export interface LiveStatusInfo {
  is_live: boolean;
  active_channel_id?: string;
  active_channel_name: string;
  active_channel_type: '' | 'voice' | 'stage' | 'manual';
  stream_title: string;
  streamer_names: string[];
  started_at?: string | null;
  bot_online?: boolean;
}

export interface LiveChannelSettings {
  watched_voice_channel_ids: string[];
  watched_stage_channel_ids: string[];
  comment_channel_id: string;
}

export interface DiscordChannelsCatalog {
  bot_configured: boolean;
  voice_channels: Array<{ id: string; name: string }>;
  stage_channels: Array<{ id: string; name: string }>;
  text_channels: Array<{ id: string; name: string }>;
}

export interface LiveDashboardPayload {
  me: {
    user_id: string;
    display_name: string;
    avatar_url: string | null;
    logboard_level: number;
    equipped_cosmetics: EquippedCosmetics;
    can_manage_live?: boolean;
    live_level: number;
    live_xp: number;
    total_comments: number;
    daily_xp_earned: number;
    daily_xp_limit: number;
    xp_cooldown_remaining: number;
    comment_style: LiveCommentStyle;
  };
  settings: LiveChannelSettings;
  status: LiveStatusInfo;
  overlay_token_status: {
    is_active: boolean;
    issued_at: string | null;
  };
  discord_channels: DiscordChannelsCatalog | null;
  comments: LiveCommentItem[];
}

export interface LiveCommentSubmitResponse {
  comment: LiveCommentItem;
  rewards: {
    is_live: boolean;
    gained_xp: number;
    first_bonus_xp: number;
    xp_cooldown_remaining: number;
    daily_xp_earned: number;
    daily_xp_limit: number;
    leveled_up: boolean;
    old_level: number;
    new_level: number;
    live_xp: number;
    total_comments: number;
  };
  forwarded_to_discord: boolean;
}

export interface LiveOverlayFeedPayload {
  status: LiveStatusInfo;
  broadcast_channel_key: string;
  comments: LiveCommentItem[];
}

export async function fetchLiveDashboard(includeChannels = false): Promise<LiveDashboardPayload> {
  const qs = includeChannels ? '?include_channels=1' : '';
  return callEdgeJson<LiveDashboardPayload>(`nashi-live${qs}`, { method: 'GET' });
}

export async function postLiveComment(bodyText: string): Promise<LiveCommentSubmitResponse> {
  return callEdgeJson<LiveCommentSubmitResponse>('nashi-live', {
    method: 'POST',
    body: {
      action: 'post_comment',
      body_text: bodyText,
    },
  });
}

export async function updateLiveCommentStyle(style: {
  nameColorId: string;
  frameId: string;
  badgeId: string;
}): Promise<{ comment_style: LiveCommentStyle }> {
  return callEdgeJson<{ comment_style: LiveCommentStyle }>('nashi-live', {
    method: 'POST',
    body: {
      action: 'update_style',
      name_color_id: style.nameColorId,
      frame_id: style.frameId,
      badge_id: style.badgeId,
    },
  });
}

export async function updateLiveChannelSettings(
  settings: LiveChannelSettings,
): Promise<{ settings: LiveChannelSettings }> {
  return callEdgeJson<{ settings: LiveChannelSettings }>('nashi-live', {
    method: 'POST',
    body: {
      action: 'update_settings',
      ...settings,
    },
  });
}

export async function setManualLiveStatus(
  isLive: boolean,
  streamTitle?: string,
): Promise<{ status: LiveStatusInfo }> {
  return callEdgeJson<{ status: LiveStatusInfo }>('nashi-live', {
    method: 'POST',
    body: {
      action: 'set_manual_live',
      is_live: isLive,
      stream_title: streamTitle ?? '',
    },
  });
}

export async function issueLiveOverlayToken(): Promise<{
  token: string;
  issued_at: string;
  is_active: boolean;
}> {
  return callEdgeJson<{ token: string; issued_at: string; is_active: boolean }>('nashi-live', {
    method: 'POST',
    body: { action: 'issue_overlay_token' },
  });
}

export async function revokeLiveOverlayToken(): Promise<{
  is_active: boolean;
  revoked_at: string;
}> {
  return callEdgeJson<{ is_active: boolean; revoked_at: string }>('nashi-live', {
    method: 'POST',
    body: { action: 'revoke_overlay_token' },
  });
}

/**
 * OBS透過オーバーレイ専用：ログインセッション不要・256bit閲覧専用トークンのみで取得
 */
export async function fetchLiveOverlayFeed(
  token: string,
  afterId = 0,
): Promise<LiveOverlayFeedPayload> {
  const qs = new URLSearchParams({
    action: 'overlay_feed',
    token,
    after_id: String(afterId),
  });
  const res = await fetch(`${ENV.supabaseUrl}/functions/v1/nashi-live?${qs.toString()}`, {
    method: 'GET',
    headers: {
      apikey: ENV.supabaseAnonKey,
    },
  });
  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(res.status, String(payload.error ?? 'OVERLAY_FETCH_FAILED'), payload);
  }
  return payload as unknown as LiveOverlayFeedPayload;
}

/**
 * 認証済みWeb版「梨Live」用リアルタイム購読（デバウンス＆切断時完全解放）
 */
export function subscribeLiveRealtime(callbacks: {
  onNewComment: (comment: LiveCommentItem) => void;
  onStatusChanged: () => void;
  onConnectionChange?: (connected: boolean) => void;
}): { stop: () => void } {
  const supabase = getSupabaseClient();
  let stopped = false;
  let statusDebounce: number | null = null;

  const channel: RealtimeChannel = supabase
    .channel('nashi-live-web-realtime')
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'live_comments' },
      (payload) => {
        if (stopped || !payload.new) return;
        callbacks.onNewComment(payload.new as LiveCommentItem);
      },
    )
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'live_status' },
      () => {
        if (stopped) return;
        if (statusDebounce !== null) window.clearTimeout(statusDebounce);
        statusDebounce = window.setTimeout(() => {
          statusDebounce = null;
          if (!stopped) callbacks.onStatusChanged();
        }, 300);
      },
    )
    .subscribe((st) => {
      if (stopped) return;
      callbacks.onConnectionChange?.(st === 'SUBSCRIBED');
    });

  return {
    stop: () => {
      stopped = true;
      if (statusDebounce !== null) window.clearTimeout(statusDebounce);
      callbacks.onConnectionChange?.(false);
      void supabase.removeChannel(channel);
    },
  };
}

/**
 * OBS透過オーバーレイ用 Broadcast チャンネル購読（anon DBテーブル権限を一切付与せずに即時反映）
 */
export function subscribeObsOverlayBroadcast(
  broadcastChannelKey: string,
  callbacks: {
    onComment: (comment: LiveCommentItem) => void;
    onStatus: (status: LiveStatusInfo) => void;
    onRevoked: () => void;
    onConnectionChange?: (connected: boolean) => void;
  },
): { stop: () => void } {
  const supabase = getSupabaseClient();
  let stopped = false;

  const channel: RealtimeChannel = supabase
    .channel(`obs-live-${broadcastChannelKey}`)
    .on('broadcast', { event: 'comment' }, (msg) => {
      if (stopped) return;
      const item = (msg.payload as { comment?: LiveCommentItem } | undefined)?.comment;
      if (item) callbacks.onComment(item);
    })
    .on('broadcast', { event: 'status' }, (msg) => {
      if (stopped) return;
      const st = (msg.payload as { status?: LiveStatusInfo } | undefined)?.status;
      if (st) callbacks.onStatus(st);
    })
    .on('broadcast', { event: 'revoked' }, () => {
      if (!stopped) callbacks.onRevoked();
    })
    .subscribe((st) => {
      if (stopped) return;
      callbacks.onConnectionChange?.(st === 'SUBSCRIBED');
    });

  return {
    stop: () => {
      stopped = true;
      callbacks.onConnectionChange?.(false);
      void supabase.removeChannel(channel);
    },
  };
}
