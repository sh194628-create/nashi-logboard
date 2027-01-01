// src/features/portal/PortalScreen.ts
// 梨Portal（中継ハブ・総合梨ランク・Lv1〜100報酬着せ替え・サーバー全体ストレージモニター・初期ページ設定）
// 画面表示時に1回のみサマリーを取得し、不要なポーリングを一切行わない省エネ設計

import { ApiError } from '../../api/edgeApi';
import { fetchPortalSummary } from '../../api/portalArcadeApi';
import {
  APPS_REGISTRY,
  getDefaultLandingApp,
  setDefaultLandingApp,
  type NashiAppId,
} from '../../config/apps';
import { ENV } from '../../config/env';
import {
  getCachedCosmetics,
  getNextRewardForTrack,
  getOverallRankBadge,
  getRewardById,
  getUnlockedRewardsCount,
  setCachedCosmetics,
  type EquippedCosmetics,
} from '../../config/rewards';
import { DISPLAY_VERSION } from '../../config/version';
import { getState, hasUnreadChangelog, setState } from '../../state/store';
import type { PortalSummaryPayload, StorageUsageInfo } from '../../types/models';
import {
  renderStyledDisplayName,
  renderUserAvatar,
  renderUserTitleBadge,
} from '../../utils/avatar';
import { clearChildren, el } from '../../utils/dom';
import { getTheme, toggleTheme } from '../../utils/theme';
import { openChangelogModal } from '../changelog/ChangelogModal';
import { showToast } from '../layout/ToastAndConfetti';
import { openRewardsModal } from '../rewards/RewardsModal';
import { formatMegabytes, renderStorageAlertBanner } from '../sidebar/StorageAlertBanner';

export interface PortalScreenCallbacks {
  onNavigateApp: (appId: NashiAppId) => void;
  onAuthError: (err: ApiError) => void;
  onLogout: () => void;
}

function renderWholeServerStorageSection(usage: StorageUsageInfo | null | undefined): HTMLElement {
  if (!usage) {
    return el('section', {
      className:
        'rounded-3xl bg-beige-50 border-2 border-beige-300 p-4 sm:p-5 shadow-sm flex flex-col gap-2',
      children: [
        el('h2', {
          className: 'text-sm font-black text-beige-900',
          text: '💾 サーバー全体のストレージ使用状況',
        }),
        el('p', {
          className: 'text-xs font-bold text-beige-700',
          text: 'ストレージ情報を読み込んでいます...',
        }),
      ],
    });
  }

  const pct = Math.min(100, Math.max(0, usage.usage_percent));
  const remainBytes = Math.max(0, usage.limit_bytes - usage.used_bytes);
  const barColor =
    pct >= 92
      ? 'bg-red-500'
      : pct >= 80
        ? 'bg-amber-500'
        : 'bg-gradient-to-r from-nashi-700 to-nashi-400';

  const statusPill =
    pct >= 92
      ? { label: '🚨 容量逼迫（残りわずか）', cls: 'bg-red-100 text-red-900 border-red-400' }
      : pct >= 80
        ? { label: '⚠️ 注意（80%以上）', cls: 'bg-amber-100 text-amber-900 border-amber-400' }
        : { label: '🟢 余裕あり（健全）', cls: 'bg-nashi-100 text-nashi-800 border-nashi-300' };

  const totalBar = el('div', { className: `h-3 rounded-full transition-all ${barColor}` });
  totalBar.style.width = `${pct}%`;

  const buckets = usage.buckets;
  const dbCounts = usage.db_counts;

  const breakdownGrid = el('div', {
    className: 'grid grid-cols-1 sm:grid-cols-3 gap-2.5 mt-1',
  });

  const bucketItems = [
    {
      title: '📌 梨LogBoard メディア',
      bytes: buckets?.post_media_bytes ?? usage.used_bytes,
      sub:
        buckets !== undefined
          ? `画像・GIF・手書き ${buckets.post_media_count} ファイル`
          : '投稿メディア合計',
    },
    {
      title: '🖼️ 定期アーカイブ保管庫',
      bytes: buckets?.board_archives_bytes ?? 0,
      sub:
        buckets !== undefined
          ? `スナップショット ${buckets.board_archives_count} 世代（WebP）`
          : '毎日20時スナップショット',
    },
    {
      title: '🎨 終われまテン 一時手書き',
      bytes: buckets?.icchi_drawings_bytes ?? 0,
      sub:
        buckets !== undefined
          ? `一時ファイル ${buckets.icchi_drawings_count} 件（終了後自動削除）`
          : '12時間経過で自動削除',
    },
  ];

  for (const b of bucketItems) {
    const sharePct =
      usage.limit_bytes > 0
        ? Math.min(100, Math.round((b.bytes / usage.limit_bytes) * 1000) / 10)
        : 0;
    breakdownGrid.appendChild(
      el('div', {
        className: 'rounded-2xl bg-white border border-beige-300 p-3 flex flex-col gap-1',
        children: [
          el('div', {
            className: 'flex items-center justify-between gap-1',
            children: [
              el('span', { className: 'text-xs font-black text-beige-900', text: b.title }),
              el('span', {
                className: 'text-xs font-black text-nashi-700 tabular-nums',
                text: formatMegabytes(b.bytes),
              }),
            ],
          }),
          el('div', {
            className: 'flex items-center justify-between text-[10px] font-bold text-beige-700',
            children: [
              el('span', { text: b.sub }),
              el('span', { text: `${sharePct}%` }),
            ],
          }),
        ],
      }),
    );
  }

  return el('section', {
    className:
      'rounded-3xl bg-beige-50 border-2 border-beige-300 p-4 sm:p-5 shadow-sm flex flex-col gap-3',
    children: [
      el('div', {
        className: 'flex items-center justify-between gap-2 flex-wrap',
        children: [
          el('div', {
            className: 'flex flex-col gap-0.5',
            children: [
              el('h2', {
                className: 'text-sm font-black text-beige-900',
                text: '💾 サーバー全体のストレージ・データ使用状況',
              }),
              el('p', {
                className: 'text-[11px] font-bold text-beige-700',
                text: `使用中 ${formatMegabytes(usage.used_bytes)} / 上限目安 ${formatMegabytes(usage.limit_bytes)}（残り約 ${formatMegabytes(remainBytes)}）`,
              }),
            ],
          }),
          el('span', {
            className: `rounded-full border px-2.5 py-0.5 text-xs font-black ${statusPill.cls}`,
            text: `${statusPill.label} ${usage.usage_percent}%`,
          }),
        ],
      }),
      el('div', {
        className: 'w-full h-3 rounded-full bg-beige-200 overflow-hidden',
        children: [totalBar],
      }),
      breakdownGrid,
      dbCounts
        ? el('div', {
            className:
              'pt-1 flex items-center justify-between gap-2 flex-wrap text-[11px] font-bold text-beige-700',
            children: [
              el('span', {
                text: `DBレコード集計：ボード累計投稿 ${dbCounts.posts}件 ／ アーカイブ ${dbCounts.archives}件 ／ Arcadeベスト記録 ${dbCounts.arcade_scores}件`,
              }),
              el('span', {
                text: '※埋もれた古い画像や一時マルチ部屋は自動クリーンアップされます',
              }),
            ],
          })
        : null,
    ],
  });
}

export function mountPortalScreen(
  container: HTMLElement,
  callbacks: PortalScreenCallbacks,
  initialSummary?: PortalSummaryPayload | null,
): { unmount: () => void } {
  let unmounted = false;
  let summaryData: PortalSummaryPayload | null = initialSummary ?? null;
  let loading = !initialSummary;
  let loadError: string | null = null;

  let equipped: EquippedCosmetics =
    initialSummary?.me.equipped_cosmetics ??
    getState().me?.equipped_cosmetics ??
    getCachedCosmetics();

  if (initialSummary?.me.equipped_cosmetics) {
    setCachedCosmetics(initialSummary.me.equipped_cosmetics);
  }
  if (initialSummary?.latest_version) {
    setState({ latestVersion: initialSummary.latest_version });
  }

  const root = el('div', { className: 'portal-root' });
  clearChildren(container);
  container.appendChild(root);

  const loadOnce = async () => {
    loading = true;
    loadError = null;
    render();

    try {
      const res = await fetchPortalSummary();
      if (unmounted) return;
      summaryData = res;
      if (res.me.equipped_cosmetics) {
        equipped = res.me.equipped_cosmetics;
        setCachedCosmetics(equipped);
      }
      if (res.latest_version) {
        setState({ latestVersion: res.latest_version });
      }
      loading = false;
      render();
    } catch (err) {
      if (unmounted) return;
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        callbacks.onAuthError(err);
        return;
      }
      loading = false;
      loadError =
        'サマリー情報の取得に失敗しました（DBマイグレーション未適用または通信エラーの可能性があります）。各システムへはそのまま移動できます。';
      render();
    }
  };

  const render = () => {
    if (unmounted) return;
    clearChildren(root);

    // Portalテーマ着せ替えクラスの反映
    const themeReward = getRewardById(equipped.portalThemeId);
    const portalThemeClass =
      themeReward && themeReward.category === 'portal_theme' && themeReward.themeClass
        ? themeReward.themeClass
        : '';
    root.className = `portal-root ${portalThemeClass}`.trim();

    const st = getState();
    const theme = getTheme();
    const unread = hasUnreadChangelog();
    const currentDefault = getDefaultLandingApp();

    const displayName =
      summaryData?.me.display_name ?? st.me?.display_name ?? 'メンバー';
    const avatarUrl = summaryData?.me.avatar_url ?? st.me?.avatar_url ?? null;

    const lbLv =
      summaryData?.systems?.logboard?.level ??
      summaryData?.me.logboard_level ??
      st.me?.level ??
      1;
    const lbXp =
      summaryData?.systems?.logboard?.total_xp ?? st.me?.total_xp ?? 0;
    const arcLv =
      summaryData?.systems?.arcade?.level ?? summaryData?.me.arcade_level ?? 1;
    const arcXp = summaryData?.systems?.arcade?.total_xp ?? 0;
    const liveLv =
      summaryData?.systems?.live?.level ?? summaryData?.me.live_level ?? 1;
    const liveXp = summaryData?.systems?.live?.total_xp ?? 0;

    const overallRank = summaryData?.overall_rank ?? lbLv + arcLv + Math.max(0, liveLv - 1);
    const rankBadge = getOverallRankBadge(overallRank);
    const unlockedStats = getUnlockedRewardsCount(lbLv, arcLv);

    const openCosmetics = (initialTrack?: 'logboard' | 'arcade') => {
      openRewardsModal({
        displayName,
        avatarUrl,
        logboardLevel: lbLv,
        logboardXp: lbXp,
        arcadeLevel: arcLv,
        arcadeXp: arcXp,
        equippedCosmetics: equipped,
        initialTrack,
        onCosmeticsUpdated: (next) => {
          equipped = next;
          if (st.me) {
            setState({ me: { ...st.me, equipped_cosmetics: next } });
          }
          render();
        },
      });
    };

    // 1. ヘッダー
    const logoImg = el('img', {
      className:
        'brand-logo-img w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#F4EAD8] ring-1 ring-beige-300 shrink-0',
      attrs: { src: ENV.logoUrl, alt: '梨Portal ロゴ' },
    });

    const rewardsHeaderBtn = el('button', {
      className:
        'nashi-btn-transition nashi-touch-target shrink-0 whitespace-nowrap inline-flex items-center justify-center rounded-xl bg-nashi-100 hover:bg-nashi-200 border border-nashi-300 px-3 text-xs font-black text-nashi-800 shadow-sm tabular-nums',
      attrs: { type: 'button' },
      children: [
        el('span', { className: 'sm:hidden', text: `🎁 報酬 (${unlockedStats.unlocked}/${unlockedStats.total})` }),
        el('span', { className: 'hidden sm:inline', text: `🎁 報酬・着せ替え (${unlockedStats.unlocked}/${unlockedStats.total})` }),
      ],
    });
    rewardsHeaderBtn.addEventListener('click', () => openCosmetics());

    const themeBtn = el('button', {
      className:
        'nashi-btn-transition nashi-touch-target shrink-0 whitespace-nowrap inline-flex items-center justify-center rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-3 text-xs font-bold text-beige-900',
      text: theme === 'dark' ? '☀️ ライト' : '🌙 ダーク',
      attrs: { type: 'button', title: 'テーマ切り替え' },
    });
    themeBtn.addEventListener('click', () => {
      toggleTheme();
      render();
    });

    const changelogBtn = el('button', {
      className:
        'nashi-btn-transition nashi-touch-target relative shrink-0 whitespace-nowrap rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-3 text-xs font-bold text-beige-900 inline-flex items-center justify-center gap-1.5',
      attrs: { type: 'button' },
      children: [
        el('span', { text: '更新履歴' }),
        unread
          ? el('span', {
              className:
                'rounded-full bg-nashi-700 text-white px-1.5 py-0.5 text-[10px] font-black leading-none',
              text: 'NEW',
            })
          : null,
      ],
    });
    changelogBtn.addEventListener('click', () => {
      void openChangelogModal(() => render());
    });

    const logoutBtn = el('button', {
      className:
        'nashi-btn-transition nashi-touch-target shrink-0 whitespace-nowrap inline-flex items-center justify-center rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 px-3 text-xs font-bold text-beige-900',
      text: 'ログアウト',
      attrs: { type: 'button' },
    });
    logoutBtn.addEventListener('click', callbacks.onLogout);

    const header = el('header', {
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
                      text: '梨Portal',
                    }),
                    el('span', {
                      className: 'text-[11px] font-bold text-beige-700 tabular-nums',
                      text: DISPLAY_VERSION,
                    }),
                  ],
                }),
                el('p', {
                  className: 'text-[11px] font-bold text-nashi-700',
                  text: 'by 梨Inc. — メンバー専用ポータルハブ',
                }),
              ],
            }),
          ],
        }),
        el('nav', {
          className: 'flex items-center gap-1.5 sm:gap-2 flex-wrap',
          attrs: { 'aria-label': '梨Portalナビゲーション' },
          children: [rewardsHeaderBtn, themeBtn, changelogBtn, logoutBtn],
        }),
      ],
    });

    // 容量逼迫時の上部アラートバナー
    const storageUsage = summaryData?.storage_usage ?? st.storageUsage ?? null;
    const storageAlertEl = renderStorageAlertBanner(storageUsage);

    // 2. マイプロフィール＆総合梨ランク＆着せ替えカード
    const myTitle = renderUserTitleBadge(equipped);
    const dressUpBtn = el('button', {
      className:
        'nashi-btn-transition min-h-[44px] w-full sm:w-auto shrink-0 whitespace-nowrap rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-600 hover:from-nashi-800 hover:to-nashi-700 text-white px-4 py-2.5 text-xs sm:text-sm font-black shadow-soft text-center',
      text: '🎁 報酬カタログ＆着せ替え',
      attrs: { type: 'button' },
    });
    dressUpBtn.addEventListener('click', () => openCosmetics());

    const welcomeBar = el('section', {
      className:
        'rounded-3xl bg-beige-50 border-2 border-beige-300 p-4 sm:p-5 shadow-sm flex items-center justify-between gap-3 flex-wrap',
      children: [
        el('div', {
          className: 'flex items-center gap-3.5 min-w-0',
          children: [
            renderUserAvatar(displayName, avatarUrl, 'w-12 h-12 text-base', equipped),
            el('div', {
              className: 'min-w-0 flex flex-col gap-1',
              children: [
                el('div', {
                  className: 'flex items-center gap-2 flex-wrap',
                  children: [
                    renderStyledDisplayName(
                      `ようこそ、${displayName} さん！`,
                      equipped,
                      'text-sm sm:text-base font-black text-beige-900 truncate',
                    ),
                    myTitle,
                  ],
                }),
                el('div', {
                  className: 'flex items-center gap-2 flex-wrap',
                  children: [
                    el('span', {
                      className: `rounded-full border px-2.5 py-0.5 text-[11px] font-black ${rankBadge.colorClass}`,
                      text: `${rankBadge.grade}（総合梨ランク ${overallRank}）`,
                    }),
                    el('span', {
                      className: 'text-xs font-bold text-beige-700',
                      text: `解放済み報酬 ${unlockedStats.unlocked} / ${unlockedStats.total}`,
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
        dressUpBtn,
      ],
    });

    // 3. システム選択カード（全4コンテンツすべてをPortalハブから一覧・アクセス可能）
    const appCardsGrid = el('div', {
      className: 'grid grid-cols-1 sm:grid-cols-2 gap-4',
    });

    for (const app of APPS_REGISTRY.filter((a) => a.showInPortalCards)) {
      const lv = app.id === 'logboard' ? lbLv : app.id === 'arcade' ? arcLv : liveLv;
      const isCurrentPortal = app.id === 'portal';

      const openBtn = isCurrentPortal
        ? el('div', {
            className:
              'mt-1 w-full min-h-[44px] rounded-xl bg-nashi-100 border border-nashi-300 text-nashi-800 px-4 py-2.5 text-sm font-black flex items-center justify-center gap-1.5 select-none',
            text: '🍐 現在表示中（中継ハブ）',
          })
        : el('button', {
            className:
              'nashi-btn-transition mt-1 w-full min-h-[44px] rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-600 hover:from-nashi-800 hover:to-nashi-700 text-white px-4 py-2.5 text-sm font-black shadow-soft active:scale-[0.99] flex items-center justify-center gap-1.5',
            text: `${app.name} を開く →`,
            attrs: { type: 'button' },
          });
      if (!isCurrentPortal) {
        openBtn.addEventListener('click', () => callbacks.onNavigateApp(app.id));
      }

      const card = el('article', {
        className: `portal-app-card ${app.id === 'arcade' ? 'portal-app-card--arcade' : ''}`,
        children: [
          el('div', {
            className: 'flex flex-col gap-2',
            children: [
              el('div', {
                className: 'flex items-center justify-between gap-2',
                children: [
                  el('span', {
                    className:
                      'inline-flex items-center gap-1.5 rounded-full bg-nashi-100 text-nashi-800 px-2.5 py-0.5 text-[11px] font-black',
                    text: `${app.icon} ${app.badgeText}`,
                  }),
                  app.supportsLevel
                    ? el('span', {
                        className:
                          'rounded-lg bg-beige-200 text-beige-900 px-2.5 py-0.5 text-xs font-black',
                        text: lv >= 100 ? 'Lv.100 MAX' : `現在 Lv.${lv}`,
                      })
                    : null,
                ],
              }),
              el('h2', {
                className: 'text-xl font-black text-beige-900 mt-0.5',
                text: app.name,
              }),
              el('p', {
                className: 'text-xs font-extrabold text-nashi-700',
                text: app.tagline,
              }),
              el('p', {
                className: 'text-xs text-beige-800 leading-relaxed',
                text: app.description,
              }),
            ],
          }),
          openBtn,
        ],
      });
      appCardsGrid.appendChild(card);
    }

    const appsSection = el('section', {
      className: 'flex flex-col gap-2.5',
      children: [
        el('h2', {
          className: 'text-sm font-black text-beige-900 px-1',
          text: '🍐 梨システム一覧',
        }),
        appCardsGrid,
      ],
    });

    // 4. 各システムの現在レベル・XP進捗＋「次のレベル報酬プレビュー」
    const levelCardsContainer = el('div', {
      className: 'grid grid-cols-1 sm:grid-cols-3 gap-3',
    });

    if (loading) {
      levelCardsContainer.appendChild(
        el('div', {
          className:
            'sm:col-span-3 rounded-2xl bg-beige-50 border border-beige-300 p-5 text-center text-xs font-bold text-beige-700',
          text: '各システムのレベル情報を読み込んでいます...',
        }),
      );
    } else {
      for (const app of APPS_REGISTRY.filter((a) => a.supportsLevel)) {
        const isLive = app.id === 'live';
        const track: 'logboard' | 'arcade' = app.id === 'logboard' ? 'logboard' : 'arcade';
        const sys = summaryData?.systems?.[app.id];
        const level = app.id === 'logboard' ? lbLv : app.id === 'arcade' ? arcLv : liveLv;
        const totalXp = app.id === 'logboard' ? lbXp : app.id === 'arcade' ? arcXp : liveXp;
        const subLabel =
          sys?.sub_metric_label ??
          (app.id === 'logboard'
            ? '連続ログイン'
            : app.id === 'arcade'
              ? 'タマコロ 個人記録'
              : '配信コメント参加');
        const subVal =
          sys?.sub_metric_value ??
          (app.id === 'logboard' && st.me
            ? `${st.me.current_streak}日`
            : app.id === 'arcade'
              ? '韋駄天 0m / 修行 0m'
              : 'スタイル着せ替え対応');

        const prog = app.getLevelProgress
          ? app.getLevelProgress(level, totalXp)
          : { floor: 0, next: 100, percent: 0 };

        const fillBar = el('div', {
          className:
            'h-2.5 rounded-full bg-gradient-to-r from-nashi-700 to-nashi-400 transition-all',
        });
        fillBar.style.width = `${prog.percent}%`;

        const nextReward = isLive ? null : getNextRewardForTrack(track, level);
        const remPt = Math.max(0, prog.next - totalXp);

        const nextPreviewBtn = el('button', {
          className:
            'nashi-btn-transition mt-1 w-full min-h-[44px] rounded-xl bg-beige-100 hover:bg-beige-200 border border-beige-300 px-3 py-2 text-left text-xs font-bold text-beige-900 flex items-center justify-between gap-2',
          attrs: { type: 'button' },
          children: [
            el('span', {
              className: 'truncate',
              text: isLive
                ? level >= 100
                  ? '👑 Lv.100 全コメント装飾解放済み！'
                  : '🎨 配信コメント装飾（色・枠・バッジ）'
                : nextReward
                  ? `🎁 次 Lv.${nextReward.level} 報酬: ${nextReward.label}`
                  : '👑 Lv.100 全報酬コンプリート達成！',
            }),
            el('span', {
              className: 'shrink-0 text-nashi-700 font-black',
              text: isLive ? '梨Liveへ →' : nextReward ? `あと ${remPt}pt →` : '一覧 →',
            }),
          ],
        });
        nextPreviewBtn.addEventListener('click', () => {
          if (isLive) {
            callbacks.onNavigateApp('live');
          } else {
            openCosmetics(track);
          }
        });

        levelCardsContainer.appendChild(
          el('div', {
            className: 'portal-level-card',
            children: [
              el('div', {
                className: 'flex items-center justify-between gap-2',
                children: [
                  el('span', {
                    className: 'text-sm font-black text-beige-900',
                    text: `${app.icon} ${app.name}`,
                  }),
                  el('span', {
                    className:
                      'rounded-xl bg-nashi-700 text-white px-2.5 py-0.5 text-xs font-black',
                    text: level >= 100 ? 'Lv.100 MAX' : `Lv.${level} / 100`,
                  }),
                ],
              }),
              el('div', {
                className: 'w-full h-2.5 rounded-full bg-beige-200 overflow-hidden',
                children: [fillBar],
              }),
              el('div', {
                className:
                  'flex items-center justify-between gap-1 flex-wrap text-[11px] font-bold text-beige-700',
                children: [
                  el('span', {
                    text:
                      level >= 100
                        ? `累計 ${totalXp} pt（カンスト達成）`
                        : `累計 ${totalXp} / 次Lv ${prog.next} pt`,
                  }),
                  el('span', { text: `${subLabel}: ${subVal}` }),
                ],
              }),
              nextPreviewBtn,
            ],
          }),
        );
      }
    }

    const retryBtn = loadError
      ? el('button', {
          className:
            'self-start rounded-xl bg-beige-200 hover:bg-beige-300 px-3 py-1.5 text-xs font-bold text-beige-900',
          text: '再読み込み',
          attrs: { type: 'button' },
        })
      : null;
    if (retryBtn) {
      retryBtn.addEventListener('click', () => void loadOnce());
    }

    const levelsSection = el('section', {
      className: 'flex flex-col gap-2.5',
      children: [
        el('div', {
          className: 'flex items-center justify-between px-1 flex-wrap gap-1',
          children: [
            el('h2', {
              className: 'text-sm font-black text-beige-900',
              text: '📊 システム別レベル（Lv.1〜100）＆ 次の解放報酬',
            }),
            el('span', {
              className: 'text-[11px] font-bold text-beige-700',
              text: '※全100レベルすべてに専用報酬があります',
            }),
          ],
        }),
        loadError
          ? el('div', {
              className:
                'rounded-2xl bg-amber-100/80 border border-amber-300 p-3 flex flex-col gap-2 text-xs font-bold text-amber-950',
              children: [el('p', { text: loadError }), retryBtn],
            })
          : null,
        levelCardsContainer,
      ],
    });

    // 5. サーバー全体のストレージ使用状況モニター（全体版）
    const storageSection = renderWholeServerStorageSection(storageUsage);

    // 6. 初期表示ページ設定（全4コンテンツ対応）
    const optionsGrid = el('div', {
      className: 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5',
      attrs: { role: 'group', 'aria-label': '初期表示ページ選択' },
    });

    for (const app of APPS_REGISTRY.filter((a) => a.selectableAsDefault)) {
      const isSelected = currentDefault === app.id;
      const optBtn = el('button', {
        className: 'nashi-btn-transition portal-default-option min-h-[64px] flex flex-col justify-center gap-1',
        attrs: {
          type: 'button',
          'data-selected': isSelected ? 'true' : 'false',
          'aria-pressed': isSelected ? 'true' : 'false',
        },
        children: [
          el('div', {
            className: 'flex items-center justify-between gap-2 w-full',
            children: [
              el('span', {
                className: 'text-xs sm:text-sm font-black text-beige-900',
                text: `${app.icon} ${app.name}${app.id === 'logboard' ? '（標準）' : ''}`,
              }),
              el('span', {
                className: isSelected
                  ? 'shrink-0 whitespace-nowrap rounded-full bg-nashi-700 text-white px-2 py-0.5 text-[10px] font-black'
                  : 'shrink-0 whitespace-nowrap rounded-full bg-beige-200 text-beige-700 px-2 py-0.5 text-[10px] font-bold',
                text: isSelected ? '選択中' : '選択',
              }),
            ],
          }),
          el('span', {
            className: 'text-[11px] font-bold text-beige-700',
            text: app.tagline,
          }),
        ],
      });

      optBtn.addEventListener('click', () => {
        setDefaultLandingApp(app.id);
        showToast(
          `この端末の初期表示ページを「${app.name}」に設定しました。`,
          'success',
          2600,
        );
        render();
      });

      optionsGrid.appendChild(optBtn);
    }

    const settingsSection = el('section', {
      className:
        'rounded-3xl bg-beige-50 border-2 border-beige-300 p-4 sm:p-5 shadow-sm flex flex-col gap-3',
      children: [
        el('div', {
          className: 'flex flex-col gap-0.5',
          children: [
            el('h2', {
              className: 'text-sm font-black text-beige-900',
              text: '⚙️ サイトを開いたときの初期表示ページ設定（この端末に保存）',
            }),
            el('p', {
              className: 'text-xs font-bold text-beige-700',
              text: 'ルートURLからアクセスした際に最初に開く画面を選べます。Discord定期便などの直接リンク（?app=...）から開いた場合はリンク先が優先されます。',
            }),
          ],
        }),
        optionsGrid,
      ],
    });

    const footer = el('footer', {
      className: 'pt-2 text-center text-[11px] font-bold text-beige-700',
      text: `梨システム ${DISPLAY_VERSION} — 梨Inc.`,
    });

    const bodyContainer = el('main', {
      className: 'portal-container',
      children: [
        storageAlertEl,
        welcomeBar,
        appsSection,
        levelsSection,
        storageSection,
        settingsSection,
        footer,
      ],
    });

    root.appendChild(header);
    root.appendChild(bodyContainer);
  };

  const onChangelogRead = () => {
    if (!unmounted) render();
  };
  window.addEventListener('nashi-changelog-read', onChangelogRead);

  if (initialSummary) {
    render();
  } else {
    void loadOnce();
  }

  return {
    unmount: () => {
      unmounted = true;
      window.removeEventListener('nashi-changelog-read', onChangelogRead);
      clearChildren(container);
    },
  };
}
