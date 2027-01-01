// src/features/arcade/ArcadeScreen.ts
// 梨Arcade ロビー画面（3台筐体ロビー・Lv1〜100報酬着せ替え導線・複数モード別ランキング・遅延ゲーム起動）

import { ApiError } from '../../api/edgeApi';
import {
  fetchActiveArcadeSessions,
  subscribeArcadeLobbySessions,
  type ActiveArcadeLiveSession,
} from '../../api/arcadeSpectateApi';
import { fetchArcadeDashboard } from '../../api/portalArcadeApi';
import { ARCADE_ACHIEVEMENTS } from '../../config/arcadeAchievements';
import {
  ARCADE_CONFIG,
  getArcadeLevelProgressPercent,
  getArcadeNextLevelThreshold,
} from '../../config/arcadeConfig';
import { ENV } from '../../config/env';
import {
  getCachedCosmetics,
  getNextRewardForTrack,
  setCachedCosmetics,
  type EquippedCosmetics,
} from '../../config/rewards';
import { DISPLAY_VERSION } from '../../config/version';
import { getState, hasUnreadChangelog } from '../../state/store';
import type { ArcadeDashboardPayload, ArcadeRankingEntry } from '../../types/models';
import {
  renderStyledDisplayName,
  renderUserAvatar,
  renderUserTitleBadge,
} from '../../utils/avatar';
import { clearChildren, el, svgEl } from '../../utils/dom';
import { createNativeDialog, nextUiId, runViewTransition } from '../../utils/modernUi';
import { formatJstDateTime, formatPlayDurationMs } from '../../utils/time';
import { openChangelogModal } from '../changelog/ChangelogModal';
import { showToast } from '../layout/ToastAndConfetti';
import { openRewardsModal } from '../rewards/RewardsModal';
import {
  ALL_LEADERBOARD_MODES,
  ARCADE_GAMES,
  ARCADE_LOBBY_CONFIG,
  type ArcadeGameDefinition,
  type ArcadeGameInstance,
} from './games';
import type { CabinetPreviewController } from './previews/SlopeCabinetPreview';
import { openArcadeAchievementsModal } from './ArcadeAchievementsModal';
import { openArcadeSpectatorModal } from './spectate/SpectatorModal';

const ECO_STORAGE_KEY = 'nashi_arcade_eco_v1';

function getInitialEcoPreference(): boolean {
  try {
    const saved = localStorage.getItem(ECO_STORAGE_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch {
    // ignore
  }
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

export interface ArcadeScreenCallbacks {
  onBackToPortal: () => void;
  onAuthError: (err: ApiError) => void;
}

export function mountArcadeScreen(
  container: HTMLElement,
  callbacks: ArcadeScreenCallbacks,
  initialDashboard?: ArcadeDashboardPayload | null,
): { unmount: () => void } {
  let unmounted = false;
  let dashboard: ArcadeDashboardPayload | null = initialDashboard ?? null;
  let loading = !initialDashboard;
  let loadError: string | null = null;
  let launchingGameId: string | null = null;
  let ecoMode = getInitialEcoPreference();

  let equipped: EquippedCosmetics =
    initialDashboard?.me.equipped_cosmetics ??
    getState().me?.equipped_cosmetics ??
    getCachedCosmetics();

  if (initialDashboard?.me.equipped_cosmetics) {
    setCachedCosmetics(initialDashboard.me.equipped_cosmetics);
  }

  let activeGame: ArcadeGameInstance | null = null;
  let activeLiveSessions: ActiveArcadeLiveSession[] = [];
  const livePlayersSlotEl = el('section', {
    className: 'rounded-2xl bg-[#0A1811]/90 border border-[#2F633E] p-3.5 flex flex-col gap-2.5',
  });

  const activePreviews = new Map<
    HTMLCanvasElement,
    { ctrl: CabinetPreviewController; inViewport: boolean }
  >();
  let intersectionObserver: IntersectionObserver | null = null;

  const root = el('div', { className: 'arcade-root' });
  const gameMountLayer = el('div');
  clearChildren(container);
  container.appendChild(root);
  container.appendChild(gameMountLayer);

  const syncAllPreviewsPowerState = () => {
    const docHidden = document.visibilityState !== 'visible';
    const gameRunning = activeGame !== null;
    for (const item of activePreviews.values()) {
      item.ctrl.setStaticOnly(ecoMode);
      const shouldPause = docHidden || gameRunning || !item.inViewport;
      item.ctrl.setPaused(shouldPause);
    }
  };

  const cleanupPreviews = () => {
    if (intersectionObserver) {
      intersectionObserver.disconnect();
      intersectionObserver = null;
    }
    for (const item of activePreviews.values()) {
      item.ctrl.unmount();
    }
    activePreviews.clear();
  };

  const destroyActiveGame = () => {
    if (activeGame) {
      activeGame.unmount();
      activeGame = null;
    }
    clearChildren(gameMountLayer);
  };

  const onVisibilityChange = () => {
    syncAllPreviewsPowerState();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  const reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const onReducedMotionChange = (ev: MediaQueryListEvent) => {
    if (ev.matches && !ecoMode) {
      ecoMode = true;
      renderLobby();
    }
  };
  reducedMotionQuery?.addEventListener?.('change', onReducedMotionChange);

  const renderLivePlayersSlot = () => {
    clearChildren(livePlayersSlotEl);
    const myId = dashboard?.me.user_id ?? getState().me?.user_id ?? '';
    const watchable = activeLiveSessions;

    const refreshLiveBtn = el('button', {
      className: 'arcade-nav-btn text-[11px] px-2.5 py-1',
      text: '↻ 更新',
      attrs: { type: 'button' },
    });
    refreshLiveBtn.addEventListener('click', () => void refreshLiveSessions());

    livePlayersSlotEl.appendChild(
      el('div', {
        className: 'flex items-center justify-between gap-2 flex-wrap',
        children: [
          el('div', {
            className: 'flex items-center gap-2 min-w-0',
            children: [
              el('span', {
                className:
                  watchable.length > 0
                    ? 'w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse inline-block shrink-0'
                    : 'w-2.5 h-2.5 rounded-full bg-[#44684E] inline-block shrink-0',
              }),
              el('h2', {
                className: 'text-xs sm:text-sm font-black text-[#E8FFAE] leading-snug break-words',
                text: `👀 現在プレイ中のメンバー（リアルタイム観戦：${watchable.length}人）`,
              }),
            ],
          }),
          refreshLiveBtn,
        ],
      }),
    );

    if (watchable.length === 0) {
      livePlayersSlotEl.appendChild(
        el('p', {
          className: 'text-xs font-bold text-[#89B596] py-1',
          text: '現在プレイ中のメンバーはいません。誰かがゲームを始めるとここからリアルタイム観戦＆応援スタンプ送信ができます！',
        }),
      );
      return;
    }

    const listGrid = el('div', {
      className: 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2',
    });

    for (const sess of watchable) {
      const isMe = sess.user_id === myId;
      const watchBtn = el('button', {
        className:
          'rounded-xl bg-[#2E723C] hover:bg-[#3A8C4A] border border-[#85C850] text-white px-3 py-1.5 text-xs font-black shrink-0 transition disabled:opacity-45',
        text: isMe ? '自分' : '👀 観戦する',
        attrs: { type: 'button' },
      });
      if (isMe) {
        watchBtn.disabled = true;
      } else {
        watchBtn.addEventListener('click', () => {
          openArcadeSpectatorModal({
            target: sess,
            myUserId: myId,
          });
        });
      }

      listGrid.appendChild(
        el('div', {
          className:
            'rounded-xl bg-[#0D2116] border border-[#356D46] px-3 py-2.5 flex items-center justify-between gap-2',
          children: [
            el('div', {
              className: 'flex items-center gap-2.5 min-w-0',
              children: [
                renderUserAvatar(
                  sess.display_name,
                  sess.avatar_url,
                  'w-8 h-8 text-xs',
                  sess.equipped_cosmetics,
                ),
                el('div', {
                  className: 'min-w-0 flex flex-col gap-0.5',
                  children: [
                    renderStyledDisplayName(
                      sess.display_name,
                      sess.equipped_cosmetics,
                      'text-xs font-black text-white truncate',
                    ),
                    el('span', {
                      className: 'text-[11px] font-bold text-[#C7F99B] truncate tabular-nums',
                      text: `${sess.game_title}${sess.score_label ? ` ｜ ${sess.score_label}` : ''}`,
                    }),
                  ],
                }),
              ],
            }),
            watchBtn,
          ],
        }),
      );
    }

    livePlayersSlotEl.appendChild(listGrid);
  };

  const refreshLiveSessions = async () => {
    if (unmounted || activeGame) return;
    try {
      const list = await fetchActiveArcadeSessions();
      if (unmounted) return;
      activeLiveSessions = list;
      renderLivePlayersSlot();
    } catch {
      // 0019マイグレーション未適用時も安全に空リスト表示を維持
      renderLivePlayersSlot();
    }
  };

  let lobbySessionsSub: { stop: () => void } = { stop: () => {} };
  try {
    lobbySessionsSub = subscribeArcadeLobbySessions(() => {
      void refreshLiveSessions();
    });
  } catch {
    // Realtime未接続環境でもロビー表示を安全に維持
  }

  const loadLobbyOnce = async () => {
    loading = true;
    loadError = null;
    renderLobby();

    try {
      const data = await fetchArcadeDashboard('slope_nashi');
      if (unmounted) return;
      dashboard = data;
      if (data.me.equipped_cosmetics) {
        equipped = data.me.equipped_cosmetics;
        setCachedCosmetics(equipped);
      }
      loading = false;
      renderLobby();
    } catch (err) {
      if (unmounted) return;
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        callbacks.onAuthError(err);
        return;
      }
      loading = false;
      loadError =
        'ロビーデータの取得に失敗しました（DBマイグレーション未適用時は一部機能が制限されます）。';
      renderLobby();
    }
  };

  const launchGame = async (gameDef: ArcadeGameDefinition) => {
    if (launchingGameId || activeGame || unmounted) return;
    launchingGameId = gameDef.gameId;
    renderLobby();

    cleanupPreviews();

    try {
      const mod = await gameDef.loadModule();
      if (unmounted) return;

      launchingGameId = null;
      const myBest = dashboard?.my_bests?.[gameDef.gameId]?.best_score ?? 0;
      const myLevel = dashboard?.me.arcade_level ?? 1;
      const myXp = dashboard?.me.arcade_xp ?? 0;
      const dailyEarned = dashboard?.me.daily_xp_earned ?? 0;
      const dailyLimit = dashboard?.me.daily_xp_limit ?? ARCADE_CONFIG.dailyXpLimit;
      const lbLevel = dashboard?.me.logboard_level ?? getState().me?.level ?? 1;
      const myUserId = dashboard?.me.user_id ?? getState().me?.user_id ?? '';

      clearChildren(gameMountLayer);
      activeGame = mod.mountGame({
        container: gameMountLayer,
        myUserId,
        logboardLevel: lbLevel,
        equippedCosmetics: equipped,
        allBests: dashboard?.my_bests ?? {},
        initialBestScore: myBest,
        initialArcadeLevel: myLevel,
        initialArcadeXp: myXp,
        dailyXpEarned: dailyEarned,
        dailyXpLimit: dailyLimit,
        onDashboardUpdated: (nextDash) => {
          dashboard = nextDash;
          if (nextDash.me.equipped_cosmetics) {
            equipped = nextDash.me.equipped_cosmetics;
            setCachedCosmetics(equipped);
          }
        },
        onCosmeticsUpdated: (nextCos) => {
          equipped = nextCos;
          if (dashboard) dashboard.me.equipped_cosmetics = nextCos;
        },
        onBestOrXpUpdated: (patch) => {
          if (!dashboard) return;
          if (patch.arcadeLevel !== undefined) dashboard.me.arcade_level = patch.arcadeLevel;
          if (patch.arcadeXp !== undefined) dashboard.me.arcade_xp = patch.arcadeXp;
          if (patch.dailyXpEarned !== undefined) dashboard.me.daily_xp_earned = patch.dailyXpEarned;
          if (patch.bestScore !== undefined) {
            const targetGid = patch.gameId ?? gameDef.gameId;
            const prev = dashboard.my_bests[targetGid];
            dashboard.my_bests[targetGid] = {
              best_score: patch.bestScore,
              best_duration_ms: patch.bestDurationMs ?? prev?.best_duration_ms,
              play_count: (prev?.play_count ?? 0) + 1,
              achieved_at: new Date().toISOString(),
            };
          }
        },
        onExitToLobby: () => {
          destroyActiveGame();
          renderLobby();
          void refreshLiveSessions();
        },
        onAuthError: (err) => {
          destroyActiveGame();
          callbacks.onAuthError(err);
        },
      });
    } catch (err) {
      launchingGameId = null;
      console.error('Failed to load arcade game module:', err);
      showToast('ゲームの読み込みに失敗しました。ページを再読み込みしてお試しください。', 'error');
      renderLobby();
    }
  };

  const openRankingModal = (initialTab: string) => {
    const titleId = nextUiId('arcade-rank-title');
    const dlg = createNativeDialog({
      className: 'max-w-xl',
      closedby: 'any',
      labelledBy: titleId,
    });
    const close = () => dlg.close('dismiss');

    let currentTab = initialTab; // mode.gameId or '__level__'
    let modalLoading = false;
    const cachedGameRankings = new Map<string, ArcadeRankingEntry[]>();
    if (dashboard) {
      cachedGameRankings.set(dashboard.game_id, dashboard.game_ranking);
    }

    const tabsHost = el('div', {
      className: 'flex items-center gap-1.5 flex-wrap',
      attrs: { role: 'tablist', 'aria-label': '梨Arcadeランキング切替' },
    });
    const listHost = el('div', {
      className: 'flex-1 min-h-0 overflow-y-auto flex flex-col gap-2 pr-1',
    });

    const closeBtn = el('button', {
      className: 'arcade-nav-btn nashi-touch-target shrink-0',
      text: '✕ 閉じる',
      attrs: { type: 'button', 'aria-label': 'ランキングを閉じる' },
    });
    closeBtn.addEventListener('click', close);

    const renderModalBody = () => {
      clearChildren(tabsHost);
      clearChildren(listHost);

      const tabDefs: Array<{ id: string; label: string }> = [
        ...ALL_LEADERBOARD_MODES.map((m) => ({ id: m.gameId, label: m.label })),
        { id: '__level__', label: '🌟 Arcade 総合レベル' },
      ];

      for (const td of tabDefs) {
        const active = currentTab === td.id;
        const btn = el('button', {
          className: active
            ? 'nashi-btn-transition min-h-[38px] rounded-xl bg-[#2E723C] border border-[#85C850] text-white px-3 py-1.5 text-xs font-black'
            : 'nashi-btn-transition min-h-[38px] rounded-xl bg-[#0D1A12] border border-[#294D35] text-[#B9DEC2] hover:border-[#85C850] px-3 py-1.5 text-xs font-bold',
          text: td.label,
          attrs: { type: 'button', role: 'tab', 'aria-selected': active ? 'true' : 'false' },
        });
        btn.addEventListener('click', () => {
          if (currentTab === td.id) return;
          currentTab = td.id;
          if (currentTab !== '__level__' && !cachedGameRankings.has(currentTab)) {
            void loadSpecificGameRanking(currentTab);
          } else {
            runViewTransition(() => renderModalBody(), listHost);
          }
        });
        tabsHost.appendChild(btn);
      }

      if (modalLoading) {
        listHost.appendChild(
          el('p', {
            className: 'py-10 text-center text-xs font-bold text-[#9CC5A6]',
            text: 'ランキングを読み込んでいます...',
          }),
        );
        return;
      }

      const isLevelTab = currentTab === '__level__';
      const modeSpec = ALL_LEADERBOARD_MODES.find((m) => m.gameId === currentTab);
      const entries = isLevelTab
        ? (dashboard?.level_ranking ?? [])
        : (cachedGameRankings.get(currentTab) ?? []);

      // 選択中モードの「あなたの個人記録」バナー（未記録・圏外でも各モード別に保存されていることを明示）
      if (!isLevelTab && modeSpec) {
        const myRec = dashboard?.my_bests?.[currentTab];
        const hasRec = Boolean(myRec && myRec.best_score > 0);
        const recValText = hasRec && myRec ? modeSpec.formatScore(myRec.best_score) : '未記録';
        const myDurText =
          hasRec && myRec && modeSpec.scoreOrder === 'desc'
            ? formatPlayDurationMs(myRec.best_duration_ms)
            : '';
        const recMetaParts: string[] = [];
        if (hasRec && myRec) {
          if (myDurText) recMetaParts.push(`⏱ 試合時間 ${myDurText}`);
          recMetaParts.push(`プレイ ${myRec.play_count}回`);
          if (myRec.achieved_at) recMetaParts.push(`更新 ${formatJstDateTime(myRec.achieved_at)}`);
        }
        const recMetaText =
          recMetaParts.length > 0
            ? recMetaParts.join(' ／ ')
            : 'このモードをプレイすると個人記録が独立して保存されます';

        listHost.appendChild(
          el('div', {
            className:
              'rounded-xl bg-[#10281A] border border-[#85C850]/70 px-3 py-2.5 flex items-center justify-between gap-2 flex-wrap shrink-0',
            children: [
              el('div', {
                className: 'flex flex-col gap-0.5 min-w-0',
                children: [
                  el('span', {
                    className: 'text-[11px] font-black text-[#C7F99B]',
                    text: `📌 あなたの個人記録（${modeSpec.label}）`,
                  }),
                  el('span', {
                    className: 'text-[10px] font-bold text-[#9BC6A5] tabular-nums',
                    text: recMetaText,
                  }),
                ],
              }),
              el('span', {
                className: hasRec
                  ? 'text-base font-black text-[#F4C95D] tabular-nums shrink-0'
                  : 'text-xs font-black text-[#89B596] shrink-0',
                text: recValText,
              }),
            ],
          }),
        );

        if (currentTab === 'slope_nashi' || currentTab === 'slope_nashi_assist') {
          listHost.appendChild(
            el('p', {
              className: 'text-[10px] font-bold text-[#9BC6A5] px-1 shrink-0',
              text: '⏱ 同じ距離の場合は、試合時間が短いプレイヤーが上位に表示されます',
            }),
          );
        }
      }

      if (entries.length === 0) {
        listHost.appendChild(
          el('p', {
            className: 'py-8 text-center text-xs font-bold text-[#9CC5A6]',
            text: 'まだランキング記録がありません。一番乗りでスコアを刻みましょう！',
          }),
        );
        return;
      }

      const myId = dashboard?.me.user_id ?? getState().me?.user_id ?? '';

      entries.forEach((entry, idx) => {
        const rank = idx + 1;
        const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `${rank}`;
        const isMe = entry.user_id === myId;
        const valueLabel = isLevelTab
          ? `${entry.value} pt`
          : modeSpec
            ? modeSpec.formatScore(entry.value)
            : `${entry.value}`;

        const titleBadge = renderUserTitleBadge(entry.equipped_cosmetics, true);
        const achievedLabel = entry.achieved_at ? formatJstDateTime(entry.achieved_at) : '';
        const durationLabel =
          !isLevelTab && modeSpec?.scoreOrder === 'desc'
            ? formatPlayDurationMs(entry.best_duration_ms)
            : '';

        listHost.appendChild(
          el('div', {
            className: isMe
              ? 'rounded-xl bg-[#163322] border border-[#85C850] px-3 py-2.5 flex items-center justify-between gap-2'
              : 'rounded-xl bg-[#0C1711] border border-[#1F3B29] px-3 py-2.5 flex items-center justify-between gap-2',
            children: [
              el('div', {
                className: 'flex items-center gap-2.5 min-w-0',
                children: [
                  el('span', {
                    className: 'w-6 text-center text-xs font-black text-[#F4C95D] shrink-0',
                    text: medal,
                  }),
                  renderUserAvatar(
                    entry.display_name,
                    entry.avatar_url,
                    'w-8 h-8 text-xs',
                    entry.equipped_cosmetics,
                  ),
                  el('div', {
                    className: 'min-w-0 flex flex-col gap-0.5',
                    children: [
                      el('div', {
                        className: 'flex items-center gap-1.5 flex-wrap',
                        children: [
                          renderStyledDisplayName(
                            entry.display_name,
                            entry.equipped_cosmetics,
                            'text-xs sm:text-sm font-black text-[#F0FFF2] truncate',
                          ),
                          titleBadge,
                        ],
                      }),
                      el('p', {
                        className: 'text-[10px] font-bold text-[#8EC29B]',
                        text: `Arcade Lv.${entry.arcade_level}`,
                      }),
                    ],
                  }),
                ],
              }),
              el('div', {
                className: 'shrink-0 flex flex-col items-end gap-0.5 text-right',
                children: [
                  el('span', {
                    className: 'text-sm font-black text-[#C7F99B] tabular-nums',
                    text: valueLabel,
                  }),
                  durationLabel
                    ? el('span', {
                        className: 'text-[10px] font-extrabold text-[#BAE6FD] tabular-nums',
                        text: `⏱ 試合時間 ${durationLabel}`,
                      })
                    : null,
                  achievedLabel
                    ? el('span', {
                        className: 'text-[10px] font-bold text-[#83B090] tabular-nums',
                        text: `更新 ${achievedLabel}`,
                      })
                    : null,
                ],
              }),
            ],
          }),
        );
      });
    };

    const loadSpecificGameRanking = async (targetGameId: string) => {
      modalLoading = true;
      renderModalBody();
      try {
        const res = await fetchArcadeDashboard(targetGameId);
        cachedGameRankings.set(targetGameId, res.game_ranking);
        if (dashboard) {
          dashboard.level_ranking = res.level_ranking;
          dashboard.my_bests = { ...dashboard.my_bests, ...res.my_bests };
        } else {
          dashboard = res;
        }
      } catch {
        showToast('ランキングの取得に失敗しました。', 'error');
      } finally {
        modalLoading = false;
        renderModalBody();
      }
    };

    const panel = el('div', {
      className:
        'dark-surface-ctx w-full max-h-[85dvh] rounded-3xl bg-[#09130D] border-2 border-[#3E7B4E] shadow-2xl p-4 sm:p-5 flex flex-col gap-3.5 text-[#EAF7EC] overflow-hidden',
      children: [
        el('div', {
          className: 'flex items-center justify-between gap-2 shrink-0',
          children: [
            el('h2', {
              className: 'text-base sm:text-lg font-black arcade-neon-sign',
              text: '🏆 梨Arcade ランキング',
              attrs: { id: titleId },
            }),
            closeBtn,
          ],
        }),
        tabsHost,
        listHost,
      ],
    });

    dlg.dialog.appendChild(panel);
    dlg.show();

    if (currentTab !== '__level__' && !cachedGameRankings.has(currentTab)) {
      void loadSpecificGameRanking(currentTab);
    } else {
      renderModalBody();
    }
  };

  const renderLobby = () => {
    if (unmounted || activeGame) return;

    cleanupPreviews();
    clearChildren(root);

    const st = getState();
    const unread = hasUnreadChangelog();

    const displayName =
      dashboard?.me.display_name ?? st.me?.display_name ?? 'メンバー';
    const avatarUrl = dashboard?.me.avatar_url ?? st.me?.avatar_url ?? null;
    const arcadeLevel = dashboard?.me.arcade_level ?? 1;
    const arcadeXp = dashboard?.me.arcade_xp ?? 0;
    const lbLevel = dashboard?.me.logboard_level ?? st.me?.level ?? 1;
    const lbXp = st.me?.total_xp ?? 0;
    const dailyEarned = dashboard?.me.daily_xp_earned ?? 0;
    const dailyLimit = dashboard?.me.daily_xp_limit ?? ARCADE_CONFIG.dailyXpLimit;

    const nextXp = getArcadeNextLevelThreshold(arcadeLevel);
    const progressPct = getArcadeLevelProgressPercent(arcadeLevel, arcadeXp);
    const nextArcReward = getNextRewardForTrack('arcade', arcadeLevel);

    const openArcadeCosmetics = () => {
      openRewardsModal({
        displayName,
        avatarUrl,
        logboardLevel: lbLevel,
        logboardXp: lbXp,
        arcadeLevel,
        arcadeXp,
        equippedCosmetics: equipped,
        initialTrack: 'arcade',
        onCosmeticsUpdated: (next) => {
          equipped = next;
          if (dashboard) dashboard.me.equipped_cosmetics = next;
          renderLobby();
        },
      });
    };

    // 1. ネオン看板風ヘッダー
    const logoImg = el('img', {
      className: 'brand-logo-img w-9 h-9 rounded-xl bg-[#F4EAD8] ring-1 ring-[#3E7B4E] shrink-0',
      attrs: { src: ENV.logoUrl, alt: '梨Arcade ロゴ' },
    });

    const portalGridIcon = svgEl('svg', {
      className: 'w-3.5 h-3.5 shrink-0',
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
      className: 'arcade-nav-btn border-[#85C850]/70 bg-[#1B4D2E]/85 text-[#F2FFE9]',
      attrs: { type: 'button', title: '梨Portal（中継ハブ）へ戻る' },
      children: [portalGridIcon, el('span', { text: '梨Portal' })],
    });
    portalBackBtn.addEventListener('click', () => callbacks.onBackToPortal());

    const myAchList = dashboard?.my_achievements ?? [];
    const achHolders = dashboard?.achievement_holders ?? {};
    const openAchievements = () => {
      openArcadeAchievementsModal({
        myAchievements: myAchList,
        achievementHolders: achHolders,
      });
    };

    const achievementsHeaderBtn = el('button', {
      className: 'arcade-nav-btn',
      text: `🏅 実績 (${myAchList.length}/${ARCADE_ACHIEVEMENTS.length})`,
      attrs: { type: 'button', title: '梨Arcade 実績コレクションを開く' },
    });
    achievementsHeaderBtn.addEventListener('click', openAchievements);

    const rewardsBtn = el('button', {
      className: 'arcade-nav-btn',
      text: '🎁 報酬・スキン着せ替え',
      attrs: { type: 'button' },
    });
    rewardsBtn.addEventListener('click', openArcadeCosmetics);

    const ecoBtn = el('button', {
      className: 'arcade-nav-btn',
      text: ecoMode ? '🔋 デモ静止中' : '✨ デモ再生中',
      attrs: { type: 'button' },
    });
    ecoBtn.addEventListener('click', () => {
      ecoMode = !ecoMode;
      try {
        localStorage.setItem(ECO_STORAGE_KEY, ecoMode ? '1' : '0');
      } catch {
        // ignore
      }
      renderLobby();
    });

    const changelogBtn = el('button', {
      className: 'arcade-nav-btn',
      attrs: { type: 'button' },
      children: [
        el('span', { text: '更新履歴' }),
        unread
          ? el('span', {
              className:
                'rounded-full bg-[#85C850] text-[#07150C] px-1.5 py-0.2 text-[9px] font-black',
              text: 'NEW',
            })
          : null,
      ],
    });
    changelogBtn.addEventListener('click', () => {
      void openChangelogModal(() => renderLobby());
    });

    const header = el('header', {
      className:
        'arcade-header px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2 flex-wrap',
      children: [
        el('div', {
          className: 'flex items-center gap-2.5 min-w-0',
          children: [
            logoImg,
            el('div', {
              className: 'leading-tight min-w-0',
              children: [
                el('div', {
                  className: 'flex items-center gap-2',
                  children: [
                    el('h1', {
                      className: 'text-base sm:text-xl arcade-neon-sign truncate',
                      text: '梨Arcade',
                    }),
                    el('span', {
                      className: 'text-[11px] font-bold text-[#9BC6A5]',
                      text: DISPLAY_VERSION,
                    }),
                  ],
                }),
                el('p', {
                  className: 'text-[10px] font-extrabold arcade-neon-sub',
                  text: 'MIDNIGHT GAME CENTER — by 梨Inc.',
                }),
              ],
            }),
          ],
        }),
        el('nav', {
          className: 'flex items-center gap-1.5 flex-wrap',
          attrs: { 'aria-label': '梨Arcadeナビゲーション' },
          children: [portalBackBtn, achievementsHeaderBtn, rewardsBtn, ecoBtn, changelogBtn],
        }),
      ],
    });

    // 2. 現在の Arcade レベル・XP バー＋次レベル報酬プレビュー
    const xpFill = el('div', { className: 'arcade-xp-fill' });
    xpFill.style.width = `${progressPct}%`;

    const achievementsBtn = el('button', {
      className: 'arcade-nav-btn shrink-0',
      text: `🏅 実績 ${myAchList.length}/${ARCADE_ACHIEVEMENTS.length}`,
      attrs: { type: 'button' },
    });
    achievementsBtn.addEventListener('click', openAchievements);

    const levelRankBtn = el('button', {
      className: 'arcade-nav-btn shrink-0',
      text: '🏆 全ランキング一覧',
      attrs: { type: 'button' },
    });
    levelRankBtn.addEventListener('click', () => openRankingModal('__level__'));

    const myTitleBadge = renderUserTitleBadge(equipped);

    const statusBanner = el('section', {
      className: 'arcade-status-banner flex flex-col gap-2.5',
      children: [
        el('div', {
          className: 'flex items-center justify-between gap-3 flex-wrap',
          children: [
            el('div', {
              className: 'flex items-center gap-3 min-w-0',
              children: [
                renderUserAvatar(displayName, avatarUrl, 'w-10 h-10 text-sm', equipped),
                el('div', {
                  className: 'min-w-0',
                  children: [
                    el('div', {
                      className: 'flex items-center gap-2 flex-wrap',
                      children: [
                        renderStyledDisplayName(
                          displayName,
                          equipped,
                          'text-sm sm:text-base font-black text-white truncate',
                        ),
                        myTitleBadge,
                        el('span', {
                          className:
                            'rounded-lg bg-[#2E723C] border border-[#85C850] text-white px-2.5 py-0.5 text-xs font-black',
                          text:
                            arcadeLevel >= 100
                              ? 'Arcade Lv.100 MAX'
                              : `Arcade Lv.${arcadeLevel} / 100`,
                        }),
                      ],
                    }),
                    el('p', {
                      className: 'text-[11px] font-bold text-[#A5CEAF] mt-0.5',
                      text: loading
                        ? 'プレイヤーデータを同期中...'
                        : nextArcReward
                          ? `🎁 次 Lv.${nextArcReward.level} 解放: ${nextArcReward.label}（あと ${Math.max(0, nextXp - arcadeXp)}pt）`
                          : '👑 Lv.100 全Arcade報酬コンプリート！',
                    }),
                  ],
                }),
              ],
            }),
            el('div', {
              className: 'flex items-center gap-1.5 flex-wrap',
              children: [achievementsBtn, levelRankBtn],
            }),
          ],
        }),
        el('div', {
          className: 'arcade-xp-track',
          children: [xpFill],
        }),
        el('div', {
          className: 'flex items-center justify-between text-[11px] font-bold text-[#B3DAC0]',
          children: [
            el('span', {
              text:
                arcadeLevel >= 100
                  ? `累計 ${arcadeXp} pt (MAX)`
                  : `累計 ${arcadeXp} / 次Lv ${nextXp} pt`,
            }),
            el('span', { text: `本日獲得XP: ${dailyEarned} / ${dailyLimit} pt` }),
          ],
        }),
      ],
    });

    // 3. アーケード筐体（キャビネット）3台選択グリッド
    const cabinetGrid = el('div', { className: 'arcade-cabinet-grid' });

    if ('IntersectionObserver' in window) {
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const target = entry.target as HTMLCanvasElement;
            const rec = activePreviews.get(target);
            if (rec) {
              rec.inViewport = entry.isIntersecting;
            }
          }
          syncAllPreviewsPowerState();
        },
        { threshold: 0.08 },
      );
    }

    for (const game of ARCADE_GAMES) {
      const myBestObj = dashboard?.my_bests?.[game.gameId];
      const slopeAssistObj =
        game.gameId === 'slope_nashi'
          ? dashboard?.my_bests?.slope_nashi_assist
          : undefined;
      const slopeNormalBest = myBestObj?.best_score ?? 0;
      const slopeAssistBest = slopeAssistObj?.best_score ?? 0;
      const bestLabel = game.isMultiplayerParty
        ? '2〜20 PLAYERS'
        : game.gameId === 'slope_nashi'
          ? slopeNormalBest > 0 || slopeAssistBest > 0
            ? '2 MODE RECORDS'
            : 'NO RECORD'
          : myBestObj && myBestObj.best_score > 0
            ? `BEST ${game.formatScore(myBestObj.best_score)}`
            : 'NO RECORD';
      const slopeDualRecordRow =
        game.gameId === 'slope_nashi'
          ? el('div', {
              className: 'grid grid-cols-2 gap-1.5 mt-1',
              children: [
                el('div', {
                  className:
                    'rounded-lg bg-[#0B2014] border border-[#2F6842] px-2 py-1 flex items-center justify-between gap-1',
                  children: [
                    el('span', {
                      className: 'text-[10px] font-black text-[#FDE68A]',
                      text: '⚡ 韋駄天',
                    }),
                    el('span', {
                      className: 'text-[11px] font-black text-[#F4C95D] tabular-nums',
                      text: slopeNormalBest > 0 ? `${slopeNormalBest}m` : '未記録',
                    }),
                  ],
                }),
                el('div', {
                  className:
                    'rounded-lg bg-[#09202D] border border-[#2C6582] px-2 py-1 flex items-center justify-between gap-1',
                  children: [
                    el('span', {
                      className: 'text-[10px] font-black text-[#BAE6FD]',
                      text: '🛡️ 修行',
                    }),
                    el('span', {
                      className: 'text-[11px] font-black text-[#F4C95D] tabular-nums',
                      text: slopeAssistBest > 0 ? `${slopeAssistBest}m` : '未記録',
                    }),
                  ],
                }),
              ],
            })
          : null;
      const isLaunching = launchingGameId === game.gameId;

      const previewCanvas = el('canvas', {
        className: 'arcade-crt-canvas',
        attrs: { 'aria-label': `${game.title} デモ画面` },
      });

      const crtScreen = el('div', {
        className: 'arcade-crt-screen cursor-pointer',
        attrs: { title: `${game.title} を起動する` },
        children: [
          previewCanvas,
          el('div', { className: 'arcade-crt-scanlines' }),
          el('div', {
            className: 'arcade-press-start',
            text: isLaunching ? 'LOADING...' : 'PRESS START',
          }),
        ],
      });
      crtScreen.addEventListener('click', () => void launchGame(game));

      const playBtn = el('button', {
        className: 'arcade-play-btn',
        text: isLaunching
          ? '起動しています...'
          : game.isMultiplayerParty
            ? '▶ ルーム一覧を開く・参加する'
            : '▶ プレイする',
        attrs: { type: 'button' },
      });
      if (isLaunching) playBtn.setAttribute('disabled', 'true');
      playBtn.addEventListener('click', () => void launchGame(game));

      const rankBtn = el('button', {
        className: 'arcade-rank-btn',
        text: game.isMultiplayerParty
          ? '🌟 Arcade 総合レベル順位を見る'
          : '🏆 ランキングを見る',
        attrs: { type: 'button' },
      });
      rankBtn.addEventListener('click', () =>
        openRankingModal(game.isMultiplayerParty ? '__level__' : game.gameId),
      );

      const dotGreen = el('span', { className: 'arcade-deco-dot' });
      dotGreen.style.backgroundColor = '#85C850';
      const dotGold = el('span', { className: 'arcade-deco-dot' });
      dotGold.style.backgroundColor = '#F4C95D';

      const cabinet = el('article', {
        className: 'arcade-cabinet',
        children: [
          el('div', {
            className: 'arcade-marquee',
            children: [
              el('div', {
                className: 'flex items-center justify-between gap-2',
                children: [
                  el('span', {
                    className:
                      'rounded bg-[#0A1E12] border border-[#85C850]/60 px-2 py-0.5 text-[10px] font-black text-[#C7F99B]',
                    text: game.genreBadge,
                  }),
                  el('span', {
                    className:
                      'rounded bg-[#2A220B] border border-[#F4C95D]/60 px-2 py-0.5 text-[10px] font-black text-[#F4C95D] tabular-nums',
                    text: bestLabel,
                  }),
                ],
              }),
              el('h2', {
                className: 'arcade-marquee-title mt-0.5',
                text: game.title,
              }),
              el('p', {
                className: 'text-[10px] font-bold text-[#B3E5BE] tracking-wider',
                text: game.subtitle,
              }),
            ],
          }),
          el('div', {
            className: 'arcade-crt-bezel',
            children: [crtScreen],
          }),
          el('div', {
            className: 'px-1 flex flex-col gap-1',
            children: [
              el('p', {
                className: 'text-xs text-[#D5EFE0] leading-relaxed',
                text: game.description,
              }),
              slopeDualRecordRow,
              el('p', {
                className: 'text-[11px] font-bold text-[#8EC29B]',
                text: game.controlsSummary,
              }),
            ],
          }),
          el('div', {
            className: 'arcade-deck mt-auto',
            children: [
              el('div', {
                className: 'arcade-deck-deco',
                children: [
                  el('span', {
                    className: 'arcade-stick',
                    children: [el('span', { className: 'arcade-stick-ball' })],
                  }),
                  el('span', {
                    className: 'text-[10px] font-black tracking-widest text-[#77A884]',
                    text: game.isMultiplayerParty ? 'ONLINE 2-20P' : '1P CREDIT FREE',
                  }),
                  el('span', {
                    className: 'arcade-deco-buttons',
                    children: [dotGreen, dotGold],
                  }),
                ],
              }),
              playBtn,
              rankBtn,
            ],
          }),
        ],
      });

      cabinetGrid.appendChild(cabinet);

      const previewCtrl = game.mountPreview(previewCanvas, { staticOnly: ecoMode });
      activePreviews.set(previewCanvas, { ctrl: previewCtrl, inViewport: true });
      intersectionObserver?.observe(previewCanvas);
    }

    if (ARCADE_LOBBY_CONFIG.showComingSoonCabinets) {
      for (const soon of ARCADE_LOBBY_CONFIG.comingSoonCabinets) {
        cabinetGrid.appendChild(
          el('article', {
            className: 'arcade-cabinet arcade-cabinet--coming-soon',
            attrs: { 'aria-disabled': 'true' },
            children: [
              el('div', {
                className: 'arcade-marquee',
                children: [
                  el('h2', { className: 'arcade-marquee-title', text: soon.title }),
                ],
              }),
              el('p', { className: 'text-xs text-[#6B8373] p-2', text: soon.description }),
            ],
          }),
        );
      }
    }

    const mainWrap = el('main', {
      className:
        'relative z-10 w-full max-w-6xl mx-auto px-3 sm:px-6 py-5 pb-16 flex flex-col gap-5',
      children: [
        statusBanner,
        livePlayersSlotEl,
        loadError
          ? el('div', {
              className:
                'rounded-2xl bg-[#2B1D0E] border border-[#D49B38] p-3 text-xs font-bold text-[#FFE3B0]',
              text: loadError,
            })
          : null,
        el('div', {
          className: 'flex items-center justify-between px-1 flex-wrap gap-1',
          children: [
            el('h2', {
              className: 'text-sm sm:text-base font-black arcade-neon-sign',
              text: '🕹️ アーケード筐体セレクト（全3台稼働中）',
            }),
            el('span', {
              className: 'text-[11px] font-bold text-[#8EC29B]',
              text: '各ゲーム本体は起動時のみ遅延ロードされます',
            }),
          ],
        }),
        cabinetGrid,
      ],
    });

    root.appendChild(el('div', { className: 'arcade-floor-grid' }));
    root.appendChild(header);
    root.appendChild(mainWrap);

    renderLivePlayersSlot();
    syncAllPreviewsPowerState();
  };

  void refreshLiveSessions();
  if (initialDashboard) {
    renderLobby();
  } else {
    void loadLobbyOnce();
  }

  return {
    unmount: () => {
      unmounted = true;
      lobbySessionsSub.stop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      reducedMotionQuery?.removeEventListener?.('change', onReducedMotionChange);
      cleanupPreviews();
      destroyActiveGame();
      clearChildren(container);
    },
  };
}
