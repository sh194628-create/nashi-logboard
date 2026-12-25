// src/features/live/overlay/steampunkOverlayBridge.ts
// 梨Live ⇔ スチームパンクOBSオーバーレイ（steampunk-pixel-automaton.html）疎結合ブリッジモジュール
// ・?obs=1 かつ有効な64桁hexトークンがある場合のみ自動接続（パラメータ無しの単体起動時は一切干渉しない）
// ・コメント（カスタム装飾・長文非省略・レベルアップ／新記録通知・ログボ実況）および 16:10⇔16:9 切替をリアルタイム同期
// ・Realtime 切断時の指数バックオフ自動再接続、差分ポーリング補完、コメントID重複排除を内蔵

import { ApiError } from '../../../api/edgeApi';
import {
  fetchLiveOverlayFeed,
  subscribeObsOverlayBroadcast,
  type LiveCommentItem,
  type LiveGameAspect,
  type LiveStatusInfo,
} from '../../../api/liveApi';
import { isEnvConfigured } from '../../../config/env';
import { ensureReadableColor, LIVE_CONFIG } from '../../../config/liveConfig';

export type AutomatonFrame = 'default' | 'brass' | 'emerald' | 'royal' | 'ember' | 'starlight';
export type AutomatonBubble = 'parchment' | 'moss' | 'amber' | 'slate' | 'rose' | 'midnight';
export type AutomatonKind = 'normal' | 'levelup' | 'record';

export interface NashiAutomatonCommentPayload {
  user: string;
  body: string;
  level?: number | string;
  badge?: string;
  nameColor?: string;
  frame?: AutomatonFrame;
  bubble?: AutomatonBubble;
  kind?: AutomatonKind;
}

interface NashiAutomatonApi {
  addComment(data: NashiAutomatonCommentPayload): void;
  pushComment(data: NashiAutomatonCommentPayload): void;
  setGameAspect(aspect: '16:9' | '16:10' | '16x9' | '16x10', immediate?: boolean): void;
  setVoiceLevel(level0to1: number): void;
  triggerSteam(): void;
  connectObsWs(url: string, password?: string, micName?: string): void;
  getState(): {
    gameAspect: string;
    boilerPressure: number;
    voiceLevel: number;
    queueLength: number;
  };
}

declare global {
  interface Window {
    NashiAutomaton?: NashiAutomatonApi;
  }
}

const OVERLAY_TOKEN_RE = /^[0-9a-f]{64}$/i;

const FRAME_TO_AUTOMATON: Record<string, { frame: AutomatonFrame; bubble: AutomatonBubble }> = {
  standard: { frame: 'default', bubble: 'parchment' },
  mint_card: { frame: 'emerald', bubble: 'moss' },
  wood_ribbon: { frame: 'brass', bubble: 'parchment' },
  forest_stage: { frame: 'emerald', bubble: 'moss' },
  honey_ticket: { frame: 'ember', bubble: 'amber' },
  sakura_letter: { frame: 'ember', bubble: 'rose' },
  starlight_box: { frame: 'royal', bubble: 'midnight' },
  grand_gold: { frame: 'starlight', bubble: 'amber' },
};

const BUBBLE_BG_HEX: Record<AutomatonBubble, string> = {
  parchment: '#f4ebd0',
  moss: '#ddebd8',
  amber: '#f5db76',
  slate: '#dce2df',
  rose: '#f7dfd8',
  midnight: '#1a110b',
};

function resolveCelebrationKind(item: LiveCommentItem): { kind: AutomatonKind; badge: string } {
  const ev = typeof item.meta?.event === 'string' ? item.meta.event : '';
  const body = item.body_text || '';

  if (
    ev === 'live_level_up' ||
    ev === 'logboard_level_up' ||
    ev === 'arcade_level_up' ||
    /LEVEL\s*UP|レベルアップ/i.test(body)
  ) {
    return { kind: 'levelup', badge: '🎉' };
  }

  if (
    ev === 'arcade_new_best' ||
    ev === 'streak_record' ||
    ev === 'post_milestone' ||
    /NEW\s*RECORD|新記録|自己ベスト|マイルストーン|初投稿/i.test(body)
  ) {
    return { kind: 'record', badge: '🏆' };
  }

  return { kind: 'levelup', badge: '🎊' };
}

/**
 * 梨Live コメントデータ → steampunk-pixel-automaton.html の addComment 形式へ安全に変換
 * ・長文は一切トリミングせずそのまま渡してロータリーカッター裁断機構へ委譲
 * ・欠損・未設定のカスタム装飾は安全にデフォルトへフォールバック
 */
export function mapLiveCommentToAutomaton(item: LiveCommentItem): NashiAutomatonCommentPayload {
  const user = (item.author_name || '匿名').trim() || '匿名';
  const body = typeof item.body_text === 'string' ? item.body_text : '';
  const level =
    typeof item.author_live_level === 'number' && Number.isFinite(item.author_live_level)
      ? Math.max(1, Math.floor(item.author_live_level))
      : 1;

  if (item.comment_type === 'celebration') {
    const resolved = resolveCelebrationKind(item);
    return {
      user,
      body,
      level,
      badge: resolved.badge,
      nameColor: '#1a110b',
      frame: resolved.kind === 'record' ? 'emerald' : 'starlight',
      bubble: resolved.kind === 'record' ? 'moss' : 'amber',
      kind: resolved.kind,
    };
  }

  if (item.comment_type === 'logboard_action') {
    return {
      user,
      body,
      badge: '📌',
      nameColor: '#15733A',
      frame: 'emerald',
      bubble: 'moss',
      kind: 'normal',
    };
  }

  if (item.comment_type === 'system') {
    return {
      user: user || '梨Live',
      body,
      badge: '⚙',
      nameColor: '#573722',
      frame: 'brass',
      bubble: 'slate',
      kind: 'normal',
    };
  }

  const style = item.style_snapshot ?? {};
  const mappedFrame = FRAME_TO_AUTOMATON[style.frameId ?? ''] ?? {
    frame: 'default' as AutomatonFrame,
    bubble: 'parchment' as AutomatonBubble,
  };
  const bubbleBg = BUBBLE_BG_HEX[mappedFrame.bubble];
  const isDarkBubble = mappedFrame.bubble === 'midnight';

  const colorOpt =
    LIVE_CONFIG.nameColors.find((c) => c.id === style.nameColorId) ?? LIVE_CONFIG.nameColors[0];
  const readableNameColor = ensureReadableColor(
    bubbleBg,
    isDarkBubble ? colorOpt.overlayColor : colorOpt.color,
    isDarkBubble ? colorOpt.color : colorOpt.overlayColor,
  );

  const badgeOpt = LIVE_CONFIG.badges.find((b) => b.id === style.badgeId);
  const badgeSymbol = badgeOpt?.symbol ?? '';

  return {
    user,
    body,
    level,
    badge: badgeSymbol,
    nameColor: readableNameColor,
    frame: mappedFrame.frame,
    bubble: mappedFrame.bubble,
    kind: 'normal',
  };
}

function waitForAutomatonApi(timeoutMs = 8000): Promise<NashiAutomatonApi | null> {
  if (window.NashiAutomaton) return Promise.resolve(window.NashiAutomaton);
  return new Promise((resolve) => {
    const start = Date.now();
    const timer = window.setInterval(() => {
      if (window.NashiAutomaton) {
        window.clearInterval(timer);
        resolve(window.NashiAutomaton);
      } else if (Date.now() - start >= timeoutMs) {
        window.clearInterval(timer);
        resolve(null);
      }
    }, 50);
  });
}

async function startSteampunkOverlayBridge(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const isObs = params.get('obs') === '1';
  const rawToken = (params.get('token') ?? '').trim().toLowerCase();

  // 単体起動（デモ・見た目確認時）は一切介入せずそのまま動作させる
  if (!isObs || !rawToken) return;

  // OBSブラウザソースでルート要素の背景が確実に透過されるよう保証
  document.documentElement.classList.add('obs-transparent');
  document.documentElement.style.backgroundColor = 'transparent';

  const api = await waitForAutomatonApi();
  if (!api) return;

  if (!OVERLAY_TOKEN_RE.test(rawToken)) {
    api.addComment({
      user: '梨Live システム',
      body: 'OBSオーバーレイURLのトークン形式が正しくありません。配信画面からURLをコピーし直してください。',
      badge: '⚠',
      frame: 'ember',
      bubble: 'rose',
      kind: 'normal',
    });
    return;
  }

  if (!isEnvConfigured()) {
    api.addComment({
      user: '梨Live システム',
      body: '接続先環境変数（SUPABASE_URL / ANON_KEY）が未設定のため梨Liveへ接続できません。',
      badge: '⚠',
      frame: 'ember',
      bubble: 'rose',
      kind: 'normal',
    });
    return;
  }

  const explicitGameParam = params.get('game');
  const seenCommentIds = new Set<number>();
  let initialized = false;
  let revoked = false;
  let lastSeenId = 0;
  let activeChannelKey = '';
  let broadcastConnected = false;
  let reconnectAttempt = 0;
  let broadcastSub: { stop: () => void } | null = null;
  let pollTimer: number | null = null;
  let reconnectTimer: number | null = null;
  let lastAppliedAspect: LiveGameAspect | null =
    explicitGameParam === '16x9' ? '16:9' : explicitGameParam === '16x10' ? '16:10' : null;
  let lastSeenServerAspect: LiveGameAspect | null = null;

  const rememberCommentId = (id: number) => {
    if (id <= 0) return;
    seenCommentIds.add(id);
    if (id > lastSeenId) lastSeenId = id;
    if (seenCommentIds.size > 1000) {
      const oldest = seenCommentIds.values().next().value;
      if (typeof oldest === 'number') seenCommentIds.delete(oldest);
    }
  };

  const deliverComment = (item: LiveCommentItem, isTest = false) => {
    if (!isTest && item.id > 0) {
      if (seenCommentIds.has(item.id)) return;
      rememberCommentId(item.id);
    }
    api.addComment(mapLiveCommentToAutomaton(item));
  };

  const applyAspectIfChanged = (aspect: LiveGameAspect | undefined, immediate: boolean) => {
    if (aspect !== '16:9' && aspect !== '16:10') return;
    if (lastAppliedAspect === aspect) return;
    lastAppliedAspect = aspect;
    api.setGameAspect(aspect, immediate);
  };

  const handleRevoked = () => {
    if (revoked) return;
    revoked = true;
    broadcastConnected = false;
    if (pollTimer !== null) {
      window.clearTimeout(pollTimer);
      pollTimer = null;
    }
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    broadcastSub?.stop();
    broadcastSub = null;
    api.addComment({
      user: '梨Live システム',
      body: 'このOBSオーバーレイURLは無効化または再発行されました。梨Liveの配信画面から新しいURLを設定してください。',
      badge: '🔒',
      frame: 'ember',
      bubble: 'rose',
      kind: 'normal',
    });
  };

  const scheduleReconnect = () => {
    if (revoked || !activeChannelKey || broadcastConnected) return;
    if (reconnectTimer !== null) return;
    const delayMs = Math.min(30_000, 3_000 * Math.pow(2, Math.min(reconnectAttempt, 4)));
    reconnectAttempt++;
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      if (revoked || broadcastConnected) return;
      connectBroadcast(activeChannelKey);
    }, delayMs);
  };

  const connectBroadcast = (channelKey: string) => {
    if (revoked || !channelKey) return;
    activeChannelKey = channelKey;
    broadcastSub?.stop();
    broadcastSub = subscribeObsOverlayBroadcast(channelKey, {
      onComment: (c) => deliverComment(c, false),
      onTestComment: (c) => deliverComment(c, true),
      onAspect: (aspect, immediate) => {
        lastSeenServerAspect = aspect;
        applyAspectIfChanged(aspect, immediate);
      },
      onStatus: (st: LiveStatusInfo) => {
        if (st.game_aspect === '16:9' || st.game_aspect === '16:10') {
          if (st.game_aspect !== lastSeenServerAspect) {
            lastSeenServerAspect = st.game_aspect;
            applyAspectIfChanged(st.game_aspect, false);
          }
        }
      },
      onRevoked: () => handleRevoked(),
      onConnectionChange: (connected) => {
        const wasConnected = broadcastConnected;
        broadcastConnected = connected;
        if (connected) {
          reconnectAttempt = 0;
          if (reconnectTimer !== null) {
            window.clearTimeout(reconnectTimer);
            reconnectTimer = null;
          }
          // 再接続完了時は切断中の取りこぼしコメントを1回だけ差分同期
          if (!wasConnected && initialized) {
            void pollFeedOnce();
          }
        } else if (!revoked) {
          scheduleReconnect();
        }
      },
    });
  };

  const scheduleNextPoll = () => {
    if (revoked) return;
    if (pollTimer !== null) window.clearTimeout(pollTimer);
    // Realtime接続中は45秒間隔で省エネ補完、切断中のみ10秒間隔で取りこぼし補完
    const delayMs = broadcastConnected ? 45_000 : 10_000;
    pollTimer = window.setTimeout(() => void pollFeedOnce(), delayMs);
  };

  const pollFeedOnce = async () => {
    if (revoked) return;
    try {
      const feed = await fetchLiveOverlayFeed(rawToken, initialized ? lastSeenId : 0);
      if (revoked) return;

      if (feed.broadcast_channel_key && feed.broadcast_channel_key !== activeChannelKey) {
        connectBroadcast(feed.broadcast_channel_key);
      }

      if (!initialized) {
        // 初回接続時：過去ログの一括再生を防ぎ、最新IDを基準点として記録（以降のリアルタイムコメントを順次描画）
        for (const c of feed.comments) {
          rememberCommentId(c.id);
        }
        if (feed.status.game_aspect === '16:9' || feed.status.game_aspect === '16:10') {
          lastSeenServerAspect = feed.status.game_aspect;
          // URLクエリに &game= 明示指定が無ければDBの現在比率へ即時同期
          if (!explicitGameParam) {
            applyAspectIfChanged(feed.status.game_aspect, true);
          }
        }
        initialized = true;
      } else {
        for (const c of feed.comments) {
          deliverComment(c, false);
        }
        if (
          (feed.status.game_aspect === '16:9' || feed.status.game_aspect === '16:10') &&
          feed.status.game_aspect !== lastSeenServerAspect
        ) {
          lastSeenServerAspect = feed.status.game_aspect;
          applyAspectIfChanged(feed.status.game_aspect, false);
        }
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        handleRevoked();
        return;
      }
    } finally {
      scheduleNextPoll();
    }
  };

  window.addEventListener('online', () => {
    if (revoked) return;
    if (activeChannelKey && !broadcastConnected) {
      reconnectAttempt = 0;
      connectBroadcast(activeChannelKey);
    }
    void pollFeedOnce();
  });

  window.addEventListener('beforeunload', () => {
    if (pollTimer !== null) window.clearTimeout(pollTimer);
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    broadcastSub?.stop();
  });

  await pollFeedOnce();
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', () => void startSteampunkOverlayBridge());
} else {
  void startSteampunkOverlayBridge();
}
