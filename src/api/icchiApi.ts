// src/api/icchiApi.ts
// 『一致するまで終われまテン』用 Edge Function クライアント ＆ 無料枠節約型 Realtime 購読ヘルパー

import type { RealtimeChannel } from '@supabase/supabase-js';
import { ENV } from '../config/env';
import type { EquippedCosmetics } from '../config/rewards';
import { ApiError } from './edgeApi';
import { getSessionWithTimeout, getSupabaseClient } from './supabaseClient';

export interface IcchiLobbyRoomItem {
  id: string;
  room_title: string;
  host_user_id: string;
  host_name: string;
  host_avatar_url: string | null;
  status: 'waiting' | 'answering' | 'revealing' | 'finished';
  selected_genres: string[];
  win_mode: 'total' | 'streak' | 'endless';
  target_clears: number;
  time_limit_sec: number;
  round_number: number;
  clear_count: number;
  player_count: number;
}

export interface IcchiRoomState {
  id: string;
  room_title: string;
  host_user_id: string;
  status: 'waiting' | 'answering' | 'revealing' | 'finished';
  selected_genres: string[];
  win_mode: 'total' | 'streak' | 'endless';
  target_clears: number;
  time_limit_sec: number;
  round_number: number;
  clear_count: number;
  streak_count: number;
  current_prompt_genre: string;
  current_prompt_text: string;
  round_deadline_at: string | null;
  player_count: number;
  answered_count: number;
  auto_matched: boolean;
  last_judgment: 'matched' | 'unmatched' | null;
}

export interface IcchiPlayerInfo {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  equipped_cosmetics: EquippedCosmetics;
  has_answered: boolean;
  vote: 'ok' | 'ng' | null;
  reward_xp_granted: number;
}

export interface IcchiRevealedAnswer {
  user_id: string;
  answer_type: 'text' | 'draw';
  answer_text: string;
  signed_drawing_url: string | null;
}

export interface IcchiRoomDetailPayload {
  room: IcchiRoomState;
  players: IcchiPlayerInfo[];
  my_submitted: boolean;
  revealed_answers: IcchiRevealedAnswer[];
  my_xp_result?: {
    gained_xp: number;
    leveled_up: boolean;
    old_level: number;
    new_level: number;
    arcade_xp: number;
    daily_xp_earned: number;
  } | null;
}

async function getToken(): Promise<string> {
  const { session, timedOut } = await getSessionWithTimeout(10_000);
  if (timedOut) throw new ApiError(408, 'SESSION_TIMEOUT');
  const token = session?.access_token;
  if (!token) throw new ApiError(401, 'NO_SESSION');
  return token;
}

async function callIcchi<T>(
  queryOrEmpty: string,
  options: { method: 'GET' | 'POST'; body?: Record<string, unknown> | FormData },
): Promise<T> {
  const token = await getToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    apikey: ENV.supabaseAnonKey,
  };

  let fetchBody: BodyInit | undefined;
  if (options.body instanceof FormData) {
    fetchBody = options.body;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    fetchBody = JSON.stringify(options.body);
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 20_000);
  let res: Response;
  try {
    res = await fetch(`${ENV.supabaseUrl}/functions/v1/arcade-icchi${queryOrEmpty}`, {
      method: options.method,
      headers,
      body: fetchBody,
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError(408, 'REQUEST_TIMEOUT');
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
  }

  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(res.status, String(payload.error ?? 'ICCHI_REQUEST_FAILED'), payload);
  }
  return payload as T;
}

export async function fetchIcchiLobby(): Promise<{
  genres: string[];
  rooms: IcchiLobbyRoomItem[];
}> {
  return callIcchi('?action=lobby', { method: 'GET' });
}

export async function fetchIcchiRoomDetail(roomId: string): Promise<IcchiRoomDetailPayload> {
  return callIcchi(`?action=room&room_id=${encodeURIComponent(roomId)}`, { method: 'GET' });
}

export async function createIcchiRoom(params: {
  roomTitle: string;
  selectedGenres: string[];
  winMode: 'total' | 'streak' | 'endless';
  targetClears: number;
  timeLimitSec: number;
}): Promise<IcchiRoomDetailPayload> {
  return callIcchi('', {
    method: 'POST',
    body: {
      action: 'create_room',
      room_title: params.roomTitle,
      selected_genres: params.selectedGenres,
      win_mode: params.winMode,
      target_clears: params.targetClears,
      time_limit_sec: params.timeLimitSec,
    },
  });
}

export async function joinIcchiRoom(roomId: string): Promise<IcchiRoomDetailPayload> {
  return callIcchi('', {
    method: 'POST',
    body: { action: 'join_room', room_id: roomId },
  });
}

export async function leaveIcchiRoom(roomId: string): Promise<void> {
  await callIcchi('', {
    method: 'POST',
    body: { action: 'leave_room', room_id: roomId },
  }).catch(() => {});
}

export async function kickIcchiPlayer(
  roomId: string,
  targetUserId: string,
): Promise<IcchiRoomDetailPayload> {
  return callIcchi('', {
    method: 'POST',
    body: { action: 'kick_player', room_id: roomId, target_user_id: targetUserId },
  });
}

export async function startIcchiRound(roomId: string): Promise<IcchiRoomDetailPayload> {
  return callIcchi('', {
    method: 'POST',
    body: { action: 'start_round', room_id: roomId },
  });
}

export async function submitIcchiTextAnswer(
  roomId: string,
  answerText: string,
): Promise<IcchiRoomDetailPayload> {
  return callIcchi('', {
    method: 'POST',
    body: { action: 'submit_answer', room_id: roomId, answer_text: answerText },
  });
}

export async function submitIcchiDrawingAnswer(
  roomId: string,
  file: File,
): Promise<IcchiRoomDetailPayload> {
  const form = new FormData();
  form.append('action', 'submit_answer');
  form.append('room_id', roomId);
  form.append('file', file);
  return callIcchi('', {
    method: 'POST',
    body: form,
  });
}

export async function forceRevealIcchiRound(roomId: string): Promise<IcchiRoomDetailPayload> {
  return callIcchi('', {
    method: 'POST',
    body: { action: 'force_reveal', room_id: roomId },
  });
}

export async function castIcchiVote(
  roomId: string,
  vote: 'ok' | 'ng',
): Promise<IcchiRoomDetailPayload> {
  return callIcchi('', {
    method: 'POST',
    body: { action: 'cast_vote', room_id: roomId, vote },
  });
}

export async function judgeIcchiRound(
  roomId: string,
  decision: 'matched' | 'unmatched' | 'retry_same',
): Promise<IcchiRoomDetailPayload> {
  return callIcchi('', {
    method: 'POST',
    body: { action: 'judge_round', room_id: roomId, decision },
  });
}

export async function finishIcchiGame(roomId: string): Promise<IcchiRoomDetailPayload> {
  return callIcchi('', {
    method: 'POST',
    body: { action: 'finish_game', room_id: roomId },
  });
}

/**
 * ロビー画面用：部屋の作成・状態変化・解散をリアルタイム検知する軽量購読
 */
export function subscribeIcchiLobby(onChanged: () => void): { stop: () => void } {
  const supabase = getSupabaseClient();
  let stopped = false;
  let debounceTimer: number | null = null;

  const scheduleRefresh = () => {
    if (stopped) return;
    if (debounceTimer !== null) window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      if (!stopped) onChanged();
    }, 350);
  };

  const channel: RealtimeChannel = supabase
    .channel('icchi-lobby-rooms')
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'arcade_icchi_rooms',
      },
      scheduleRefresh,
    )
    .subscribe();

  // 万一Realtimeイベントが欠落しても確実に反映するための12秒バックアップ同期（タブ表示中のみ）
  const pollId = window.setInterval(() => {
    if (!stopped && document.visibilityState === 'visible') {
      onChanged();
    }
  }, 12_000);

  return {
    stop: () => {
      stopped = true;
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      window.clearInterval(pollId);
      void supabase.removeChannel(channel);
    },
  };
}

/**
 * 1ルーム専用の軽量Realtime購読（退室・画面離脱時に確実に removeChannel して同時接続数を節約）
 */
export function subscribeIcchiRoom(params: {
  roomId: string;
  onRoomRowUpdated: (row: Partial<IcchiRoomState>) => void;
  onPlayersChanged: () => void;
}): { stop: () => void } {
  const supabase = getSupabaseClient();
  let stopped = false;
  let debounceTimer: number | null = null;

  const schedulePlayerSync = () => {
    if (stopped) return;
    if (debounceTimer !== null) window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      if (!stopped) params.onPlayersChanged();
    }, 350);
  };

  const channel: RealtimeChannel = supabase
    .channel(`icchi-room-${params.roomId}`)
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'arcade_icchi_rooms',
        filter: `id=eq.${params.roomId}`,
      },
      (payload) => {
        if (stopped) return;
        params.onRoomRowUpdated((payload.new ?? {}) as Partial<IcchiRoomState>);
      },
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'arcade_icchi_players',
        filter: `room_id=eq.${params.roomId}`,
      },
      () => {
        schedulePlayerSync();
      },
    )
    .subscribe();

  return {
    stop: () => {
      stopped = true;
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      void supabase.removeChannel(channel);
    },
  };
}
