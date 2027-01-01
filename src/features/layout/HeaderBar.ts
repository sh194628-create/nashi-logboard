import { ENV } from '../../config/env';
import { DISPLAY_VERSION } from '../../config/version';
import type { UserProfile } from '../../types/models';
import { el, svgEl } from '../../utils/dom';
import { wirePopoverTrigger } from '../../utils/modernUi';
import type { ThemeMode } from '../../utils/theme';

function makePortalIcon(): SVGSVGElement {
  return svgEl('svg', {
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
}

function makeRefreshIcon(): SVGSVGElement {
  return svgEl('svg', {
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
      svgEl('path', { attrs: { d: 'M21 12a9 9 0 1 1-2.64-6.36' } }),
      svgEl('polyline', { attrs: { points: '21 3 21 9 15 9' } }),
    ],
  });
}

function makeArchiveIcon(): SVGSVGElement {
  return svgEl('svg', {
    className: 'w-3.5 h-3.5 shrink-0',
    attrs: {
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2.1',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    children: [
      svgEl('circle', { attrs: { cx: '12', cy: '12', r: '9' } }),
      svgEl('polyline', { attrs: { points: '12 7 12 12 15.5 14' } }),
    ],
  });
}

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
    className:
      'brand-logo-img w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#F4EAD8] ring-1 ring-beige-300 shrink-0',
    attrs: { src: ENV.logoUrl, alt: '梨LogBoard ロゴ' },
  });

  // 梨Portal 導線（セージグリーン基調の主回遊ボタン・他補助ボタンと階層分離）
  const portalBtn = el('button', {
    className:
      'nashi-btn-transition inline-flex items-center gap-1.5 rounded-xl bg-nashi-100 hover:bg-nashi-200 border border-nashi-300 px-3 py-2 text-xs font-black text-nashi-800 shadow-sm active:scale-[0.98]',
    attrs: { type: 'button', title: '梨Portal（他コンテンツ切替・レベル確認）へ移動' },
    children: [makePortalIcon(), el('span', { text: '梨Portal' })],
  });
  portalBtn.addEventListener('click', params.onOpenPortal);

  const mobilePortalBtn = el('button', {
    className:
      'nashi-btn-transition nashi-touch-target shrink-0 whitespace-nowrap inline-flex items-center justify-center gap-1 rounded-xl bg-nashi-100 hover:bg-nashi-200 border border-nashi-300 px-2.5 text-xs font-black text-nashi-800 active:scale-[0.98]',
    attrs: { type: 'button', title: '梨Portalへ移動', 'aria-label': '梨Portalへ移動' },
    children: [makePortalIcon(), el('span', { text: 'Portal' })],
  });
  mobilePortalBtn.addEventListener('click', params.onOpenPortal);

  const themeBtn = el('button', {
    className:
      'nashi-btn-transition inline-flex items-center justify-center gap-1 rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-3 py-2 text-xs font-bold text-beige-900',
    text: params.theme === 'dark' ? '☀️ ライト' : '🌙 ダーク',
    attrs: { type: 'button', title: 'ライト／ダーク表示切替' },
  });
  themeBtn.addEventListener('click', params.onToggleTheme);

  const mobileThemeBtn = el('button', {
    className:
      'nashi-btn-transition nashi-touch-target shrink-0 inline-flex items-center justify-center rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-2 text-sm font-bold text-beige-900',
    text: params.theme === 'dark' ? '☀️' : '🌙',
    attrs: {
      type: 'button',
      title: 'テーマ切り替え',
      'aria-label': params.theme === 'dark' ? 'ライトモードに切り替え' : 'ダークモードに切り替え',
    },
  });
  mobileThemeBtn.addEventListener('click', params.onToggleTheme);

  const changelogBtn = el('button', {
    className:
      'nashi-btn-transition relative inline-flex items-center gap-1.5 rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-3 py-2 text-xs font-bold text-beige-900',
    attrs: { type: 'button' },
    children: [
      el('span', { text: '更新履歴' }),
      params.hasUnreadChangelog
        ? el('span', {
            className: 'rounded-full bg-nashi-700 text-white px-1.5 py-0.5 text-[10px] font-black leading-none',
            text: 'NEW',
          })
        : null,
    ],
  });
  changelogBtn.addEventListener('click', params.onOpenChangelog);

  const archiveBtn = el('button', {
    className:
      'nashi-btn-transition inline-flex items-center gap-1.5 rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-3 py-2 text-xs font-bold text-beige-900',
    attrs: { type: 'button' },
    children: [makeArchiveIcon(), el('span', { text: 'アーカイブ' })],
  });
  archiveBtn.addEventListener('click', params.onOpenArchive);

  const refreshBtn = el('button', {
    className:
      'nashi-btn-transition inline-flex items-center gap-1.5 rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-3 py-2 text-xs font-bold text-beige-900',
    attrs: { type: 'button', title: '最新の投稿を再読み込み' },
    children: [makeRefreshIcon(), el('span', { text: '更新' })],
  });
  refreshBtn.addEventListener('click', params.onRefresh);

  const logoutBtn = el('button', {
    className:
      'nashi-btn-transition rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 px-3 py-2 text-xs font-bold text-beige-900',
    text: 'ログアウト',
    attrs: { type: 'button' },
  });
  logoutBtn.addEventListener('click', params.onLogout);

  const mobileMenuBtn = el('button', {
    className:
      'nashi-btn-transition nashi-touch-target relative shrink-0 rounded-xl bg-nashi-700 hover:bg-nashi-600 text-white shadow-sm flex flex-col items-center justify-center gap-[4px] active:scale-95',
    attrs: {
      type: 'button',
      'aria-label': 'メニュー・ランキング・ログを開く',
      title: 'メニュー',
    },
    children: [
      el('span', { className: 'w-4 h-[2px] rounded-full bg-white block' }),
      el('span', { className: 'w-4 h-[2px] rounded-full bg-white block' }),
      el('span', { className: 'w-4 h-[2px] rounded-full bg-white block' }),
      params.hasUnreadChangelog
        ? el('span', {
            className:
              'absolute -top-1 -right-1 rounded-full bg-nashi-400 text-[#123820] border border-beige-50 px-1 text-[9px] font-black leading-tight',
            text: 'NEW',
          })
        : null,
    ],
  });
  mobileMenuBtn.addEventListener('click', params.onOpenMobileDrawer);

  // 同期ステータス Popover（PCヘッダー用・ネイティブ Popover API + フォールバック）
  const syncStatusBtn = el('button', {
    className:
      'nashi-btn-transition hidden sm:inline-flex items-center gap-1.5 min-h-[32px] rounded-full bg-beige-150 hover:bg-beige-200 border border-beige-300 px-2.5 py-1 text-[11px] font-bold text-beige-800 shrink-0',
    attrs: {
      type: 'button',
      'aria-label': params.realtimeConnected
        ? 'リアルタイム同期中（詳細を表示）'
        : 'バックグラウンド自動同期有効（詳細を表示）',
    },
    children: [
      el('span', {
        className: `w-2 h-2 rounded-full ${
          params.realtimeConnected ? 'bg-nashi-500' : 'bg-beige-400'
        }`,
        attrs: { 'aria-hidden': 'true' },
      }),
      el('span', {
        text: params.realtimeConnected ? '同期中' : '自動更新',
      }),
    ],
  });

  const syncPopover = el('div', {
    children: [
      el('p', {
        className: 'text-xs font-black text-nashi-800 mb-1',
        text: params.realtimeConnected ? 'リアルタイム同期が有効です' : '自動バックグラウンド同期が有効です',
      }),
      el('p', {
        className: 'text-xs text-beige-800 leading-relaxed',
        text: params.realtimeConnected
          ? '他メンバーの新しい投稿を自動でボードに反映します。仮配置中の操作は中断されません。'
          : '通常閲覧時は自動で最新状態を同期します。手動で今すぐ取得したい場合は「更新」を押してください。',
      }),
    ],
  });
  wirePopoverTrigger(syncStatusBtn, syncPopover);

  return el('header', {
    className:
      'shrink-0 bg-beige-50 sm:bg-beige-50/95 sm:backdrop-blur border-b-2 border-beige-300 px-3 sm:px-5 py-2 flex items-center justify-between gap-2 z-30',
    children: [
      el('div', {
        className: 'flex items-center gap-2.5 min-w-0',
        children: [
          logo,
          el('div', {
            className: 'min-w-0 leading-tight',
            children: [
              el('div', {
                className: 'flex items-center gap-1.5 min-w-0',
                children: [
                  el('h1', {
                    className: 'text-base sm:text-lg font-black tracking-tight text-beige-900 whitespace-nowrap truncate',
                    text: '梨LogBoard',
                  }),
                  el('span', {
                    className: 'hidden sm:inline text-[11px] font-bold text-beige-700 tabular-nums shrink-0 whitespace-nowrap',
                    text: DISPLAY_VERSION,
                  }),
                  syncStatusBtn,
                  syncPopover,
                ],
              }),
              el('p', {
                className: 'text-[11px] font-bold text-nashi-700 whitespace-nowrap',
                text: 'by 梨Inc.',
              }),
            ],
          }),
        ],
      }),
      // PC用1行ナビゲーション
      el('nav', {
        className: 'pc-only items-center gap-1.5',
        attrs: { 'aria-label': 'メインナビゲーション' },
        children: [
          portalBtn,
          el('span', {
            className: 'w-px h-5 bg-beige-300 mx-1',
            attrs: { 'aria-hidden': 'true' },
          }),
          refreshBtn,
          archiveBtn,
          changelogBtn,
          themeBtn,
          logoutBtn,
        ],
      }),
      // スマホ用コンパクトバー（390px幅で溢れず各ボタン44pxタップ確保）
      el('div', {
        className: 'mobile-only shrink-0 items-center gap-1.5 whitespace-nowrap',
        children: [
          mobilePortalBtn,
          mobileThemeBtn,
          el('span', {
            className:
              'hidden min-[440px]:inline-flex items-center rounded-full bg-nashi-100 border border-nashi-300 text-nashi-800 px-2 py-1 text-[11px] font-black tabular-nums',
            text: `Lv.${params.me.level}`,
          }),
          mobileMenuBtn,
        ],
      }),
    ],
  });
}
