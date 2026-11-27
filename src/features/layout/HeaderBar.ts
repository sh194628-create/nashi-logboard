import { ENV } from '../../config/env';
import type { UserProfile } from '../../types/models';
import { el } from '../../utils/dom';

export function renderHeaderBar(params: {
  me: UserProfile;
  latestVersion: string;
  hasUnreadChangelog: boolean;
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
            className: 'rounded-full bg-nashi-400 text-nashi-800 px-1.5 text-[9px] font-black',
            text: 'NEW',
          })
        : null,
    ],
  });
  mobileMenuBtn.addEventListener('click', params.onOpenMobileDrawer);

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
                className: 'flex items-baseline gap-1.5',
                children: [
                  el('h1', {
                    className: 'text-base sm:text-lg font-black text-beige-900 truncate',
                    text: '梨LogBoard',
                  }),
                  el('span', {
                    className: 'text-[10px] font-bold text-beige-700',
                    text: params.latestVersion,
                  }),
                ],
              }),
              el('p', {
                className: 'text-[10px] font-bold text-nashi-700',
                text: 'by 梨Inc.',
              }),
            ],
          }),
        ],
      }),
      // PC用メニュー
      el('nav', {
        className: 'pc-only items-center gap-2',
        children: [refreshBtn, archiveBtn, changelogBtn, logoutBtn],
      }),
      // スマホ用ピル＋スライドシート起動
      el('div', {
        className: 'mobile-only items-center gap-2',
        children: [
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
