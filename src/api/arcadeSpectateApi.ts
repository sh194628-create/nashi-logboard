// src/api/arcadeSpectateApi.ts
// 梨Arcade リアルタイム観戦・ハートビート・スロットル状態配信・リアクション同期クライアント

import type { RealtimeChannel } from '@supabase/supabase-js';
import { ENV } from '../config/env';
import type { EquippedCosmetics } from '../config/rewards';
import { callEdgeJson } from './edgeApi';
import { getSupabaseClient } from './supabaseClient';

export type ArcadeSpectatorStampId = 'clap' | 'wow' | 'cheer' | 'pear' | 'close' | 'party';

export interface ActiveArcadeLiveSession {
  user_id: string;
  session_token?: string;
  display_name: string;
  avatar_url: string | null;
  equipped_cosmetics?: EquippedCosmetics;
  arcade_level: number;
  game_id: string;
  game_title: string;
  status: 'playing' | 'paused';
  score_label: string;
  stage_label: string;
  started_at: string;
  last_heartbeat_at: string;
}

export interface ArcadeReactionEvent {
  id: string;
  actor_user_id: string;
  actor_name: string;
  actor_avatar_url: string | null;
  kind: 'stamp' | 'comment';
  stamp_id: ArcadeSpectatorStampId | null;
  comment_text: string;
  created_at: string;
}

// 映像ストリーミングを行わない軽量JSON状態スナップショット定義
export interface SlopeSpectatorSnapshot {
  kind: 'slope';
  playState: string;
  distanceMeters: number;
  speed: number;
  ballX: number;
  ballY: number;
  ballZ: number;
  airY?: number;
  hasShield?: boolean;
  slowRemaining?: number;
  ballColor: string;
  segments: Array<{
    zStart: number;
    zEnd: number;
    cx: number;
    w: number;
  }>;
  obstacles: Array<{
    z: number;
    x: number;
    w: number;
  }>;
  pads: Array<{
    z: number;
    x: number;
    w: number;
    t: 'j' | 'b' | 'i';
  }>;
  orbs?: Array<{
    z: number;
    x: number;
  }>;
}

export interface NashipakuSpectatorSnapshot {
  kind: 'nashipaku';
  mode: 'score' | 'time';
  playState: string;
  scoreLabel: string;
  stageNum: number;
  lives: number;
  mapIndex: number;
  // 残りドット位置の軽量ビット文字列（'0'=空, '1'=通常ドット, '2'=パワー梨）
  dotsCompact: string;
  px: number;
  py: number;
  pdir: string;
  bodyColor: string;
  bonusActive: boolean;
  bx: number;
  by: number;
  enemies: Array<{
    c: string;
    x: number;
    y: number;
    f: boolean;
    e: boolean;
  }>;
}

export interface IcchiSpectatorSnapshot {
  kind: 'icchi';
  roomTitle: string;
  status: string;
  roundNumber: number;
  clearCount: number;
  streakCount: number;
  promptGenre: string;
  promptText: string;
  playerCount: number;
  answeredCount: number;
  lastJudgment: string | null;
}

export type ArcadeGameSpectatorSnapshot =
  | SlopeSpectatorSnapshot
  | NashipakuSpectatorSnapshot
  | IcchiSpectatorSnapshot;

export async function fetchActiveArcadeSessions(): Promise<ActiveArcadeLiveSession[]> {
  const res = await callEdgeJson<{ sessions: ActiveArcadeLiveSession[] }>('arcade-spectate', {
    method: 'GET',
  });
  return res.sessions ?? [];
}

export async function upsertArcadeWatchSession(params: {
  gameId: string;
  gameTitle: string;
  status: 'playing' | 'paused';
  scoreLabel: string;
  stageLabel: string;
}): Promise<{ session_token?: string }> {
  return callEdgeJson<{ ok: boolean; session_token?: string }>('arcade-spectate', {
    method: 'POST',
    body: {
      action: 'upsert_session',
      game_id: params.gameId,
      game_title: params.gameTitle,
      status: params.status,
      score_label: params.scoreLabel,
      stage_label: params.stageLabel,
    },
  });
}

export async function endArcadeWatchSession(keepalive = false): Promise<void> {
  try {
    const supabase = getSupabaseClient();
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;

    await fetch(`${ENV.supabaseUrl}/functions/v1/arcade-spectate`, {
      method: 'POST',
      keepalive,
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: ENV.supabaseAnonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action: 'end_session' }),
    });
  } catch {
    // 終了時のネットワークエラーは無視（サーバー側28秒タイムアウトで自動回収）
  }
}

export async function sendArcadeSpectatorReaction(params: {
  targetUserId: string;
  kind: 'stamp' | 'comment';
  stampId?: ArcadeSpectatorStampId;
  commentText?: string;
}): Promise<{ reaction: ArcadeReactionEvent; newly_unlocked_achievements?: string[] }> {
  return callEdgeJson<{ reaction: ArcadeReactionEvent; newly_unlocked_achievements?: string[] }>(
    'arcade-spectate',
    {
      method: 'POST',
      body: {
        action: 'send_reaction',
        target_user_id: params.targetUserId,
        kind: params.kind,
        stamp_id: params.stampId ?? null,
        comment_text: params.commentText ?? '',
      },
    },
  );
}

/**
 * ロビー画面用：現在プレイ中のメンバー一覧をリアルタイム監視
 */
export function subscribeArcadeLobbySessions(onRefresh: () => void): { stop: () => void } {
  const supabase = getSupabaseClient();
  let stopped = false;
  let debounceId: number | null = null;

  const trigger = () => {
    if (stopped) return;
    if (debounceId !== null) window.clearTimeout(debounceId);
    debounceId = window.setTimeout(() => {
      debounceId = null;
      if (!stopped) onRefresh();
    }, 450);
  };

  const channel = supabase
    .channel('arcade-lobby-live-sessions')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'arcade_live_sessions' },
      trigger,
    )
    .subscribe();

  // タイムアウト失効（幽霊ルーム）の反映用30秒省エネバックアップ更新（通常入退室はRealtimeで即時反映）
  const pollId = window.setInterval(() => {
    if (!stopped && document.visibilityState === 'visible') {
      onRefresh();
    }
  }, 30_000);

  return {
    stop: () => {
      stopped = true;
      if (debounceId !== null) window.clearTimeout(debounceId);
      window.clearInterval(pollId);
      void supabase.removeChannel(channel);
    },
  };
}

export interface PlayerWatchBroadcaster {
  publishState: (
    snapshot: ArcadeGameSpectatorSnapshot,
    meta: {
      gameId: string;
      gameTitle: string;
      status: 'playing' | 'paused';
      scoreLabel: string;
      stageLabel: string;
    },
  ) => void;
  stop: () => void;
}

/**
 * プレイヤー側：110msスロットル付きの軽量状態配信＋12秒ハートビート＋切断時自動終了
 */
export function createPlayerWatchBroadcaster(params: {
  myUserId: string;
  onReaction: (ev: ArcadeReactionEvent) => void;
  onSpectatorCountChange?: (count: number) => void;
}): PlayerWatchBroadcaster {
  if (!params.myUserId) {
    return {
      publishState: () => {},
      stop: () => {},
    };
  }

  const supabase = getSupabaseClient();
  let stopped = false;
  let subscribed = false;
  let spectatorCount = 0;
  let lastBroadcastMs = 0;
  let latestSnapshot: ArcadeGameSpectatorSnapshot | null = null;
  let latestMeta: {
    gameId: string;
    gameTitle: string;
    status: 'playing' | 'paused';
    scoreLabel: string;
    stageLabel: string;
  } | null = null;
  let initialDbRegistered = false;
  let activeChannel: RealtimeChannel | null = null;
  let activeSessionToken = '';
  const recentReactions: ArcadeReactionEvent[] = [];

  const rememberReaction = (ev: ArcadeReactionEvent) => {
    if (!ev || !ev.id) return;
    if (recentReactions.some((item) => item.id === ev.id)) return;
    recentReactions.push(ev);
    if (recentReactions.length > 20) {
      recentReactions.splice(0, recentReactions.length - 20);
    }
  };

  const openWatchChannel = (sessionToken: string) => {
    if (stopped || !sessionToken || activeSessionToken === sessionToken) return;
    activeSessionToken = sessionToken;
    if (activeChannel) {
      void supabase.removeChannel(activeChannel);
      activeChannel = null;
      subscribed = false;
    }

    const channel: RealtimeChannel = supabase.channel(
      `arcade-watch-${params.myUserId}-${sessionToken}`,
      {
        config: {
          presence: { key: `player:${params.myUserId}` },
        },
      },
    );
    activeChannel = channel;

    const recountSpectators = () => {
      const state = channel.presenceState();
      let count = 0;
      for (const [key, presences] of Object.entries(state)) {
        if (key.startsWith('spectator:')) {
          count += Array.isArray(presences) ? presences.length : 1;
        }
      }
      if (count !== spectatorCount) {
        spectatorCount = count;
        params.onSpectatorCountChange?.(spectatorCount);
      }
    };

    channel
      .on('presence', { event: 'sync' }, recountSpectators)
      .on('presence', { event: 'join' }, () => {
        recountSpectators();
        // 新規観戦者が入室したら直ちに最新盤面スナップショット＋直近リアクション履歴を送信
        if (subscribed && latestSnapshot) {
          void channel.send({
            type: 'broadcast',
            event: 'state',
            payload: {
              snapshot: latestSnapshot,
              recentReactions: recentReactions.slice(-20),
              ts: Date.now(),
            },
          });
        }
      })
      .on('presence', { event: 'leave' }, recountSpectators)
      .on('broadcast', { event: 'request_state' }, () => {
        if (stopped || !subscribed || !latestSnapshot) return;
        void channel.send({
          type: 'broadcast',
          event: 'state',
          payload: {
            snapshot: latestSnapshot,
            recentReactions: recentReactions.slice(-20),
            ts: Date.now(),
          },
        });
      })
      .on('broadcast', { event: 'reaction' }, (msg) => {
        if (stopped || !msg.payload) return;
        const ev = msg.payload as ArcadeReactionEvent;
        rememberReaction(ev);
        params.onReaction(ev);
      })
      .subscribe(async (st) => {
        if (stopped) return;
        if (st === 'SUBSCRIBED') {
          subscribed = true;
          await channel.track({ role: 'player', at: Date.now() });
          if (latestSnapshot) {
            void channel.send({
              type: 'broadcast',
              event: 'state',
              payload: { snapshot: latestSnapshot, ts: Date.now() },
            });
          }
        }
      });
  };

  // 12秒ごとのハートビート（28秒タイムアウトによる幽霊ルーム自動消滅と対になる）
  const heartbeatTimer = window.setInterval(() => {
    if (stopped || !latestMeta) return;
    void upsertArcadeWatchSession(latestMeta)
      .then((res) => {
        if (res.session_token) openWatchChannel(res.session_token);
      })
      .catch(() => {});
  }, 12_000);

  const onPageHide = () => {
    if (stopped) return;
    void endArcadeWatchSession(true);
  };
  window.addEventListener('pagehide', onPageHide);

  return {
    publishState: (snapshot, meta) => {
      if (stopped) return;
      latestSnapshot = snapshot;
      latestMeta = meta;

      if (!initialDbRegistered) {
        initialDbRegistered = true;
        void upsertArcadeWatchSession(meta)
          .then((res) => {
            if (res.session_token) openWatchChannel(res.session_token);
          })
          .catch(() => {});
      }

      // 観戦者がいる間のみ 110ms（約9fps）スロットルで軽量JSONを送信し、観戦者0人時は帯域を一切消費しない
      const nowMs = Date.now();
      if (!subscribed || !activeChannel || spectatorCount <= 0 || nowMs - lastBroadcastMs < 110) {
        return;
      }
      lastBroadcastMs = nowMs;
      void activeChannel.send({
        type: 'broadcast',
        event: 'state',
        payload: { snapshot, ts: nowMs },
      });
    },
    stop: () => {
      if (stopped) return;
      stopped = true;
      window.clearInterval(heartbeatTimer);
      window.removeEventListener('pagehide', onPageHide);
      if (subscribed && activeChannel) {
        void activeChannel.send({
          type: 'broadcast',
          event: 'ended',
          payload: { ts: Date.now() },
        });
      }
      if (activeChannel) {
        void supabase.removeChannel(activeChannel);
        activeChannel = null;
      }
      void endArcadeWatchSession(true);
    },
  };
}

/**
 * 観戦者側：認証取得した使い捨てセッショントークン付きルームへ接続し、盤面JSON・リアクション・切断検知を購読
 */
export function subscribeSpectatorRoom(
  targetUserId: string,
  myUserId: string,
  sessionToken: string | undefined,
  callbacks: {
    onState: (snapshot: ArcadeGameSpectatorSnapshot) => void;
    onReaction: (ev: ArcadeReactionEvent) => void;
    onReactionHistory?: (list: ArcadeReactionEvent[]) => void;
    onSpectatorCountChange?: (count: number) => void;
    onSessionEnded: (reason: string) => void;
  },
): { stop: () => void } {
  const supabase = getSupabaseClient();
  let stopped = false;
  let lastPacketMs = Date.now();
  let sawPlayerPresence = false;
  let lastReportedSpectatorCount = -1;

  const topic = sessionToken
    ? `arcade-watch-${targetUserId}-${sessionToken}`
    : `arcade-watch-${targetUserId}`;
  const fallbackKey =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const channel: RealtimeChannel = supabase.channel(topic, {
    config: {
      presence: { key: `spectator:${myUserId || fallbackKey}` },
    },
  });

  const syncPresenceState = () => {
    if (stopped) return;
    const state = channel.presenceState();
    let hasPlayer = false;
    let spectatorCount = 0;
    for (const [key, presences] of Object.entries(state)) {
      if (key.startsWith('player:')) {
        hasPlayer = true;
      } else if (key.startsWith('spectator:')) {
        spectatorCount += Array.isArray(presences) ? presences.length : 1;
      }
    }
    if (spectatorCount !== lastReportedSpectatorCount) {
      lastReportedSpectatorCount = spectatorCount;
      callbacks.onSpectatorCountChange?.(Math.max(1, spectatorCount));
    }
    if (hasPlayer) {
      sawPlayerPresence = true;
      lastPacketMs = Date.now();
    } else if (sawPlayerPresence) {
      callbacks.onSessionEnded('プレイヤーの接続が終了しました。');
    }
  };

  channel
    .on('broadcast', { event: 'state' }, (msg) => {
      if (stopped) return;
      lastPacketMs = Date.now();
      const payload = msg.payload as
        | { snapshot?: ArcadeGameSpectatorSnapshot; recentReactions?: ArcadeReactionEvent[] }
        | undefined;
      if (payload?.snapshot) callbacks.onState(payload.snapshot);
      if (Array.isArray(payload?.recentReactions) && payload.recentReactions.length > 0) {
        callbacks.onReactionHistory?.(payload.recentReactions);
      }
    })
    .on('broadcast', { event: 'reaction' }, (msg) => {
      if (stopped || !msg.payload) return;
      callbacks.onReaction(msg.payload as ArcadeReactionEvent);
    })
    .on('broadcast', { event: 'ended' }, () => {
      if (!stopped) callbacks.onSessionEnded('プレイヤーがゲームを終了しました。');
    })
    .on('presence', { event: 'sync' }, syncPresenceState)
    .on('presence', { event: 'join' }, syncPresenceState)
    .on('presence', { event: 'leave' }, syncPresenceState)
    .subscribe(async (st) => {
      if (stopped) return;
      if (st === 'SUBSCRIBED') {
        await channel.track({ role: 'spectator', at: Date.now() });
        // 接続完了直後に現在盤面スナップショットと直近コメント履歴を明示要求
        void channel.send({
          type: 'broadcast',
          event: 'request_state',
          payload: { ts: Date.now() },
        });
      }
    });

  // 28秒間状態更新もPresenceも途絶えた場合は幽霊ルーム防止のため自動終了
  const watchdogId = window.setInterval(() => {
    if (stopped) return;
    if (Date.now() - lastPacketMs > 28_000) {
      callbacks.onSessionEnded('通信タイムアウトにより観戦セッションが終了しました。');
    }
  }, 4000);

  return {
    stop: () => {
      stopped = true;
      window.clearInterval(watchdogId);
      void supabase.removeChannel(channel);
    },
  };
}
