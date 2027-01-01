// src/features/live/LiveScreen.ts
// 梨Live メイン画面（Discord配信連動・双方向コメント・ログボ自動実況・お祝い自動通知・コメント装飾カスタム）
// ・動画プレイヤーは持たず、Discord配信中に視聴者が参加して盛り上がる軽量リアルタイム連動画面
// ・非配信時でも直近の配信ログ確認およびコメント表示スタイルのカスタマイズが可能

import { ApiError } from '../../api/edgeApi';
import {
  fetchLiveDashboard,
  postLiveComment,
  startLiveStreamSession,
  subscribeLiveRealtime,
  updateLiveCommentStyle,
  type LiveCommentItem,
  type LiveDashboardPayload,
} from '../../api/liveApi';
import {
  readInitialLiveViewIntent,
  updateLiveViewInUrl,
  type LiveViewMode,
} from '../../config/apps';
import { ENV } from '../../config/env';
import {
  ensureReadableColor,
  getLiveLevelProgressPercent,
  getLiveNextLevelThreshold,
  LIVE_CONFIG,
  type LiveCommentStyle,
} from '../../config/liveConfig';
import { DISPLAY_VERSION } from '../../config/version';
import { hasUnreadChangelog } from '../../state/store';
import { renderUserAvatar, renderUserTitleBadge } from '../../utils/avatar';
import { clearChildren, el, svgEl } from '../../utils/dom';
import { countChars } from '../../utils/emoji';
import {
  createNativeDialog,
  nextUiId,
  runViewTransition,
  wirePopoverTrigger,
} from '../../utils/modernUi';
import { getTheme, toggleTheme } from '../../utils/theme';
import { formatRelativeTime } from '../../utils/time';
import { openChangelogModal } from '../changelog/ChangelogModal';
import { createEmojiPicker } from '../composer/EmojiPicker';
import { launchConfetti, showToast } from '../layout/ToastAndConfetti';
import { openLiveSettingsModal } from './LiveSettingsModal';
import { createLiveStudioView } from './LiveStudioView';

export interface LiveScreenCallbacks {
  onBackToPortal: () => void;
  onAuthError: (err: ApiError) => void;
  onLogout: () => void;
}

export function mountLiveScreen(
  container: HTMLElement,
  callbacks: LiveScreenCallbacks,
): { unmount: () => void } {
  let unmounted = false;
  let dashboard: LiveDashboardPayload | null = null;
  let loading = true;
  let loadError: string | null = null;
  let realtimeConnected = false;
  let xpCooldownSec = 0;
  let sendCooldownSec = 0;
  let submittingComment = false;
  let savingStyle = false;
  let activeRightTab: 'style' | 'guide' = 'style';
  let viewMode: LiveViewMode = 'viewer';
  let pendingInitialViewIntent: LiveViewMode = readInitialLiveViewIntent();
  let startingStream = false;
  let studioController: { rootEl: HTMLElement; syncDashboard: (next: LiveDashboardPayload) => void } | null =
    null;

  // スタイル編集中のローカルドラフト
  let draftStyle: Required<LiveCommentStyle> = {
    nameColorId: 'default',
    frameId: 'standard',
    badgeId: 'seedling',
  };

  const root = el('div', { className: 'portal-root' });
  clearChildren(container);
  container.appendChild(root);

  const headerSlot = el('div', { className: 'shrink-0' });
  const statusSlot = el('div', { className: 'shrink-0' });
  const studioSlot = el('div', { className: 'hidden shrink-0' });
  const commentsStreamEl = el('div', {
    className:
      'flex-1 min-h-[280px] max-h-[56dvh] lg:max-h-none overflow-y-auto rounded-3xl bg-beige-50 border-2 border-beige-300 p-3.5 flex flex-col gap-2.5 shadow-sm',
  });
  const composerSlot = el('div', { className: 'shrink-0' });
  const sidePanelSlot = el('div', { className: 'w-full lg:w-80 shrink-0 flex flex-col gap-3' });

  const mainLayout = el('main', {
    className:
      'w-full max-w-6xl mx-auto flex-1 min-h-0 px-3 sm:px-6 py-4 flex flex-col gap-3',
    children: [
      statusSlot,
      studioSlot,
      el('div', {
        className: 'flex-1 min-h-0 flex flex-col lg:flex-row gap-3.5',
        children: [
          el('div', {
            className: 'flex-1 min-w-0 min-h-0 flex flex-col gap-2.5',
            children: [commentsStreamEl, composerSlot],
          }),
          sidePanelSlot,
        ],
      }),
    ],
  });

  root.appendChild(headerSlot);
  root.appendChild(mainLayout);

  const isSelfActiveStreamer = (): boolean => {
    if (!dashboard) return false;
    if (dashboard.me.is_active_streamer) return true;
    return (
      Boolean(dashboard.status.is_live) &&
      dashboard.status.active_streamer_user_id === dashboard.me.user_id
    );
  };

  const isOtherStreaming = (): boolean => {
    if (!dashboard) return false;
    return Boolean(dashboard.status.is_live) && !isSelfActiveStreamer();
  };

  const getActiveStreamerDisplayName = (): string => {
    const names = dashboard?.status.streamer_names ?? [];
    if (names.length > 0 && names[0]) return names.join('・');
    return '他のメンバー';
  };

  const switchViewMode = (nextMode: LiveViewMode, historyMode: 'push' | 'replace' = 'push') => {
    if (nextMode === 'studio' && !isSelfActiveStreamer()) {
      viewMode = 'viewer';
      updateLiveViewInUrl('viewer', 'replace');
      renderStudioSection();
      renderHeaderAndStatus();
      return;
    }
    viewMode = nextMode;
    updateLiveViewInUrl(nextMode, historyMode);
    renderStudioSection();
    renderHeaderAndStatus();
  };

  const openChannelSettingsModal = () => {
    if (!dashboard) return;
    openLiveSettingsModal({
      initialSettings: dashboard.settings,
      initialStatus: dashboard.status,
      initialTokenStatus: dashboard.overlay_token_status,
      initialCatalog: dashboard.discord_channels,
      onUpdated: (patch) => {
        if (!dashboard) return;
        if (patch.settings) dashboard.settings = patch.settings;
        if (patch.status) dashboard.status = patch.status;
        if (patch.tokenStatus) dashboard.overlay_token_status = patch.tokenStatus;
        renderAll();
      },
    });
  };

  const renderStudioSection = () => {
    const showStudio = viewMode === 'studio' && Boolean(dashboard) && isSelfActiveStreamer();
    studioSlot.classList.toggle('hidden', !showStudio);
    statusSlot.classList.toggle('hidden', showStudio);

    if (!showStudio || !dashboard) {
      studioController = null;
      clearChildren(studioSlot);
      return;
    }

    if (!studioController) {
      studioController = createLiveStudioView({
        dashboard,
        onStatusUpdated: (nextStatus) => {
          if (!dashboard) return;
          dashboard.status = nextStatus;
          renderHeaderAndStatus();
          renderComposer();
        },
        onTokenStatusUpdated: (nextTokenStatus) => {
          if (!dashboard) return;
          dashboard.my_overlay_token_status = nextTokenStatus;
        },
        onConfigUpdated: (nextConfig) => {
          if (!dashboard) return;
          dashboard.my_streamer_config = nextConfig;
        },
        onSwitchToViewerKeepStream: () => {
          switchViewMode('viewer', 'push');
          showToast('配信を維持したまま視聴者画面へ切り替えました。', 'info', 2500);
        },
        onStreamEnded: (nextStatus) => {
          if (!dashboard) return;
          dashboard.status = nextStatus;
          dashboard.me.is_active_streamer = false;
          dashboard.me.is_discord_streaming_self = false;
          dashboard.me.can_enter_studio = true;
          switchViewMode('viewer', 'replace');
          renderComposer();
        },
        onOpenChannelSettings:
          dashboard.me.can_manage_live !== false ? openChannelSettingsModal : undefined,
        onAuthError: callbacks.onAuthError,
      });
      clearChildren(studioSlot);
      studioSlot.appendChild(studioController.rootEl);
    } else {
      studioController.syncDashboard(dashboard);
    }
  };

  const claimAndEnterStudio = async (streamTitle?: string) => {
    if (!dashboard || startingStream) return;
    startingStream = true;
    renderHeaderAndStatus();
    try {
      const res = await startLiveStreamSession(
        streamTitle,
        dashboard.my_streamer_config?.default_game_aspect,
      );
      if (unmounted || !dashboard) return;
      dashboard.status = res.status;
      dashboard.me.is_active_streamer = true;
      dashboard.me.can_enter_studio = true;
      switchViewMode('studio', 'push');
      renderComposer();
      showToast('配信画面（配信者コンソール）へ移動しました！', 'success', 2500);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'STREAM_OCCUPIED') {
          const who = String(err.extra?.streamer_name ?? '他のメンバー');
          showToast(`現在 ${who} さんが配信中のため配信画面へ入れません。`, 'error', 4000);
          void loadDashboard(true);
          return;
        }
        if (err.status === 401 || err.status === 403) {
          callbacks.onAuthError(err);
          return;
        }
      }
      showToast('配信セッションの開始に失敗しました。時間をおいて再度お試しください。', 'error');
    } finally {
      startingStream = false;
      renderHeaderAndStatus();
    }
  };

  const openStartStreamConfirmModal = () => {
    if (!dashboard) return;
    if (isOtherStreaming()) {
      showToast(
        `現在 ${getActiveStreamerDisplayName()} さんが配信中のため、新しく配信を開始できません。`,
        'error',
        3500,
      );
      return;
    }

    // Discord上で自分がすでに配信中、または自分のセッション継続中なら確認なしでスムーズに移行
    if (isSelfActiveStreamer()) {
      if (dashboard.status.active_streamer_user_id !== dashboard.me.user_id) {
        void claimAndEnterStudio(dashboard.status.stream_title);
      } else {
        switchViewMode('studio', 'push');
      }
      return;
    }

    const titleId = nextUiId('live-start-title');
    const dlg = createNativeDialog({
      className: 'max-w-md',
      closedby: 'any',
      labelledBy: titleId,
    });
    const close = () => dlg.close('dismiss');

    const titleInput = el('input', {
      className:
        'w-full min-h-[44px] rounded-xl border-2 border-beige-300 bg-white px-3.5 py-2 text-sm font-bold text-beige-900 focus:border-nashi-600',
      attrs: {
        type: 'text',
        maxlength: '100',
        placeholder: `${dashboard.me.display_name}さんの配信`,
        value: `${dashboard.me.display_name}さんの配信`,
        autofocus: '',
      },
    });

    const headerCloseBtn = el('button', {
      className:
        'nashi-btn-transition nashi-touch-target inline-flex items-center justify-center rounded-xl bg-beige-200 hover:bg-beige-300 text-beige-900 px-2.5 text-sm font-black',
      text: '✕',
      attrs: { type: 'button', 'aria-label': 'モーダルを閉じる' },
    });
    headerCloseBtn.addEventListener('click', close);

    const cancelBtn = el('button', {
      className:
        'nashi-btn-transition min-h-[44px] rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 text-beige-900 px-4 py-2 text-xs font-bold',
      text: 'キャンセル',
      attrs: { type: 'button' },
    });
    cancelBtn.addEventListener('click', close);

    const startBtn = el('button', {
      className:
        'nashi-btn-transition min-h-[44px] rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-600 hover:from-nashi-800 hover:to-nashi-700 text-white px-4 py-2 text-xs font-black shadow-soft',
      text: '🎬 自分の配信を開始して配信画面へ',
      attrs: { type: 'button' },
    });
    startBtn.addEventListener('click', () => {
      const title = titleInput.value.trim();
      dlg.close('submit');
      void claimAndEnterStudio(title);
    });

    const panel = el('div', {
      className: 'nashi-modal-panel',
      children: [
        el('div', {
          className: 'nashi-modal-header',
          children: [
            el('h2', {
              className: 'text-base font-black text-beige-900',
              text: '🎬 自分の配信セッションを開始しますか？',
              attrs: { id: titleId },
            }),
            headerCloseBtn,
          ],
        }),
        el('div', {
          className: 'nashi-modal-body flex flex-col gap-3.5',
          children: [
            el('p', {
              className: 'text-xs font-bold text-beige-700 leading-relaxed',
              text: '配信準備やテスト・手動配信を開始し、あなた専用の配信画面（OBSスチームパンクオーバーレイ管理・16:10⇔16:9切替）へ移動します。配信中は他のメンバーから設定が上書きされないようロックされます。',
            }),
            el('label', {
              className: 'flex flex-col gap-1.5 text-xs font-black text-beige-800',
              children: [el('span', { text: '配信タイトル（任意・開始後も変更可能）' }), titleInput],
            }),
          ],
        }),
        el('div', {
          className: 'nashi-modal-footer',
          children: [cancelBtn, startBtn],
        }),
      ],
    });

    dlg.dialog.appendChild(panel);
    dlg.show();
    titleInput.focus();
  };

  const isNearBottom = (): boolean => {
    const threshold = 90;
    return (
      commentsStreamEl.scrollHeight - commentsStreamEl.scrollTop - commentsStreamEl.clientHeight <=
      threshold
    );
  };

  const scrollToBottom = () => {
    requestAnimationFrame(() => {
      commentsStreamEl.scrollTop = commentsStreamEl.scrollHeight;
    });
  };

  const appendOrMergeComment = (item: LiveCommentItem) => {
    if (!dashboard) return;
    const exists = dashboard.comments.some((c) => c.id === item.id);
    if (exists) return;
    const shouldStick = isNearBottom();
    dashboard.comments = [...dashboard.comments, item].slice(-120);
    renderCommentsList();
    if (shouldStick) scrollToBottom();
  };

  const loadDashboard = async (silent = false) => {
    if (!silent) {
      loading = true;
      loadError = null;
      renderAll();
    }

    try {
      const res = await fetchLiveDashboard(false);
      if (unmounted) return;
      dashboard = res;
      xpCooldownSec = res.me.xp_cooldown_remaining;
      draftStyle = {
        nameColorId: res.me.comment_style.nameColorId ?? 'default',
        frameId: res.me.comment_style.frameId ?? 'standard',
        badgeId: res.me.comment_style.badgeId ?? 'seedling',
      };
      loading = false;
      loadError = null;

      // URL直打ち (?app=live&view=studio) のFail-Closed検証
      if (pendingInitialViewIntent === 'studio') {
        pendingInitialViewIntent = 'viewer';
        if (isSelfActiveStreamer()) {
          if (dashboard.status.active_streamer_user_id !== dashboard.me.user_id) {
            void claimAndEnterStudio(dashboard.status.stream_title);
          } else {
            viewMode = 'studio';
            updateLiveViewInUrl('studio', 'replace');
          }
        } else if (isOtherStreaming()) {
          viewMode = 'viewer';
          updateLiveViewInUrl('viewer', 'replace');
          showToast(
            `現在 ${getActiveStreamerDisplayName()} さんが配信中のため、視聴者画面を表示しています。`,
            'info',
            4000,
          );
        } else {
          viewMode = 'viewer';
          updateLiveViewInUrl('viewer', 'replace');
          showToast('配信を開始するには右上の「配信する」ボタンから開始してください。', 'info', 3500);
        }
      } else if (viewMode === 'studio' && !isSelfActiveStreamer()) {
        // 配信画面滞在中に配信が終了または他メンバーへ移った場合は安全に視聴者画面へ退避
        viewMode = 'viewer';
        updateLiveViewInUrl('viewer', 'replace');
        if (isOtherStreaming()) {
          showToast(
            `現在 ${getActiveStreamerDisplayName()} さんが配信中のため視聴者画面へ戻りました。`,
            'info',
            3500,
          );
        }
      }

      renderAll();
      if (!silent) scrollToBottom();
    } catch (err) {
      if (unmounted) return;
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        callbacks.onAuthError(err);
        return;
      }
      loading = false;
      loadError =
        '梨Live データの取得に失敗しました（0018マイグレーションおよび nashi-live Edge Function のデプロイをご確認ください）。';
      renderAll();
    }
  };

  const renderSingleCommentCard = (c: LiveCommentItem): HTMLElement => {
    const isDark = getTheme() === 'dark';

    if (c.comment_type === 'celebration') {
      const box = el('div', {
        className: 'rounded-2xl border-2 px-4 py-3 shadow-sm flex items-center justify-between gap-2',
        children: [
          el('p', {
            className: 'text-xs sm:text-sm font-black leading-relaxed',
            text: c.body_text,
          }),
          el('span', {
            className: 'text-[10px] font-bold shrink-0',
            text: formatRelativeTime(c.created_at),
          }),
        ],
      });
      box.style.background = isDark
        ? 'linear-gradient(90deg, #3D2E12 0%, #24201B 50%, #193120 100%)'
        : 'linear-gradient(90deg, #FEF3C7 0%, #FBF7EE 50%, #E2F3DA 100%)';
      box.style.borderColor = isDark ? '#F59E0B' : '#FBBF24';
      box.style.color = isDark ? '#FEF3C7' : '#2D2820';
      const tsEl = box.lastElementChild as HTMLElement | null;
      if (tsEl) tsEl.style.color = isDark ? '#D6CBB8' : '#655A49';
      return box;
    }

    if (c.comment_type === 'logboard_action') {
      const box = el('div', {
        className: 'rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-2',
        children: [
          el('p', {
            className: 'text-xs font-black leading-relaxed',
            text: c.body_text,
          }),
          el('span', {
            className: 'text-[10px] font-bold shrink-0',
            text: formatRelativeTime(c.created_at),
          }),
        ],
      });
      box.style.backgroundColor = isDark ? '#1A2F20' : '#F2FAEE';
      box.style.borderColor = isDark ? '#4B9A4A' : '#85C850';
      box.style.color = isDark ? '#D9F99D' : '#123820';
      const tsEl = box.lastElementChild as HTMLElement | null;
      if (tsEl) tsEl.style.color = isDark ? '#B7D4B2' : '#4E654D';
      return box;
    }

    const style = c.style_snapshot ?? {};
    const colorOpt =
      LIVE_CONFIG.nameColors.find((nc) => nc.id === style.nameColorId) ?? LIVE_CONFIG.nameColors[0];
    const frameOpt =
      LIVE_CONFIG.frames.find((fr) => fr.id === style.frameId) ?? LIVE_CONFIG.frames[0];
    const badgeOpt =
      LIVE_CONFIG.badges.find((bd) => bd.id === style.badgeId) ?? LIVE_CONFIG.badges[0];

    const cardBg = isDark ? frameOpt.darkBg : frameOpt.bg;
    const cardBorder = isDark ? frameOpt.darkBorder : frameOpt.border;
    const bodyTextColor = ensureReadableColor(cardBg, isDark ? '#F7F3EA' : '#231F18');
    const subTextColor = ensureReadableColor(cardBg, isDark ? '#C9BFA9' : '#5E5344');
    const levelTextColor = ensureReadableColor(cardBg, isDark ? '#9CE27B' : '#1E5B32');
    const readableNameColor = ensureReadableColor(
      cardBg,
      isDark ? colorOpt.overlayColor : colorOpt.color,
      isDark ? colorOpt.color : colorOpt.overlayColor,
    );

    const nameSpan = el('span', {
      className: 'text-xs sm:text-sm font-black truncate',
      text: c.author_name,
    });
    nameSpan.style.color = readableNameColor;

    const liveBadgePill =
      badgeOpt && badgeOpt.symbol
        ? el('span', {
            className:
              'inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-black shrink-0',
            text: `${badgeOpt.symbol} ${badgeOpt.tag}`.trim(),
          })
        : null;
    if (liveBadgePill) {
      liveBadgePill.style.backgroundColor = isDark ? '#203827' : '#E2F3DA';
      liveBadgePill.style.border = `1px solid ${isDark ? frameOpt.darkBorder : frameOpt.accent}`;
      liveBadgePill.style.color = isDark ? '#D6F5C9' : '#123820';
    }

    const levelSpan = el('span', {
      className: 'text-[10px] font-bold',
      text: `Live Lv.${c.author_live_level}`,
    });
    levelSpan.style.color = levelTextColor;

    const discordBadge =
      c.source === 'discord'
        ? el('span', {
            className: 'rounded px-1.5 py-0.2 text-[9px] font-black',
            text: 'Discord連携',
          })
        : null;
    if (discordBadge) {
      discordBadge.style.backgroundColor = isDark ? '#3A342B' : '#ECE0C8';
      discordBadge.style.color = isDark ? '#EFE7D8' : '#494034';
    }

    const timeSpan = el('span', {
      className: 'text-[10px] font-bold shrink-0',
      text: formatRelativeTime(c.created_at),
    });
    timeSpan.style.color = subTextColor;

    const bodyP = el('p', {
      className: 'text-sm font-bold whitespace-pre-wrap break-words leading-relaxed',
      text: c.body_text,
    });
    bodyP.style.color = bodyTextColor;

    const cosmeticsTitle = renderUserTitleBadge(c.meta?.cosmetics, true);

    const card = el('article', {
      className: 'rounded-2xl p-3 flex items-start gap-2.5 transition shadow-sm',
      children: [
        renderUserAvatar(
          c.author_name,
          c.author_avatar_url,
          'w-8 h-8 text-xs mt-0.5',
          c.meta?.cosmetics,
        ),
        el('div', {
          className: 'flex-1 min-w-0 flex flex-col gap-1',
          children: [
            el('div', {
              className: 'flex items-center justify-between gap-2 flex-wrap',
              children: [
                el('div', {
                  className: 'flex items-center gap-1.5 min-w-0 flex-wrap',
                  children: [liveBadgePill, nameSpan, cosmeticsTitle, levelSpan, discordBadge],
                }),
                timeSpan,
              ],
            }),
            bodyP,
          ],
        }),
      ],
    });

    card.style.backgroundColor = cardBg;
    card.style.border = `2px solid ${cardBorder}`;
    return card;
  };

  const renderCommentsList = () => {
    clearChildren(commentsStreamEl);

    if (loading) {
      commentsStreamEl.appendChild(
        el('p', {
          className: 'text-xs font-bold text-beige-700 text-center py-12',
          text: '配信ステータスと直近コメントログを読み込んでいます...',
        }),
      );
      return;
    }

    if (loadError) {
      const retryBtn = el('button', {
        className:
          'self-center rounded-xl bg-nashi-700 text-white px-4 py-1.5 text-xs font-black mt-2',
        text: '再読み込み',
        attrs: { type: 'button' },
      });
      retryBtn.addEventListener('click', () => void loadDashboard(false));
      commentsStreamEl.appendChild(
        el('div', {
          className:
            'rounded-2xl bg-amber-100/80 border border-amber-300 p-4 text-center flex flex-col gap-1',
          children: [
            el('p', { className: 'text-xs font-bold text-amber-950', text: loadError }),
            retryBtn,
          ],
        }),
      );
      return;
    }

    const list = dashboard?.comments ?? [];
    if (list.length === 0) {
      commentsStreamEl.appendChild(
        el('div', {
          className: 'py-12 text-center flex flex-col items-center gap-1.5',
          children: [
            el('p', {
              className: 'text-sm font-black text-beige-900',
              text: 'まだコメントログがありません',
            }),
            el('p', {
              className: 'text-xs font-bold text-beige-700',
              text: '最初のコメントを送るか、Discord連携チャンネルで会話してみましょう！',
            }),
          ],
        }),
      );
      return;
    }

    for (const c of list) {
      commentsStreamEl.appendChild(renderSingleCommentCard(c));
    }
  };

  const renderHeaderAndStatus = () => {
    clearChildren(headerSlot);
    clearChildren(statusSlot);

    const theme = getTheme();
    const unread = hasUnreadChangelog();

    const logoImg = el('img', {
      className:
        'brand-logo-img w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#F4EAD8] ring-1 ring-beige-300 shrink-0',
      attrs: { src: ENV.logoUrl, alt: '梨Live ロゴ' },
    });

    const portalGridIcon = svgEl('svg', {
      className: 'w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0',
      attrs: {
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '2.2',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true',
      },
      children: [
        svgEl('rect', { attrs: { x: '3', y: '3', width: '7', height: '7', rx: '1.5' } }),
        svgEl('rect', { attrs: { x: '14', y: '3', width: '7', height: '7', rx: '1.5' } }),
        svgEl('rect', { attrs: { x: '3', y: '14', width: '7', height: '7', rx: '1.5' } }),
        svgEl('rect', { attrs: { x: '14', y: '14', width: '7', height: '7', rx: '1.5' } }),
      ],
    });

    const portalBackBtn = el('button', {
      className:
        'nashi-btn-transition nashi-touch-target shrink-0 whitespace-nowrap rounded-xl bg-nashi-100 hover:bg-nashi-200 border border-nashi-300 px-3 text-xs font-black text-nashi-800 shadow-sm inline-flex items-center justify-center gap-1.5',
      attrs: { type: 'button', title: '梨Portalへ戻る' },
      children: [portalGridIcon, el('span', { text: '梨Portal' })],
    });
    portalBackBtn.addEventListener('click', () => callbacks.onBackToPortal());

    // ヘッダー端の控えめな「配信する（配信画面へ）」／配信中ロック表示ボタン
    let studioActionBtn: HTMLElement | null = null;
    if (dashboard) {
      if (viewMode === 'studio' && isSelfActiveStreamer()) {
        const toViewerBtn = el('button', {
          className:
            'nashi-btn-transition nashi-touch-target shrink-0 whitespace-nowrap inline-flex items-center justify-center rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-3 text-xs font-black text-beige-900',
          text: '👁️ 視聴者画面へ',
          attrs: { type: 'button' },
        });
        toViewerBtn.addEventListener('click', () => switchViewMode('viewer', 'push'));
        studioActionBtn = toViewerBtn;
      } else if (isSelfActiveStreamer()) {
        const resumeStudioBtn = el('button', {
          className:
            'nashi-btn-transition nashi-touch-target shrink-0 whitespace-nowrap inline-flex items-center justify-center rounded-xl bg-nashi-700 hover:bg-nashi-600 text-white px-3 text-xs font-black shadow-sm',
          text: startingStream ? '準備中...' : '🎬 配信画面へ戻る',
          attrs: { type: 'button' },
        });
        resumeStudioBtn.disabled = startingStream;
        resumeStudioBtn.addEventListener('click', () => openStartStreamConfirmModal());
        studioActionBtn = resumeStudioBtn;
      } else if (isOtherStreaming()) {
        const lockedBadge = el('button', {
          className:
            'nashi-touch-target shrink-0 whitespace-nowrap inline-flex items-center justify-center rounded-xl bg-beige-200/80 border border-beige-300 px-3 text-xs font-bold text-beige-700 cursor-not-allowed opacity-85',
          text: `🔒 ${getActiveStreamerDisplayName()}さんが配信中`,
          attrs: {
            type: 'button',
            disabled: 'true',
            title: `現在 ${getActiveStreamerDisplayName()} さんが配信枠を使用中のため、他メンバーは配信画面へ入れません`,
          },
        });
        studioActionBtn = lockedBadge;
      } else {
        const startStudioBtn = el('button', {
          className:
            'nashi-btn-transition nashi-touch-target shrink-0 whitespace-nowrap inline-flex items-center justify-center rounded-xl bg-beige-150 hover:bg-nashi-100 border border-beige-300 hover:border-nashi-400 px-3 text-xs font-bold text-beige-900 hover:text-nashi-800',
          text: startingStream ? '開始中...' : '🎬 配信する',
          attrs: {
            type: 'button',
            title: '自分が配信するときに配信画面（配信者コンソール）へ移動します',
          },
        });
        startStudioBtn.disabled = startingStream;
        startStudioBtn.addEventListener('click', () => openStartStreamConfirmModal());
        studioActionBtn = startStudioBtn;
      }
    }

    const refreshBtn = el('button', {
      className:
        'nashi-btn-transition nashi-touch-target shrink-0 whitespace-nowrap inline-flex items-center justify-center rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-3 text-xs font-bold text-beige-900',
      text: '更新',
      attrs: { type: 'button' },
    });
    refreshBtn.addEventListener('click', () => void loadDashboard(true));

    const themeBtn = el('button', {
      className:
        'nashi-btn-transition nashi-touch-target shrink-0 whitespace-nowrap inline-flex items-center justify-center rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-3 text-xs font-bold text-beige-900',
      text: theme === 'dark' ? '☀️ ライト' : '🌙 ダーク',
      attrs: { type: 'button' },
    });
    themeBtn.addEventListener('click', () => {
      toggleTheme();
      renderAll();
    });

    const changelogBtn = el('button', {
      className:
        'nashi-btn-transition nashi-touch-target relative shrink-0 whitespace-nowrap rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-3 text-xs font-bold text-beige-900 inline-flex items-center justify-center gap-1.5',
      attrs: { type: 'button' },
      children: [
        el('span', { text: '更新履歴' }),
        unread
          ? el('span', {
              className: 'rounded-full bg-nashi-700 text-white px-1.5 py-0.5 text-[10px] font-black leading-none',
              text: 'NEW',
            })
          : null,
      ],
    });
    changelogBtn.addEventListener('click', () => void openChangelogModal(() => renderHeaderAndStatus()));

    const logoutBtn = el('button', {
      className:
        'nashi-btn-transition nashi-touch-target shrink-0 whitespace-nowrap inline-flex items-center justify-center rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 px-3 text-xs font-bold text-beige-900',
      text: 'ログアウト',
      attrs: { type: 'button' },
    });
    logoutBtn.addEventListener('click', callbacks.onLogout);

    const liveSyncBtn = el('button', {
      className:
        'nashi-btn-transition hidden sm:inline-flex items-center gap-1.5 min-h-[32px] rounded-full bg-beige-150 hover:bg-beige-200 border border-beige-300 px-2.5 py-1 text-[11px] font-bold text-beige-800 shrink-0',
      attrs: {
        type: 'button',
        'aria-label': realtimeConnected ? 'リアルタイム同期中（詳細を表示）' : '自動更新待機中（詳細を表示）',
      },
      children: [
        el('span', {
          className: `w-2 h-2 rounded-full ${realtimeConnected ? 'bg-nashi-500' : 'bg-beige-400'}`,
          attrs: { 'aria-hidden': 'true' },
        }),
        el('span', { text: realtimeConnected ? '同期中' : '自動更新' }),
      ],
    });
    const liveSyncPopover = el('div', {
      children: [
        el('p', {
          className: 'text-xs font-black text-nashi-800 mb-1',
          text: realtimeConnected ? '梨Live リアルタイム同期中' : '自動バックグラウンド同期',
        }),
        el('p', {
          className: 'text-xs text-beige-800 leading-relaxed',
          text: '配信ステータス・Discordコメント連携・梨LogBoard自動実況をリアルタイムに反映します。',
        }),
      ],
    });
    wirePopoverTrigger(liveSyncBtn, liveSyncPopover);

    headerSlot.appendChild(
      el('header', {
        className:
          'sticky top-0 z-20 bg-beige-50/95 backdrop-blur border-b-2 border-beige-300 px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2.5 flex-wrap',
        children: [
          el('div', {
            className: 'flex items-center gap-2.5 min-w-0',
            children: [
              logoImg,
              el('div', {
                className: 'leading-tight min-w-0',
                children: [
                  el('div', {
                    className: 'flex items-center gap-1.5',
                    children: [
                      el('h1', {
                        className: 'text-base sm:text-lg font-black tracking-tight text-beige-900 truncate',
                        text: '梨Live',
                      }),
                      el('span', {
                        className: 'text-[11px] font-bold text-beige-700 tabular-nums',
                        text: DISPLAY_VERSION,
                      }),
                      liveSyncBtn,
                      liveSyncPopover,
                    ],
                  }),
                  el('p', {
                    className: 'text-[11px] font-bold text-nashi-700 truncate',
                    text: 'by 梨Inc. — Discord配信連動・視聴者参加ステージ',
                  }),
                ],
              }),
            ],
          }),
          el('nav', {
            className: 'flex items-center gap-1.5 flex-wrap',
            attrs: { 'aria-label': '梨Liveナビゲーション' },
            children: [portalBackBtn, refreshBtn, themeBtn, changelogBtn, logoutBtn, studioActionBtn],
          }),
        ],
      }),
    );

    const st = dashboard?.status;
    const isLive = Boolean(st?.is_live);
    const streamerDisplay =
      st?.streamer_names && st.streamer_names.length > 0 ? st.streamer_names.join('・') : '';
    const channelTypeBadge =
      st?.active_channel_type === 'stage'
        ? '🎙️ ステージ配信'
        : st?.active_channel_type === 'voice'
          ? '🔊 Go Live 配信'
          : '🎬 梨Live 配信中';

    statusSlot.appendChild(
      el('section', {
        className: isLive
          ? 'rounded-3xl bg-gradient-to-r from-nashi-700 via-nashi-600 to-[#235D34] text-white p-3.5 sm:p-4 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3'
          : 'rounded-3xl bg-beige-50 border-2 border-beige-300 p-3.5 sm:p-4 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3',
        children: [
          el('div', {
            className: 'flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 min-w-0',
            children: [
              el('span', {
                className: isLive
                  ? 'self-start sm:self-auto shrink-0 whitespace-nowrap rounded-full bg-red-600 border-2 border-white px-3 py-1 text-xs font-black text-white flex items-center gap-1.5 shadow'
                  : 'self-start sm:self-auto shrink-0 whitespace-nowrap rounded-full bg-beige-200 px-3 py-1 text-xs font-black text-beige-800',
                children: [
                  isLive
                    ? el('span', { className: 'w-2 h-2 rounded-full bg-white animate-ping' })
                    : null,
                  el('span', { text: isLive ? 'ON AIR 配信中' : 'STANDBY 待機中' }),
                ],
              }),
              el('div', {
                className: 'min-w-0 flex flex-col gap-0.5',
                children: [
                  el('h2', {
                    className: isLive
                      ? 'text-sm sm:text-base font-black text-white leading-snug break-words'
                      : 'text-sm sm:text-base font-black text-beige-900 leading-snug break-words',
                    text: isLive
                      ? st?.stream_title ||
                        (streamerDisplay
                          ? `現在 ${streamerDisplay} さんが配信中です！`
                          : `${st?.active_channel_name || 'Discord'} で配信中！`)
                      : '現在配信は行われていません（視聴者画面：ログ閲覧＆コメント装飾カスタム可能）',
                  }),
                  el('p', {
                    className: isLive
                      ? 'text-[11px] sm:text-xs font-bold text-[#E8F8DC] leading-relaxed break-words'
                      : 'text-[11px] sm:text-xs font-bold text-beige-700 leading-relaxed break-words',
                    text: isLive
                      ? `${streamerDisplay ? `配信者: ${streamerDisplay}さん ｜ ` : ''}${channelTypeBadge}${st?.active_channel_name ? ` ｜ ${st.active_channel_name}` : ''} ｜ コメント送信で梨Live経験値を獲得できます！`
                      : '監視対象チャンネルで配信が始まると自動で ON AIR になります。自分が配信するときは右上の「配信する」から配信画面へ移動できます。',
                  }),
                ],
              }),
            ],
          }),
          dashboard?.settings.comment_channel_id
            ? el('span', {
                className: isLive
                  ? 'self-start sm:self-auto shrink-0 whitespace-nowrap rounded-full bg-white/15 px-3 py-1 text-[11px] font-black text-white'
                  : 'self-start sm:self-auto shrink-0 whitespace-nowrap rounded-full bg-nashi-100 border border-nashi-300 px-3 py-1 text-[11px] font-black text-nashi-800',
                text: '💬 Discordテキスト双方向同期 ON',
              })
            : null,
        ],
      }),
    );
  };

  let commentInputEl: HTMLInputElement | null = null;
  let sendBtnEl: HTMLButtonElement | null = null;
  let cooldownHintEl: HTMLElement | null = null;

  const syncComposerCooldownUi = () => {
    const isLive = Boolean(dashboard?.status.is_live);
    if (sendBtnEl && commentInputEl) {
      const len = countChars(commentInputEl.value.trim());
      sendBtnEl.disabled =
        submittingComment ||
        sendCooldownSec > 0 ||
        len === 0 ||
        len > LIVE_CONFIG.maxCommentChars;
      sendBtnEl.textContent = submittingComment
        ? '送信中...'
        : sendCooldownSec > 0
          ? `待機 (${sendCooldownSec}秒)`
          : 'コメント送信';
    }
    if (cooldownHintEl) {
      cooldownHintEl.textContent = isLive
        ? xpCooldownSec > 0
          ? `🎁 次回の配信コメントXP獲得まで あと ${xpCooldownSec} 秒（コメント自体はいつでも送信できます）`
          : `✨ いまコメントを送ると +${LIVE_CONFIG.xpPerLiveComment}pt 獲得できます！`
        : '💡 非配信時のコメントはログ＆Discord同期のみ（配信中になるとXPを獲得できます）';
    }
  };

  const renderComposer = () => {
    clearChildren(composerSlot);
    if (!dashboard) return;

    const me = dashboard.me;
    const progPct = getLiveLevelProgressPercent(me.live_level, me.live_xp);
    const nextXp = getLiveNextLevelThreshold(me.live_level);

    const xpBar = el('div', {
      className: 'h-2 rounded-full bg-gradient-to-r from-nashi-700 to-nashi-400 transition-all',
    });
    xpBar.style.width = `${progPct}%`;

    commentInputEl = el('input', {
      className:
        'w-full min-w-0 min-h-[44px] sm:flex-1 rounded-2xl border-2 border-beige-300 bg-white px-3.5 py-2 text-sm font-bold text-beige-900 focus:border-nashi-600',
      attrs: {
        type: 'text',
        'aria-label': '配信へ送るコメント',
        maxlength: String(LIVE_CONFIG.maxCommentChars * 4),
        placeholder: '配信へコメントを送ろう！（最大140文字）',
      },
    });

    sendBtnEl = el('button', {
      className:
        'nashi-btn-transition min-h-[44px] rounded-2xl bg-gradient-to-r from-nashi-700 to-nashi-600 hover:from-nashi-800 hover:to-nashi-700 text-white font-black px-5 py-2 text-xs sm:text-sm shadow-soft disabled:opacity-45 disabled:cursor-not-allowed shrink-0 whitespace-nowrap',
      text: 'コメント送信',
      attrs: { type: 'button', disabled: 'true' },
    });

    const handleSend = async () => {
      if (!commentInputEl || submittingComment || sendCooldownSec > 0) return;
      const text = commentInputEl.value.trim();
      const len = countChars(text);
      if (len === 0 || len > LIVE_CONFIG.maxCommentChars) return;

      submittingComment = true;
      syncComposerCooldownUi();

      try {
        const res = await postLiveComment(text);
        commentInputEl.value = '';
        sendCooldownSec = LIVE_CONFIG.commentCooldownSeconds;
        xpCooldownSec = res.rewards.xp_cooldown_remaining;

        if (dashboard) {
          dashboard.me.live_level = res.rewards.new_level;
          dashboard.me.live_xp = res.rewards.live_xp;
          dashboard.me.total_comments = res.rewards.total_comments;
          dashboard.me.daily_xp_earned = res.rewards.daily_xp_earned;
        }

        appendOrMergeComment(res.comment);
        scrollToBottom();

        if (res.rewards.leveled_up) {
          launchConfetti();
          showToast(
            `🎉 梨Live レベルアップ！ Lv.${res.rewards.new_level} になり新しいコメント装飾が解放されました！`,
            'success',
            4500,
          );
          void loadDashboard(true);
        } else if (res.rewards.gained_xp > 0) {
          showToast(`コメント送信！ +${res.rewards.gained_xp}pt 獲得`, 'success', 2200);
        }

        renderComposer();
        renderSidePanel();
      } catch (err) {
        if (err instanceof ApiError && err.code === 'COMMENT_RATE_LIMITED') {
          sendCooldownSec = Number(err.extra?.remaining_seconds ?? 3);
          showToast(`連投防止のためあと ${sendCooldownSec} 秒お待ちください。`, 'error');
        } else if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          callbacks.onAuthError(err);
          return;
        } else {
          showToast('コメントの送信に失敗しました。', 'error');
        }
      } finally {
        submittingComment = false;
        syncComposerCooldownUi();
      }
    };

    commentInputEl.addEventListener('input', syncComposerCooldownUi);
    commentInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        void handleSend();
      }
    });
    sendBtnEl.addEventListener('click', () => void handleSend());

    cooldownHintEl = el('p', {
      className: 'text-[11px] font-bold text-beige-700',
    });

    composerSlot.appendChild(
      el('section', {
        className:
          'rounded-3xl bg-beige-50 border-2 border-beige-300 p-3.5 shadow-sm flex flex-col gap-2',
        children: [
          el('div', {
            className: 'flex items-center justify-between gap-2 flex-wrap text-xs',
            children: [
              el('div', {
                className: 'flex items-center gap-2',
                children: [
                  el('span', {
                    className: 'rounded-lg bg-nashi-700 text-white px-2.5 py-0.5 font-black',
                    text: me.live_level >= 100 ? '梨Live Lv.100 MAX' : `梨Live Lv.${me.live_level}`,
                  }),
                  el('span', {
                    className: 'font-bold text-beige-800 tabular-nums',
                    text:
                      me.live_level >= 100
                        ? `累計 ${me.live_xp} pt`
                        : `${me.live_xp} / ${nextXp} pt`,
                  }),
                ],
              }),
              el('span', {
                className: 'text-[11px] font-bold text-beige-700 tabular-nums',
                text: `本日獲得XP: ${me.daily_xp_earned} / ${me.daily_xp_limit} pt`,
              }),
            ],
          }),
          el('div', {
            className: 'w-full h-2 rounded-full bg-beige-200 overflow-hidden',
            children: [xpBar],
          }),
          el('div', {
            className: 'flex flex-col sm:flex-row sm:items-center gap-2',
            children: [
              commentInputEl,
              el('div', {
                className: 'flex items-center justify-between sm:justify-end gap-2 shrink-0',
                children: [createEmojiPicker(commentInputEl, { compact: true }), sendBtnEl],
              }),
            ],
          }),
          cooldownHintEl,
        ],
      }),
    );

    syncComposerCooldownUi();
  };

  const renderSidePanel = () => {
    clearChildren(sidePanelSlot);
    if (!dashboard) return;

    const myLv = dashboard.me.live_level;

    const tabRow = el('div', {
      className: 'rounded-2xl bg-beige-200/90 border border-beige-300 p-1 grid grid-cols-2 gap-1',
      attrs: { role: 'tablist', 'aria-label': '梨Liveサイドパネル切替' },
    });
    for (const tb of [
      { id: 'style' as const, label: '🎨 スタイル装飾' },
      { id: 'guide' as const, label: '📡 連動ガイド' },
    ]) {
      const active = activeRightTab === tb.id;
      const b = el('button', {
        className: active
          ? 'nashi-btn-transition min-h-[44px] rounded-xl bg-nashi-700 text-white py-1.5 text-xs font-black shadow-sm'
          : 'nashi-btn-transition min-h-[44px] rounded-xl bg-transparent hover:bg-beige-50/80 text-beige-900 py-1.5 text-xs font-bold',
        text: tb.label,
        attrs: { type: 'button', role: 'tab', 'aria-selected': active ? 'true' : 'false' },
      });
      b.addEventListener('click', () => {
        if (activeRightTab === tb.id) return;
        runViewTransition(() => {
          activeRightTab = tb.id;
          renderSidePanel();
        }, sidePanelSlot);
      });
      tabRow.appendChild(b);
    }
    sidePanelSlot.appendChild(tabRow);

    if (activeRightTab === 'guide') {
      sidePanelSlot.appendChild(
        el('section', {
          className:
            'rounded-3xl bg-beige-50 border-2 border-beige-300 p-4 flex flex-col gap-2.5 text-xs text-beige-800 leading-relaxed shadow-sm',
          children: [
            el('h3', {
              className: 'text-sm font-black text-beige-900',
              text: '📡 梨Live の楽しみ方',
            }),
            el('p', {
              text: '1. Discordの監視対象チャンネルで Go Live またはステージ配信が始まると自動で「ON AIR」になります。',
            }),
            el('p', {
              text: '2. ここのコメント欄とDiscordの指定テキストチャンネルは双方向でリアルタイム同期されます。',
            }),
            el('p', {
              text: '3. 配信中に誰かが梨LogBoard（通常・セットログ・Twitterモード）で投稿すると、自動で実況メッセージが流れます！',
            }),
            el('p', {
              text: '4. レベルアップやハイスコア更新などの新記録達成時にはお祝い通知が自動表示されます🎉',
            }),
          ],
        }),
      );
      return;
    }

    // コメント表示スタイルカスタマイザー（非配信時でも変更・プレビュー可能）
    const previewComment: LiveCommentItem = {
      id: 0,
      comment_type: 'chat',
      source: 'web',
      author_name: dashboard.me.display_name,
      author_avatar_url: dashboard.me.avatar_url,
      author_live_level: myLv,
      body_text: '配信おつかれさま！🍐✨',
      style_snapshot: draftStyle,
      meta: { cosmetics: dashboard.me.equipped_cosmetics },
      created_at: new Date().toISOString(),
    };

    const makeSelectField = <T extends { id: string; label: string; requiredLevel: number }>(
      title: string,
      options: readonly T[],
      currentId: string,
      onChange: (nextId: string) => void,
    ) => {
      const sel = el('select', {
        className:
          'w-full rounded-xl border-2 border-beige-300 bg-white px-2.5 py-1.5 text-xs font-bold text-beige-900',
      });
      for (const opt of options) {
        const locked = myLv < opt.requiredLevel;
        const optEl = el('option', {
          text: locked
            ? `🔒 ${opt.label} (Live Lv.${opt.requiredLevel})`
            : `${opt.label} (Lv.${opt.requiredLevel})`,
          attrs: { value: opt.id },
        });
        if (locked) optEl.disabled = true;
        sel.appendChild(optEl);
      }
      sel.value = currentId;
      sel.addEventListener('change', () => {
        onChange(sel.value);
        renderSidePanel();
      });
      return el('label', {
        className: 'flex flex-col gap-1',
        children: [
          el('span', { className: 'text-xs font-black text-beige-800', text: title }),
          sel,
        ],
      });
    };

    const saveStyleBtn = el('button', {
      className:
        'w-full rounded-xl bg-nashi-700 hover:bg-nashi-600 text-white py-2 text-xs font-black shadow-sm disabled:opacity-45 transition',
      text: savingStyle ? '保存中...' : 'このコメント装飾を保存する',
      attrs: { type: 'button' },
    });
    saveStyleBtn.disabled = savingStyle;
    saveStyleBtn.addEventListener('click', async () => {
      savingStyle = true;
      renderSidePanel();
      try {
        const res = await updateLiveCommentStyle(draftStyle);
        if (dashboard) {
          dashboard.me.comment_style = res.comment_style;
        }
        showToast('配信コメントの表示スタイルを保存しました！', 'success');
      } catch {
        showToast('スタイルの保存に失敗しました。', 'error');
      } finally {
        savingStyle = false;
        renderSidePanel();
      }
    });

    sidePanelSlot.appendChild(
      el('section', {
        className:
          'rounded-3xl bg-beige-50 border-2 border-beige-300 p-4 flex flex-col gap-3 shadow-sm',
        children: [
          el('div', {
            children: [
              el('h3', {
                className: 'text-sm font-black text-beige-900',
                text: '🎨 コメント表示カスタム',
              }),
              el('p', {
                className: 'text-[11px] font-bold text-beige-700',
                text: '梨Liveレベルに応じて名前の色・枠フレーム・バッジを自由に変更できます（OBSにも反映）',
              }),
            ],
          }),
          el('div', {
            className: 'flex flex-col gap-1',
            children: [
              el('span', { className: 'text-[11px] font-black text-beige-700', text: 'プレビュー' }),
              renderSingleCommentCard(previewComment),
            ],
          }),
          makeSelectField('名前の色', LIVE_CONFIG.nameColors, draftStyle.nameColorId, (v) => {
            draftStyle.nameColorId = v;
          }),
          makeSelectField('コメント枠フレーム', LIVE_CONFIG.frames, draftStyle.frameId, (v) => {
            draftStyle.frameId = v;
          }),
          makeSelectField('アイコンバッジ', LIVE_CONFIG.badges, draftStyle.badgeId, (v) => {
            draftStyle.badgeId = v;
          }),
          saveStyleBtn,
        ],
      }),
    );
  };

  const renderAll = () => {
    if (unmounted) return;
    renderHeaderAndStatus();
    renderStudioSection();
    renderCommentsList();
    renderComposer();
    renderSidePanel();
  };

  const onPopState = () => {
    if (unmounted || !dashboard) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('app') !== 'live') return;
    const desired: LiveViewMode = params.get('view') === 'studio' ? 'studio' : 'viewer';
    if (desired !== viewMode) {
      if (desired === 'studio' && !isSelfActiveStreamer()) {
        updateLiveViewInUrl('viewer', 'replace');
        viewMode = 'viewer';
      } else {
        viewMode = desired;
      }
      renderHeaderAndStatus();
      renderStudioSection();
    }
  };
  window.addEventListener('popstate', onPopState);

  // Realtime 購読（コメント追加・配信ステータス変化）
  const liveSub = subscribeLiveRealtime({
    onNewComment: (comment) => appendOrMergeComment(comment),
    onStatusChanged: () => void loadDashboard(true),
    onConnectionChange: (connected) => {
      if (realtimeConnected !== connected) {
        realtimeConnected = connected;
        renderHeaderAndStatus();
      }
    },
  });

  // 1秒ごとのクールダウンカウントダウン
  const tickTimer = window.setInterval(() => {
    let changed = false;
    if (xpCooldownSec > 0) {
      xpCooldownSec--;
      changed = true;
    }
    if (sendCooldownSec > 0) {
      sendCooldownSec--;
      changed = true;
    }
    if (changed) syncComposerCooldownUi();
  }, 1000);

  // Discord REST 補完同期用の省エネバックグラウンド同期
  // ・常駐Bot稼働中かつRealtime接続中は不要なEdge Function呼び出しを完全スキップ（無料枠節約）
  // ・Bot未稼働時のみ、配信中またはDiscordチャンネル連携ONのときに30秒間隔・画面表示中限定で補完同期
  const syncTimer = window.setInterval(() => {
    if (document.visibilityState !== 'visible' || unmounted || !dashboard) return;
    if (realtimeConnected && dashboard.status.bot_online) return;
    const needsDiscordRestFallback =
      Boolean(dashboard.settings.comment_channel_id) ||
      dashboard.settings.watched_stage_channel_ids.length > 0;
    if (!needsDiscordRestFallback && realtimeConnected) return;
    void loadDashboard(true);
  }, 30_000);

  const onChangelogRead = () => {
    if (!unmounted) renderHeaderAndStatus();
  };
  window.addEventListener('nashi-changelog-read', onChangelogRead);

  void loadDashboard(false);

  return {
    unmount: () => {
      unmounted = true;
      window.removeEventListener('nashi-changelog-read', onChangelogRead);
      window.removeEventListener('popstate', onPopState);
      liveSub.stop();
      window.clearInterval(tickTimer);
      window.clearInterval(syncTimer);
      clearChildren(container);
    },
  };
}
