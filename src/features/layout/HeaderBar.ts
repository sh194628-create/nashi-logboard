import { ENV } from '../../config/env';
import { DISPLAY_VERSION } from '../../config/version';
import type { UserProfile } from '../../types/models';
import { el } from '../../utils/dom';
import type { ThemeMode } from '../../utils/theme';

export function renderHeaderBar(params: {
  me: UserProfile;
  latestVersion: string;
  hasUnreadChangelog: boolean;
  theme: ThemeMode;
  realtimeConnected: boolean;
  onOpenPortal: () => void;
  onToggleTheme: () => void;
  onRefresh: () => void;
  onOpenArchive: () => void;
  onOpenChangelog: () => void;
  onOpenMobileDrawer: () => void;
  onLogout: () => void;
}): HTMLElement {
  const logo = el('img', {
    className: 'brand-logo-img w-8 h-8 sm:w-9 sm:h-9 rounded-lg shrink-0',
    attrs: { src: ENV.logoUrl, alt: '梨LogBoard ロゴ' },
  });

  const portalBtn = el('button', {
    className:
      'rounded-xl bg-nashi-100 hover:bg-nashi-200 border border-nashi-300 px-3 py-1.5 text-xs font-black text-nashi-800 transition flex items-center gap-1',
    text: '🍐 梨Portalへ戻る',
    attrs: { type: 'button', title: '梨Portal（システム切替・レベル確認）へ戻る' },
  });
  portalBtn.addEventListener('click', params.onOpenPortal);

  const mobilePortalBtn = el('button', {
    className:
      'shrink-0 whitespace-nowrap rounded-xl bg-nashi-100 border border-nashi-300 px-2 py-1 text-[10px] font-black text-nashi-800 transition',
    text: '🍐 Portal',
    attrs: { type: 'button', title: '梨Portalへ戻る', 'aria-label': '梨Portalへ戻る' },
  });
  mobilePortalBtn.addEventListener('click', params.onOpenPortal);

  const themeBtn = el('button', {
    className:
      'rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-2.5 py-1.5 text-xs font-bold text-beige-900 transition',
    text: params.theme === 'dark' ? '☀️ ライト' : '🌙 ダーク',
    attrs: { type: 'button', title: 'テーマ切り替え' },
  });
  themeBtn.addEventListener('click', params.onToggleTheme);

  const mobileThemeBtn = el('button', {
    className:
      'shrink-0 whitespace-nowrap rounded-xl bg-beige-150 border border-beige-300 px-2 py-1 text-xs font-bold text-beige-900 transition',
    text: params.theme === 'dark' ? '☀️' : '🌙',
    attrs: { type: 'button', title: 'テーマ切り替え' },
  });
  mobileThemeBtn.addEventListener('click', params.onToggleTheme);

  const changelogBtn = el('button', {
    className:
      'relative rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-3 py-1.5 text-xs font-bold text-beige-900 transition flex items-center gap-1.5',
    attrs: { type: 'button' },
    children: [
      el('span', { text: '更新履歴' }),
      params.hasUnreadChangelog
        ? el('span', {
            className: 'rounded-full bg-nashi-600 text-white px-1.5 py-0.2 text-[9px] font-black',
            text: 'NEW',
          })
        : null,
    ],
  });
  changelogBtn.addEventListener('click', params.onOpenChangelog);

  const archiveBtn = el('button', {
    className:
      'rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-3 py-1.5 text-xs font-bold text-beige-900 transition',
    text: 'アーカイブ',
    attrs: { type: 'button' },
  });
  archiveBtn.addEventListener('click', params.onOpenArchive);

  const refreshBtn = el('button', {
    className:
      'rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-3 py-1.5 text-xs font-bold text-beige-900 transition',
    text: '更新',
    attrs: { type: 'button' },
  });
  refreshBtn.addEventListener('click', params.onRefresh);

  const logoutBtn = el('button', {
    className:
      'rounded-xl bg-beige-200 hover:bg-beige-300 px-3 py-1.5 text-xs font-bold text-beige-800 transition',
    text: 'ログアウト',
    attrs: { type: 'button' },
  });
  logoutBtn.addEventListener('click', params.onLogout);

  const mobileMenuBtn = el('button', {
    className:
      'relative shrink-0 w-9 h-9 rounded-xl bg-nashi-700 hover:bg-nashi-600 text-white shadow-sm flex flex-col items-center justify-center gap-[4px] active:scale-95 transition',
    attrs: {
      type: 'button',
      'aria-label': 'メニューを開く',
      title: 'メニュー',
    },
    children: [
      el('span', { className: 'w-4 h-[2px] rounded-full bg-white block' }),
      el('span', { className: 'w-4 h-[2px] rounded-full bg-white block' }),
      el('span', { className: 'w-4 h-[2px] rounded-full bg-white block' }),
      params.hasUnreadChangelog
        ? el('span', {
            className:
              'absolute -top-1 -right-1 rounded-full bg-nashi-400 text-[#123820] border border-beige-50 px-1 text-[8px] font-black leading-tight',
            text: 'NEW',
          })
        : null,
    ],
  });
  mobileMenuBtn.addEventListener('click', params.onOpenMobileDrawer);

  const liveBadge = el('span', {
    className: 'inline-flex items-center gap-1 text-[10px] font-bold text-beige-700',
    attrs: {
      title: params.realtimeConnected
        ? 'リアルタイム同期中'
        : '自動バックグラウンド同期有効',
    },
    children: [
      el('span', {
        className: `w-2 h-2 rounded-full ${
          params.realtimeConnected ? 'bg-nashi-400 animate-pulse' : 'bg-beige-400'
        }`,
      }),
      el('span', { className: 'hidden sm:inline', text: 'LIVE' }),
    ],
  });

  return el('header', {
    className:
      'shrink-0 bg-beige-50 sm:bg-beige-50/95 sm:backdrop-blur border-b-2 border-beige-300 px-2.5 sm:px-5 py-2 flex items-center justify-between gap-1.5 sm:gap-2 z-30',
    children: [
      el('div', {
        className: 'flex items-center gap-2 sm:gap-2.5 min-w-0',
        children: [
          logo,
          el('div', {
            className: 'min-w-0 leading-tight',
            children: [
              el('div', {
                className: 'flex items-center gap-1 sm:gap-1.5 min-w-0',
                children: [
                  el('h1', {
                    className: 'text-sm sm:text-lg font-black text-beige-900 whitespace-nowrap truncate',
                    text: '梨LogBoard',
                  }),
                  el('span', {
                    className: 'text-[9px] sm:text-[10px] font-bold text-beige-700 shrink-0 whitespace-nowrap',
                    text: DISPLAY_VERSION,
                  }),
                  liveBadge,
                ],
              }),
              el('p', {
                className: 'text-[9px] sm:text-[10px] font-bold text-nashi-500 whitespace-nowrap',
                text: 'by 梨Inc.',
              }),
            ],
          }),
        ],
      }),
      // PC用メニュー
      el('nav', {
        className: 'pc-only items-center gap-2',
        children: [portalBtn, themeBtn, refreshBtn, archiveBtn, changelogBtn, logoutBtn],
      }),
      // スマホ用ピル＋Portal導線＋テーマ切替＋スライドシート起動
      el('div', {
        className: 'mobile-only shrink-0 items-center gap-1 whitespace-nowrap',
        children: [
          mobilePortalBtn,
          mobileThemeBtn,
          el('span', {
            className:
              'shrink-0 whitespace-nowrap rounded-full bg-nashi-100 text-nashi-800 px-2 py-1 text-[10px] font-black',
            text: `Lv.${params.me.level}`,
          }),
          mobileMenuBtn,
        ],
      }),
    ],
  });
}
