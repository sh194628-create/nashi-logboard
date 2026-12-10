// src/features/live/overlay/LiveOverlayScreen.ts
// 【仮実装】OBS等配信ソフト向け透過オーバーレイ専用ビュー
// ・ログイン不要・256bit暗号トークン付き閲覧専用URL (?overlay=live&token=...) で動作
// ・レイアウトやデザインは LiveOverlayLayoutConfig.ts および live-overlay.css と疎結合に分離

import '../../../styles/live-overlay.css';
import { ApiError } from '../../../api/edgeApi';
import {
  fetchLiveOverlayFeed,
  subscribeObsOverlayBroadcast,
  type LiveCommentItem,
  type LiveStatusInfo,
} from '../../../api/liveApi';
import { ensureReadableColor, LIVE_CONFIG } from '../../../config/liveConfig';
import { clearChildren, el } from '../../../utils/dom';
import {
  DEFAULT_LIVE_OVERLAY_LAYOUT,
  type LiveOverlayLayoutSpec,
} from './LiveOverlayLayoutConfig';

export function mountLiveOverlayScreen(
  container: HTMLElement,
  rawToken: string,
  customLayout?: Partial<LiveOverlayLayoutSpec>,
): { unmount: () => void } {
  const layout: LiveOverlayLayoutSpec = {
    ...DEFAULT_LIVE_OVERLAY_LAYOUT,
    ...(customLayout ?? {}),
  };

  document.documentElement.classList.add('obs-overlay-mode');
  document.title = '梨Live OBS Overlay — 梨Inc.';

  let destroyed = false;
  let revoked = false;
  let lastSeenId = 0;
  let lastRenderKey = '';
  let broadcastConnected = false;
  let currentStatus: LiveStatusInfo | null = null;
  let items: Array<{ data: LiveCommentItem; receivedAtMs: number }> = [];
  let broadcastSub: { stop: () => void } | null = null;
  let activeChannelKey = '';
  let pollTimer: number | null = null;

  const root = el('div', {
    className: 'obs-live-root',
    attrs: { 'data-anchor': layout.anchorPosition },
  });
  root.style.setProperty('--obs-max-width', `${layout.columnMaxWidthPx}px`);
  root.style.setProperty('--obs-pad', `${layout.viewportPaddingPx}px`);
  root.style.setProperty('--obs-author-size', `${layout.authorFontSizePx}px`);
  root.style.setProperty('--obs-body-size', `${layout.bodyFontSizePx}px`);
  root.style.setProperty('--obs-gap', `${layout.itemGapPx}px`);

  clearChildren(container);
  container.appendChild(root);

  const token = rawToken.trim();
  if (!/^[0-9a-f]{64}$/i.test(token)) {
    root.appendChild(
      el('div', {
        className: 'obs-live-error-box',
        text: '梨Live OBSオーバーレイ：有効な閲覧専用トークンが指定されていません。',
      }),
    );
    return {
      unmount: () => {
        document.documentElement.classList.remove('obs-overlay-mode');
        clearChildren(container);
      },
    };
  }

  const pushComment = (item: LiveCommentItem) => {
    if (items.some((x) => x.data.id === item.id)) return;
    if (item.id > lastSeenId) lastSeenId = item.id;
    items.push({ data: item, receivedAtMs: Date.now() });
    if (items.length > layout.maxVisibleItems * 2) {
      items = items.slice(-layout.maxVisibleItems * 2);
    }
    render();
  };

  const render = () => {
    if (destroyed) return;

    if (revoked) {
      if (lastRenderKey === 'REVOKED') return;
      lastRenderKey = 'REVOKED';
      clearChildren(root);
      root.appendChild(
        el('div', {
          className: 'obs-live-error-box',
          text: 'このOBSオーバーレイURLは無効化または再発行されました。梨Liveの設定画面から新しいURLを設定してください。',
        }),
      );
      return;
    }

    const nowMs = Date.now();
    const visible = items
      .filter(
        (entry) =>
          layout.autoHideAfterSeconds <= 0 ||
          nowMs - entry.receivedAtMs <= layout.autoHideAfterSeconds * 1000,
      )
      .slice(-layout.maxVisibleItems);

    const statusKey = `${Boolean(currentStatus?.is_live)}|${currentStatus?.stream_title ?? ''}`;
    const visibleKey = visible.map((v) => v.data.id).join(',');
    const nextRenderKey = `${statusKey}::${visibleKey}`;
    if (nextRenderKey === lastRenderKey) return;
    lastRenderKey = nextRenderKey;
    clearChildren(root);

    if (layout.showStatusPill && currentStatus?.is_live) {
      root.appendChild(
        el('div', {
          className: 'obs-live-status-pill',
          children: [
            el('span', {
              className: 'w-2.5 h-2.5 rounded-full bg-red-500 inline-block',
            }),
            el('span', {
              text: currentStatus.stream_title
                ? `ON AIR ｜ ${currentStatus.stream_title}`
                : 'ON AIR ｜ 梨Live',
            }),
          ],
        }),
      );
    }

    const streamBox = el('div', { className: 'obs-live-stream' });

    for (const { data: c } of visible) {
      if (c.comment_type === 'celebration') {
        streamBox.appendChild(
          el('div', {
            className: 'obs-live-card obs-live-card--celebration',
            children: [el('p', { className: 'obs-live-body', text: c.body_text })],
          }),
        );
        continue;
      }

      if (c.comment_type === 'logboard_action') {
        streamBox.appendChild(
          el('div', {
            className: 'obs-live-card obs-live-card--action',
            children: [el('p', { className: 'obs-live-body', text: c.body_text })],
          }),
        );
        continue;
      }

      const style = c.style_snapshot ?? {};
      const colorOpt = LIVE_CONFIG.nameColors.find((nc) => nc.id === style.nameColorId);
      const frameOpt = LIVE_CONFIG.frames.find((fr) => fr.id === style.frameId);
      const badgeOpt = LIVE_CONFIG.badges.find((bd) => bd.id === style.badgeId);

      const nameEl = el('span', {
        text: c.author_name,
      });
      nameEl.style.color = ensureReadableColor('#14120F', colorOpt?.overlayColor ?? '#FBF7EE');

      const card = el('div', {
        className: 'obs-live-card',
        children: [
          el('div', {
            className: 'obs-live-author-row',
            children: [
              badgeOpt && badgeOpt.symbol
                ? el('span', {
                    className: 'obs-live-badge',
                    text: `${badgeOpt.symbol} ${badgeOpt.tag}`.trim(),
                  })
                : null,
              nameEl,
              c.source === 'discord'
                ? el('span', {
                    className: 'text-[10px] font-bold text-[#C7B18E]',
                    text: '[Discord]',
                  })
                : null,
            ],
          }),
          el('p', {
            className: 'obs-live-body',
            text: c.body_text,
          }),
        ],
      });

      if (frameOpt && frameOpt.id !== 'standard') {
        card.style.borderColor = frameOpt.border;
      }

      streamBox.appendChild(card);
    }

    root.appendChild(streamBox);
  };

  const scheduleNextPoll = () => {
    if (destroyed || revoked) return;
    if (pollTimer !== null) window.clearTimeout(pollTimer);
    // Broadcast接続中は45秒間隔で省エネ運用、未接続時のみ15秒間隔でフォールバック
    const delayMs = broadcastConnected
      ? Math.max(15_000, layout.fallbackPollIntervalMs)
      : Math.min(15_000, Math.max(8_000, layout.fallbackPollIntervalMs));
    pollTimer = window.setTimeout(() => void pollOnce(), delayMs);
  };

  const pollOnce = async () => {
    if (destroyed || revoked) return;
    try {
      const res = await fetchLiveOverlayFeed(token, lastSeenId);
      if (destroyed) return;
      currentStatus = res.status;

      if (res.broadcast_channel_key && res.broadcast_channel_key !== activeChannelKey) {
        activeChannelKey = res.broadcast_channel_key;
        broadcastConnected = false;
        broadcastSub?.stop();
        broadcastSub = subscribeObsOverlayBroadcast(activeChannelKey, {
          onComment: (c) => pushComment(c),
          onStatus: (st) => {
            currentStatus = st;
            render();
          },
          onRevoked: () => {
            revoked = true;
            broadcastConnected = false;
            broadcastSub?.stop();
            render();
          },
          onConnectionChange: (connected) => {
            broadcastConnected = connected;
          },
        });
      }

      for (const c of res.comments) {
        pushComment(c);
      }
      render();
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        revoked = true;
        broadcastConnected = false;
        broadcastSub?.stop();
        render();
        return;
      }
    } finally {
      scheduleNextPoll();
    }
  };

  void pollOnce();
  const fadeTimer =
    layout.autoHideAfterSeconds > 0 ? window.setInterval(() => render(), 2000) : null;

  return {
    unmount: () => {
      destroyed = true;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      if (fadeTimer !== null) window.clearInterval(fadeTimer);
      broadcastSub?.stop();
      document.documentElement.classList.remove('obs-overlay-mode');
      clearChildren(container);
    },
  };
}
