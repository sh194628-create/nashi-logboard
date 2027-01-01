import { DISPLAY_VERSION } from '../../config/version';
import type { RankingTab, SidebarTab } from '../../state/store';
import type {
  RankingsPayload,
  RecentLogItem,
  StorageUsageInfo,
  UserProfile,
} from '../../types/models';
import { el, svgEl } from '../../utils/dom';
import { createNativeDialog, nextUiId } from '../../utils/modernUi';
import type { ThemeMode } from '../../utils/theme';
import { renderSidebarContent } from '../sidebar/SidebarContent';

function makePortalGridIcon(): SVGSVGElement {
  return svgEl('svg', {
    className: 'w-4 h-4 shrink-0',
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

export function openMobileDrawer(params: {
  me: UserProfile;
  latestVersion: string;
  hasUnreadChangelog: boolean;
  theme: ThemeMode;
  recentLogs: RecentLogItem[];
  rankings: RankingsPayload | null;
  storageUsage: StorageUsageInfo | null;
  sidebarTab: SidebarTab;
  rankingTab: RankingTab;
  onOpenPortal: () => void;
  onOpenRewards?: () => void;
  onToggleTheme: () => ThemeMode;
  onChangeSidebarTab: (tab: SidebarTab) => void;
  onChangeRankingTab: (tab: RankingTab) => void;
  onRefresh: () => void;
  onOpenArchive: () => void;
  onOpenChangelog: () => void;
  onLogout: () => void;
}): { close: () => void } {
  const titleId = nextUiId('drawer-title');
  const dlg = createNativeDialog({
    variant: 'drawer',
    closedby: 'any',
    labelledBy: titleId,
  });

  const close = () => dlg.close('dismiss');

  const closeBtn = el('button', {
    className:
      'nashi-btn-transition nashi-touch-target inline-flex items-center justify-center rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 px-3 text-xs font-bold text-beige-900',
    text: '✕ 閉じる',
    attrs: { type: 'button', 'aria-label': 'メニューを閉じる' },
  });
  closeBtn.addEventListener('click', close);

  const portalBtn = el('button', {
    className:
      'nashi-btn-transition col-span-2 min-h-[44px] rounded-2xl bg-nashi-100 hover:bg-nashi-200 border-2 border-nashi-300 px-3.5 py-2.5 text-xs font-black text-nashi-800 flex items-center justify-between gap-2 text-left',
    attrs: { type: 'button' },
    children: [
      el('span', {
        className: 'inline-flex items-center gap-2',
        children: [makePortalGridIcon(), el('span', { text: '梨Portalへ戻る（他コンテンツへ）' })],
      }),
      el('span', { className: 'text-sm leading-none', text: '→', attrs: { 'aria-hidden': 'true' } }),
    ],
  });
  portalBtn.addEventListener('click', () => {
    close();
    params.onOpenPortal();
  });

  const makeActionBtn = (
    label: string,
    onClick: () => void,
    options?: { badge?: string },
  ) => {
    const b = el('button', {
      className:
        'nashi-btn-transition min-h-[44px] rounded-xl bg-beige-50 hover:bg-beige-200 border border-beige-300 px-3 py-2 text-xs font-bold text-beige-900 flex items-center justify-center gap-1.5',
      attrs: { type: 'button' },
      children: [
        el('span', { text: label }),
        options?.badge
          ? el('span', {
              className: 'rounded-full bg-nashi-700 text-white px-1.5 py-0.5 text-[10px] font-black leading-none',
              text: options.badge,
            })
          : null,
      ],
    });
    b.addEventListener('click', () => {
      close();
      onClick();
    });
    return b;
  };

  let curTheme = params.theme;
  const themeBtn = el('button', {
    className:
      'nashi-btn-transition col-span-2 min-h-[44px] rounded-xl bg-beige-50 hover:bg-beige-200 border border-beige-300 px-3 py-2 text-xs font-bold text-beige-900',
    text: curTheme === 'dark' ? '☀️ ライトモードに切り替える' : '🌙 ダークモードに切り替える',
    attrs: { type: 'button' },
  });
  themeBtn.addEventListener('click', () => {
    curTheme = params.onToggleTheme();
    themeBtn.textContent =
      curTheme === 'dark' ? '☀️ ライトモードに切り替える' : '🌙 ダークモードに切り替える';
  });

  let currentSidebarTab = params.sidebarTab;
  let currentRankingTab = params.rankingTab;
  const contentHost = el('div', {
    className: 'nashi-drawer-sidebar flex-1 min-h-0 flex flex-col',
  });

  const rerenderSidebar = () => {
    while (contentHost.firstChild) contentHost.removeChild(contentHost.firstChild);
    contentHost.appendChild(
      renderSidebarContent({
        me: params.me,
        recentLogs: params.recentLogs,
        rankings: params.rankings,
        storageUsage: params.storageUsage,
        sidebarTab: currentSidebarTab,
        rankingTab: currentRankingTab,
        onChangeSidebarTab: (t) => {
          currentSidebarTab = t;
          params.onChangeSidebarTab(t);
          rerenderSidebar();
        },
        onChangeRankingTab: (t) => {
          currentRankingTab = t;
          params.onChangeRankingTab(t);
          rerenderSidebar();
        },
        onOpenRewards: params.onOpenRewards
          ? () => {
              close();
              params.onOpenRewards?.();
            }
          : undefined,
      }),
    );
  };
  rerenderSidebar();

  const sheet = el('div', {
    className:
      'w-full h-full bg-beige-100 border-l-2 border-beige-300 p-4 flex flex-col gap-3.5 shadow-board overflow-hidden',
    children: [
      el('div', {
        className: 'flex items-center justify-between gap-2 pb-2 border-b border-beige-300 shrink-0',
        children: [
          el('div', {
            className: 'flex items-baseline gap-2',
            children: [
              el('h2', {
                className: 'text-base font-black text-beige-900',
                text: 'メニュー',
                attrs: { id: titleId },
              }),
              el('span', {
                className: 'text-xs font-bold text-beige-700 tabular-nums',
                text: DISPLAY_VERSION,
              }),
            ],
          }),
          closeBtn,
        ],
      }),
      el('nav', {
        className: 'grid grid-cols-2 gap-2 shrink-0',
        attrs: { 'aria-label': 'モバイルメニュー操作' },
        children: [
          portalBtn,
          makeActionBtn('アーカイブ', params.onOpenArchive),
          makeActionBtn('更新履歴', params.onOpenChangelog, {
            badge: params.hasUnreadChangelog ? 'NEW' : undefined,
          }),
          makeActionBtn('最新に更新', params.onRefresh),
          makeActionBtn('ログアウト', params.onLogout),
          themeBtn,
        ],
      }),
      contentHost,
    ],
  });

  dlg.dialog.appendChild(sheet);
  dlg.show();

  return { close };
}
