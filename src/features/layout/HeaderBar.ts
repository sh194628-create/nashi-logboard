import { ENV } from '../../config/env';
import type { UserProfile } from '../../types/models';
import { el } from '../../utils/dom';
import type { ThemeMode } from '../../utils/theme';

export function renderHeaderBar(params: {
  me: UserProfile;
  latestVersion: string;
  hasUnreadChangelog: boolean;
  theme: ThemeMode;
  realtimeConnected: boolean;
  onToggleTheme: () => void;
  onRefresh: () => void;
  onOpenArchive: () => void;
  onOpenChangelog: () => void;
  onOpenMobileDrawer: () => void;
  onLogout: () => void;
}): HTMLElement {
  const logo = el('img', {
    className: 'brand-logo-img w-9 h-9 rounded-lg shrink-0',
    attrs: { src: ENV.logoUrl, alt: '梨LogBoard ロゴ' },
  });

  const themeBtn = el('button', {
    className:
      'rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-2.5 py-1.5 text-xs font-bold text-beige-900 transition',
    text: params.theme === 'dark' ? '☀️ ライト' : '🌙 ダーク',
    attrs: { type: 'button', title: 'テーマ切り替え' },
  });
  themeBtn.addEventListener('click', params.onToggleTheme);

  const mobileThemeBtn = el('button', {
    className:
      'rounded-xl bg-beige-150 border border-beige-300 px-2.5 py-1 text-xs font-bold text-beige-900 transition',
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
      'relative rounded-xl bg-nashi-700 text-white px-3 py-1.5 text-xs font-black shadow-sm flex items-center gap-1.5',
    attrs: { type: 'button' },
    children: [
      el('span', { text: 'メニュー' }),
      params.hasUnreadChangelog
        ? el('span', {
            className: 'rounded-full bg-nashi-400 text-[#123820] px-1.5 text-[9px] font-black',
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
      'shrink-0 bg-beige-50/95 backdrop-blur border-b-2 border-beige-300 px-3 sm:px-5 py-2 flex items-center justify-between gap-2 z-30',
    children: [
      el('div', {
        className: 'flex items-center gap-2.5 min-w-0',
        children: [
          logo,
          el('div', {
            className: 'min-w-0 leading-tight',
            children: [
              el('div', {
                className: 'flex items-center gap-1.5',
                children: [
                  el('h1', {
                    className: 'text-base sm:text-lg font-black text-beige-900 truncate',
                    text: '梨LogBoard',
                  }),
                  el('span', {
                    className: 'text-[10px] font-bold text-beige-700',
                    text: params.latestVersion,
                  }),
                  liveBadge,
                ],
              }),
              el('p', {
                className: 'text-[10px] font-bold text-nashi-500',
                text: 'by 梨Inc.',
              }),
            ],
          }),
        ],
      }),
      // PC用メニュー
      el('nav', {
        className: 'pc-only items-center gap-2',
        children: [themeBtn, refreshBtn, archiveBtn, changelogBtn, logoutBtn],
      }),
      // スマホ用ピル＋テーマ切替＋スライドシート起動
      el('div', {
        className: 'mobile-only items-center gap-1.5',
        children: [
          mobileThemeBtn,
          el('span', {
            className: 'rounded-full bg-nashi-100 text-nashi-800 px-2.5 py-1 text-[11px] font-black',
            text: `Lv.${params.me.level}`,
          }),
          mobileMenuBtn,
        ],
      }),
    ],
  });
}
