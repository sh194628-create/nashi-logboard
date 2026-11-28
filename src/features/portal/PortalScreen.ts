// src/features/portal/PortalScreen.ts
// 梨Portal（中継ハブ・各システムレベルまとめ・初期表示ページ設定・更新履歴導線）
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
import { DISPLAY_VERSION } from '../../config/version';
import { getState, hasUnreadChangelog, setState } from '../../state/store';
import type { PortalSummaryPayload } from '../../types/models';
import { renderUserAvatar } from '../../utils/avatar';
import { clearChildren, el } from '../../utils/dom';
import { getTheme, toggleTheme } from '../../utils/theme';
import { openChangelogModal } from '../changelog/ChangelogModal';
import { showToast } from '../layout/ToastAndConfetti';

export interface PortalScreenCallbacks {
  onNavigateApp: (appId: NashiAppId) => void;
  onAuthError: (err: ApiError) => void;
  onLogout: () => void;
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

    const st = getState();
    const theme = getTheme();
    const unread = hasUnreadChangelog();
    const currentDefault = getDefaultLandingApp();

    const displayName =
      summaryData?.me.display_name ?? st.me?.display_name ?? 'メンバー';
    const avatarUrl = summaryData?.me.avatar_url ?? st.me?.avatar_url ?? null;

    // 1. ヘッダー（無加工 1:1 ロゴ＋統一バージョン＋更新履歴＋テーマ切替＋ログアウト）
    const logoImg = el('img', {
      className: 'brand-logo-img w-10 h-10 rounded-xl shrink-0',
      attrs: { src: ENV.logoUrl, alt: '梨Portal ロゴ' },
    });

    const themeBtn = el('button', {
      className:
        'rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-2.5 py-1.5 text-xs font-bold text-beige-900 transition',
      text: theme === 'dark' ? '☀️ ライト' : '🌙 ダーク',
      attrs: { type: 'button', title: 'テーマ切り替え' },
    });
    themeBtn.addEventListener('click', () => {
      toggleTheme();
      render();
    });

    const changelogBtn = el('button', {
      className:
        'relative rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-3 py-1.5 text-xs font-bold text-beige-900 transition inline-flex items-center gap-1.5',
      attrs: { type: 'button' },
      children: [
        el('span', { text: '更新履歴' }),
        unread
          ? el('span', {
              className:
                'rounded-full bg-nashi-600 text-white px-1.5 py-0.2 text-[9px] font-black',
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
        'rounded-xl bg-beige-200 hover:bg-beige-300 px-3 py-1.5 text-xs font-bold text-beige-800 transition',
      text: 'ログアウト',
      attrs: { type: 'button' },
    });
    logoutBtn.addEventListener('click', callbacks.onLogout);

    const header = el('header', {
      className:
        'sticky top-0 z-20 bg-beige-50/95 backdrop-blur border-b-2 border-beige-300 px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2 flex-wrap',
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
                      className: 'text-base sm:text-lg font-black text-beige-900 truncate',
                      text: '梨Portal',
                    }),
                    el('span', {
                      className: 'text-[11px] font-bold text-beige-700',
                      text: DISPLAY_VERSION,
                    }),
                  ],
                }),
                el('p', {
                  className: 'text-[10px] font-bold text-nashi-500',
                  text: 'by 梨Inc. — メンバー専用ポータルハブ',
                }),
              ],
            }),
          ],
        }),
        el('nav', {
          className: 'flex items-center gap-1.5 sm:gap-2 flex-wrap',
          children: [themeBtn, changelogBtn, logoutBtn],
        }),
      ],
    });

    // 2. ウェルカムバー
    const welcomeBar = el('section', {
      className:
        'rounded-3xl bg-beige-50 border-2 border-beige-300 p-4 sm:p-5 shadow-sm flex items-center justify-between gap-3 flex-wrap',
      children: [
        el('div', {
          className: 'flex items-center gap-3 min-w-0',
          children: [
            renderUserAvatar(displayName, avatarUrl, 'w-11 h-11 text-base'),
            el('div', {
              className: 'min-w-0',
              children: [
                el('p', {
                  className: 'text-sm sm:text-base font-black text-beige-900 truncate',
                  text: `ようこそ、${displayName} さん！`,
                }),
                el('p', {
                  className: 'text-xs font-bold text-beige-700 mt-0.5',
                  text: '遊びたい梨システムを選ぶか、自分のレベル進捗・初期表示ページを確認できます。',
                }),
              ],
            }),
          ],
        }),
        el('span', {
          className:
            'rounded-full bg-nashi-100 text-nashi-800 border border-nashi-200 px-3 py-1 text-xs font-black',
          text: `システム共通 ${DISPLAY_VERSION}`,
        }),
      ],
    });

    // 3. システム選択カード（梨LogBoard / 梨Arcade）
    const appCardsGrid = el('div', {
      className: 'grid grid-cols-1 sm:grid-cols-2 gap-4',
    });

    for (const app of APPS_REGISTRY.filter((a) => a.showInPortalCards)) {
      const sysSummary = summaryData?.systems?.[app.id];
      const fallbackLevel =
        app.id === 'logboard' && st.me ? st.me.level : 1;
      const lv = sysSummary?.level ?? fallbackLevel;

      const openBtn = el('button', {
        className:
          app.id === 'arcade'
            ? 'mt-1 w-full rounded-xl bg-[#1B4D2E] hover:bg-[#25663D] text-white px-4 py-2.5 text-sm font-black shadow-sm transition flex items-center justify-center gap-1.5'
            : 'mt-1 w-full rounded-xl bg-nashi-700 hover:bg-nashi-600 text-white px-4 py-2.5 text-sm font-black shadow-sm transition flex items-center justify-center gap-1.5',
        text: `${app.name} を開く →`,
        attrs: { type: 'button' },
      });
      openBtn.addEventListener('click', () => callbacks.onNavigateApp(app.id));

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
                        text: `現在 Lv.${lv}`,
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

    // 4. 各システムの現在レベル・XP進捗まとめ（supportsLevel 対応システムすべて自動描画）
    const levelCardsContainer = el('div', {
      className: 'grid grid-cols-1 sm:grid-cols-2 gap-3',
    });

    if (loading) {
      levelCardsContainer.appendChild(
        el('div', {
          className:
            'sm:col-span-2 rounded-2xl bg-beige-50 border border-beige-300 p-5 text-center text-xs font-bold text-beige-700',
          text: '各システムのレベル情報を読み込んでいます...',
        }),
      );
    } else {
      for (const app of APPS_REGISTRY.filter((a) => a.supportsLevel)) {
        const sys = summaryData?.systems?.[app.id];
        const level =
          sys?.level ?? (app.id === 'logboard' && st.me ? st.me.level : 1);
        const totalXp =
          sys?.total_xp ?? (app.id === 'logboard' && st.me ? st.me.total_xp : 0);
        const subLabel =
          sys?.sub_metric_label ??
          (app.id === 'logboard' ? '連続ログイン' : '記録');
        const subVal =
          sys?.sub_metric_value ??
          (app.id === 'logboard' && st.me ? `${st.me.current_streak}日` : '-');

        const prog = app.getLevelProgress
          ? app.getLevelProgress(level, totalXp)
          : { floor: 0, next: 100, percent: 0 };

        const fillBar = el('div', {
          className:
            'h-2.5 rounded-full bg-gradient-to-r from-nashi-700 to-nashi-400 transition-all',
        });
        fillBar.style.width = `${prog.percent}%`;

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
                    text: `Lv.${level}`,
                  }),
                ],
              }),
              el('div', {
                className: 'w-full h-2.5 rounded-full bg-beige-200 overflow-hidden',
                children: [fillBar],
              }),
              el('div', {
                className:
                  'flex items-center justify-between text-[11px] font-bold text-beige-700',
                children: [
                  el('span', { text: `累計 ${totalXp} / 次Lv ${prog.next} pt` }),
                  el('span', { text: `${subLabel}: ${subVal}` }),
                ],
              }),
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
          className: 'flex items-center justify-between px-1',
          children: [
            el('h2', {
              className: 'text-sm font-black text-beige-900',
              text: '📊 システム別レベル・進捗まとめ',
            }),
            el('span', {
              className: 'text-[11px] font-bold text-beige-700',
              text: '※LogBoardとArcadeのXPは独立管理です',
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

    // 5. 初期表示ページ設定（localStorage・端末ごと保存）
    const optionsGrid = el('div', {
      className: 'grid grid-cols-1 sm:grid-cols-3 gap-2.5',
    });

    for (const app of APPS_REGISTRY.filter((a) => a.selectableAsDefault)) {
      const isSelected = currentDefault === app.id;
      const optBtn = el('button', {
        className: 'portal-default-option flex flex-col gap-1',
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
                  ? 'rounded-full bg-nashi-700 text-white px-2 py-0.5 text-[10px] font-black'
                  : 'rounded-full bg-beige-200 text-beige-700 px-2 py-0.5 text-[10px] font-bold',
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
      children: [welcomeBar, appsSection, levelsSection, settingsSection, footer],
    });

    root.appendChild(header);
    root.appendChild(bodyContainer);
  };

  if (initialSummary) {
    render();
  } else {
    void loadOnce();
  }

  return {
    unmount: () => {
      unmounted = true;
      clearChildren(container);
    },
  };
}
