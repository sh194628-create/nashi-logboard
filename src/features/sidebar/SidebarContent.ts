import type { RankingTab, SidebarTab } from '../../state/store';
import type { RankingsPayload, RecentLogItem, UserProfile } from '../../types/models';
import { el } from '../../utils/dom';
import { getLevelProgressPercent, getNextLevelThreshold } from '../../utils/level';
import { formatRelativeTime } from '../../utils/time';

const RANKING_TABS: Array<{ id: RankingTab; label: string; unit: string }> = [
  { id: 'total_xp', label: '累計XP', unit: 'pt' },
  { id: 'monthly_xp', label: '月間XP', unit: 'pt' },
  { id: 'total_login_days', label: '累計日数', unit: '日' },
  { id: 'current_streak', label: '連続日数', unit: '日' },
];

const POST_VERB: Record<RecentLogItem['post_type'], string> = {
  text: '付箋を貼りました',
  image: '画像を貼りました',
  draw: '手書きを貼りました',
};

export function renderSidebarContent(params: {
  me: UserProfile;
  recentLogs: RecentLogItem[];
  rankings: RankingsPayload | null;
  sidebarTab: SidebarTab;
  rankingTab: RankingTab;
  onChangeSidebarTab: (tab: SidebarTab) => void;
  onChangeRankingTab: (tab: RankingTab) => void;
}): HTMLElement {
  const root = el('div', { className: 'flex flex-col gap-3 h-full min-h-0' });

  // 自プロフィール＆レベル進捗カード
  const progressPct = getLevelProgressPercent(params.me.level, params.me.total_xp);
  const nextXp = getNextLevelThreshold(params.me.level);
  const progressBar = el('div', {
    className: 'h-2 rounded-full bg-gradient-to-r from-nashi-700 to-nashi-400 transition-all',
  });
  progressBar.style.width = `${progressPct}%`;

  const profileCard = el('div', {
    className: 'rounded-2xl bg-beige-50 border border-beige-300 p-3.5 shadow-sm',
    children: [
      el('div', {
        className: 'flex items-center justify-between gap-2',
        children: [
          el('div', {
            className: 'min-w-0',
            children: [
              el('p', {
                className: 'text-sm font-black text-beige-900 truncate',
                text: params.me.display_name,
              }),
              el('p', {
                className: 'text-[11px] font-bold text-beige-700',
                text: `累計 ${params.me.total_login_days}日 / 連続 ${params.me.current_streak}日`,
              }),
            ],
          }),
          el('span', {
            className:
              'shrink-0 rounded-xl bg-nashi-700 text-white px-2.5 py-1 text-xs font-black',
            text: `Lv.${params.me.level}`,
          }),
        ],
      }),
      el('div', {
        className: 'mt-2.5 w-full h-2 rounded-full bg-beige-200 overflow-hidden',
        children: [progressBar],
      }),
      el('div', {
        className: 'mt-1.5 flex items-center justify-between text-[11px] font-bold text-beige-700',
        children: [
          el('span', { text: `${params.me.total_xp} / ${nextXp} pt` }),
          el('span', {
            text: `本日XP枠 ${params.me.today_xp_posts}/${params.me.daily_xp_limit}`,
          }),
        ],
      }),
    ],
  });
  root.appendChild(profileCard);

  // タブ切替（直近ログ / 4種ランキング）
  const makeTabBtn = (tab: SidebarTab, label: string) => {
    const active = params.sidebarTab === tab;
    const btn = el('button', {
      className: active
        ? 'flex-1 rounded-xl bg-nashi-700 text-white py-2 text-xs font-black transition'
        : 'flex-1 rounded-xl bg-beige-200 text-beige-800 py-2 text-xs font-bold transition',
      text: label,
      attrs: { type: 'button' },
    });
    btn.addEventListener('click', () => params.onChangeSidebarTab(tab));
    return btn;
  };

  root.appendChild(
    el('div', {
      className: 'flex gap-1.5',
      children: [makeTabBtn('logs', '直近ログ'), makeTabBtn('rankings', 'ランキング')],
    }),
  );

  // コンテンツ領域
  const body = el('div', {
    className:
      'flex-1 min-h-0 overflow-y-auto rounded-2xl bg-beige-50 border border-beige-300 p-3 flex flex-col gap-2',
  });

  if (params.sidebarTab === 'logs') {
    if (params.recentLogs.length === 0) {
      body.appendChild(
        el('p', {
          className: 'text-xs text-beige-700 text-center py-6',
          text: 'まだ投稿がありません。最初の1枚を貼ってみましょう！',
        }),
      );
    } else {
      for (const item of params.recentLogs) {
        const row = el('div', {
          className: 'rounded-xl bg-white border border-beige-200 px-3 py-2 flex flex-col gap-0.5',
          children: [
            el('div', {
              className: 'flex items-center justify-between gap-2',
              children: [
                el('span', {
                  className: 'text-xs font-black text-beige-900 truncate',
                  text: `${item.author_name}さんが${POST_VERB[item.post_type]}`,
                }),
                el('span', {
                  className: 'shrink-0 text-[10px] font-bold text-beige-700',
                  text: formatRelativeTime(item.created_at),
                }),
              ],
            }),
            item.excerpt
              ? el('p', {
                  className: 'text-[11px] text-beige-700 truncate',
                  text: `「${item.excerpt}」`,
                })
              : null,
          ],
        });
        body.appendChild(row);
      }
    }
  } else {
    // 4種ランキング切替ピル
    const subTabs = el('div', { className: 'grid grid-cols-2 gap-1.5 mb-1' });
    for (const t of RANKING_TABS) {
      const active = params.rankingTab === t.id;
      const b = el('button', {
        className: active
          ? 'rounded-lg bg-nashi-100 border border-nashi-600 text-nashi-800 py-1 text-[11px] font-black'
          : 'rounded-lg bg-beige-150 border border-beige-300 text-beige-700 py-1 text-[11px] font-bold',
        text: t.label,
        attrs: { type: 'button' },
      });
      b.addEventListener('click', () => params.onChangeRankingTab(t.id));
      subTabs.appendChild(b);
    }
    body.appendChild(subTabs);

    const activeMeta = RANKING_TABS.find((t) => t.id === params.rankingTab)!;
    const rows = params.rankings ? params.rankings[params.rankingTab] : [];

    if (params.rankingTab === 'monthly_xp' && params.rankings?.jst_month) {
      body.appendChild(
        el('p', {
          className: 'text-[10px] font-bold text-beige-700 text-right',
          text: `集計月: ${params.rankings.jst_month}（JST）`,
        }),
      );
    }

    if (rows.length === 0) {
      body.appendChild(
        el('p', {
          className: 'text-xs text-beige-700 text-center py-6',
          text: 'ランキングデータがありません。',
        }),
      );
    } else {
      rows.forEach((entry, idx) => {
        const isMe = entry.user_id === params.me.user_id;
        body.appendChild(
          el('div', {
            className: `rounded-xl px-3 py-2 border flex items-center justify-between gap-2 ${
              isMe ? 'bg-nashi-50 border-nashi-500' : 'bg-white border-beige-200'
            }`,
            children: [
              el('div', {
                className: 'flex items-center gap-2 min-w-0',
                children: [
                  el('span', {
                    className:
                      'w-6 h-6 shrink-0 rounded-full bg-beige-200 text-beige-900 text-xs font-black flex items-center justify-center',
                    text: String(idx + 1),
                  }),
                  el('div', {
                    className: 'min-w-0',
                    children: [
                      el('p', {
                        className: 'text-xs font-black text-beige-900 truncate',
                        text: entry.display_name,
                      }),
                      el('p', {
                        className: 'text-[10px] font-bold text-nashi-600 dark:text-nashi-400',
                        text: `Lv.${entry.level}`,
                      }),
                    ],
                  }),
                ],
              }),
              el('span', {
                className: 'shrink-0 text-xs font-black text-beige-900',
                text: `${entry.value}${activeMeta.unit}`,
              }),
            ],
          }),
        );
      });
    }
  }

  root.appendChild(body);
  root.appendChild(
    el('p', {
      className: 'text-[10px] text-beige-700 leading-snug text-center px-1 shrink-0',
      text: '※投稿内容に関する一切の責任は投稿者本人に帰属し、運営（梨Inc.）は一切の責任を負いません。',
    }),
  );
  return root;
}
