import type { RankingTab, SidebarTab } from '../../state/store';
import type {
  RankingsPayload,
  RecentLogItem,
  StorageUsageInfo,
  UserProfile,
} from '../../types/models';
import { el } from '../../utils/dom';
import type { ThemeMode } from '../../utils/theme';
import { renderSidebarContent } from '../sidebar/SidebarContent';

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
  onToggleTheme: () => ThemeMode;
  onChangeSidebarTab: (tab: SidebarTab) => void;
  onChangeRankingTab: (tab: RankingTab) => void;
  onRefresh: () => void;
  onOpenArchive: () => void;
  onOpenChangelog: () => void;
  onLogout: () => void;
}): { close: () => void } {
  const overlay = el('div', {
    className: 'fixed inset-0 z-50 bg-black/55 flex justify-end',
  });
  const close = () => overlay.remove();

  const closeBtn = el('button', {
    className: 'rounded-xl bg-beige-200 px-3 py-1.5 text-xs font-bold text-beige-900',
    text: '閉じる',
    attrs: { type: 'button' },
  });
  closeBtn.addEventListener('click', close);

  const makeActionBtn = (label: string, onClick: () => void, badge?: string) => {
    const b = el('button', {
      className:
        'rounded-xl bg-beige-50 border border-beige-300 px-3 py-2 text-xs font-black text-beige-900 flex items-center justify-center gap-1.5',
      attrs: { type: 'button' },
      children: [
        el('span', { text: label }),
        badge
          ? el('span', {
              className: 'rounded-full bg-nashi-600 text-white px-1.5 text-[9px] font-black',
              text: badge,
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
      'col-span-2 rounded-xl bg-beige-50 border border-beige-300 px-3 py-2 text-xs font-black text-beige-900',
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
  const contentHost = el('div', { className: 'flex-1 min-h-0 flex flex-col' });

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
      }),
    );
  };
  rerenderSidebar();

  const sheet = el('aside', {
    className:
      'w-[88vw] max-w-sm h-full bg-beige-100 border-l-2 border-beige-300 p-4 flex flex-col gap-3 shadow-board',
    children: [
      el('div', {
        className: 'flex items-center justify-between',
        children: [
          el('div', {
            className: 'flex items-baseline gap-2',
            children: [
              el('h2', { className: 'text-base font-black text-beige-900', text: 'メニュー' }),
              el('span', { className: 'text-[11px] font-bold text-beige-700', text: params.latestVersion }),
            ],
          }),
          closeBtn,
        ],
      }),
      el('div', {
        className: 'grid grid-cols-2 gap-2 shrink-0',
        children: [
          makeActionBtn('アーカイブ', params.onOpenArchive),
          makeActionBtn(
            '更新履歴',
            params.onOpenChangelog,
            params.hasUnreadChangelog ? 'NEW' : undefined,
          ),
          makeActionBtn('最新に更新', params.onRefresh),
          makeActionBtn('ログアウト', params.onLogout),
          themeBtn,
        ],
      }),
      contentHost,
    ],
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  overlay.appendChild(sheet);
  document.body.appendChild(overlay);

  return { close };
}
