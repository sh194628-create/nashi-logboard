import type { RankingTab, SidebarTab } from '../../state/store';
import type {
  RankingsPayload,
  RecentLogItem,
  StorageUsageInfo,
  UserProfile,
} from '../../types/models';
import {
  renderStyledDisplayName,
  renderUserAvatar,
  renderUserTitleBadge,
} from '../../utils/avatar';
import { el } from '../../utils/dom';
import { getLevelProgressPercent, getNextLevelThreshold } from '../../utils/level';
import { formatJstDateTime, formatRelativeTime } from '../../utils/time';
import { formatMegabytes } from './StorageAlertBanner';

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
  storageUsage: StorageUsageInfo | null;
  sidebarTab: SidebarTab;
  rankingTab: RankingTab;
  onChangeSidebarTab: (tab: SidebarTab) => void;
  onChangeRankingTab: (tab: RankingTab) => void;
  onOpenRewards?: () => void;
}): HTMLElement {
  const root = el('div', { className: 'flex flex-col gap-3 h-full min-h-0' });

  // 自プロフィール＆レベル進捗カード（アイコン枠・ネーム装飾・称号・報酬カタログ導線付き）
  const progressPct = getLevelProgressPercent(params.me.level, params.me.total_xp);
  const nextXp = getNextLevelThreshold(params.me.level);
  const progressBar = el('div', {
    className: 'h-2 rounded-full bg-gradient-to-r from-nashi-700 to-nashi-400 transition-all',
  });
  progressBar.style.width = `${progressPct}%`;

  const myTitleBadge = renderUserTitleBadge(params.me.equipped_cosmetics, true);

  let rewardsBtn: HTMLElement | null = null;
  if (params.onOpenRewards) {
    const b = el('button', {
      className:
        'nashi-btn-transition mt-2.5 w-full min-h-[40px] rounded-xl bg-nashi-100 hover:bg-nashi-200 border border-nashi-300 py-2 text-xs font-black text-nashi-800',
      text: '🎁 レベル報酬＆着せ替えを開く',
      attrs: { type: 'button' },
    });
    b.addEventListener('click', params.onOpenRewards);
    rewardsBtn = b;
  }

  const profileCard = el('div', {
    className: 'rounded-2xl bg-beige-50 border border-beige-300 p-3.5 shadow-sm',
    children: [
      el('div', {
        className: 'flex items-center justify-between gap-2',
        children: [
          el('div', {
            className: 'flex items-center gap-2.5 min-w-0',
            children: [
              renderUserAvatar(
                params.me.display_name,
                params.me.avatar_url,
                'w-9 h-9 text-sm',
                params.me.equipped_cosmetics,
              ),
              el('div', {
                className: 'min-w-0 flex flex-col gap-0.5',
                children: [
                  el('div', {
                    className: 'flex items-center gap-1 flex-wrap',
                    children: [
                      renderStyledDisplayName(
                        params.me.display_name,
                        params.me.equipped_cosmetics,
                        'text-sm font-black text-beige-900 truncate',
                      ),
                      myTitleBadge,
                    ],
                  }),
                  el('p', {
                    className: 'text-[11px] font-bold text-beige-700',
                    text: `累計 ${params.me.total_login_days}日 / 連続 ${params.me.current_streak}日`,
                  }),
                ],
              }),
            ],
          }),
          el('span', {
            className:
              'shrink-0 rounded-xl bg-nashi-700 text-white px-2.5 py-1 text-xs font-black',
            text: params.me.level >= 100 ? 'Lv.100 MAX' : `Lv.${params.me.level}`,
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
          el('span', {
            text:
              params.me.level >= 100
                ? `累計 ${params.me.total_xp} pt (MAX)`
                : `${params.me.total_xp} / ${nextXp} pt`,
          }),
          el('span', {
            text: `本日XP枠 ${params.me.today_xp_posts}/${params.me.daily_xp_limit}`,
          }),
        ],
      }),
      rewardsBtn,
    ],
  });
  root.appendChild(profileCard);

  // タブ切替（直近ログ / 4種ランキング）
  const makeTabBtn = (tab: SidebarTab, label: string) => {
    const active = params.sidebarTab === tab;
    const btn = el('button', {
      className: active
        ? 'nashi-btn-transition flex-1 min-h-[40px] rounded-xl bg-nashi-700 text-white py-2 text-xs font-black shadow-sm'
        : 'nashi-btn-transition flex-1 min-h-[40px] rounded-xl bg-beige-200 hover:bg-beige-300 text-beige-900 py-2 text-xs font-bold',
      text: label,
      attrs: { type: 'button', role: 'tab', 'aria-selected': active ? 'true' : 'false' },
    });
    btn.addEventListener('click', () => params.onChangeSidebarTab(tab));
    return btn;
  };

  root.appendChild(
    el('div', {
      className: 'flex gap-1.5',
      attrs: { role: 'tablist', 'aria-label': 'サイドバー表示切替' },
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
        const logBadge = renderUserTitleBadge(item.author_cosmetics, true);
        const row = el('div', {
          className: 'rounded-xl bg-white border border-beige-200 px-2.5 py-2 flex items-start gap-2',
          children: [
            renderUserAvatar(
              item.author_name,
              item.author_avatar_url,
              'w-7 h-7 text-xs mt-0.5',
              item.author_cosmetics,
            ),
            el('div', {
              className: 'flex-1 min-w-0 flex flex-col gap-0.5',
              children: [
                el('div', {
                  className: 'flex items-center justify-between gap-1.5',
                  children: [
                    el('div', {
                      className: 'flex items-center gap-1 min-w-0',
                      children: [
                        renderStyledDisplayName(
                          item.author_name,
                          item.author_cosmetics,
                          'text-xs font-black text-beige-900 truncate',
                        ),
                        logBadge,
                      ],
                    }),
                    el('span', {
                      className: 'shrink-0 text-[10px] font-bold text-beige-700',
                      text: formatRelativeTime(item.created_at),
                    }),
                  ],
                }),
                el('span', {
                  className: 'text-[11px] font-bold text-beige-800',
                  text: POST_VERB[item.post_type],
                }),
                item.excerpt
                  ? el('p', {
                      className: 'text-[11px] text-beige-700 truncate',
                      text: `「${item.excerpt}」`,
                    })
                  : null,
              ],
            }),
          ],
        });
        body.appendChild(row);
      }
    }
  } else {
    const subTabs = el('div', {
      className: 'grid grid-cols-2 gap-1.5 mb-1',
      attrs: { role: 'group', 'aria-label': 'ランキング種別切替' },
    });
    for (const t of RANKING_TABS) {
      const active = params.rankingTab === t.id;
      const b = el('button', {
        className: active
          ? 'nashi-btn-transition min-h-[36px] rounded-lg bg-nashi-100 border border-nashi-600 text-nashi-800 py-1.5 text-xs font-black'
          : 'nashi-btn-transition min-h-[36px] rounded-lg bg-beige-150 hover:bg-beige-200 border border-beige-300 text-beige-800 py-1.5 text-xs font-bold',
        text: t.label,
        attrs: { type: 'button', 'aria-pressed': active ? 'true' : 'false' },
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
        const badge = renderUserTitleBadge(entry.equipped_cosmetics, true);
        const updatedStr = entry.updated_at ? formatJstDateTime(entry.updated_at) : '';
        body.appendChild(
          el('div', {
            className: `rounded-xl px-2.5 py-2 border flex items-center justify-between gap-2 ${
              isMe ? 'bg-nashi-50 border-nashi-500' : 'bg-white border-beige-200'
            }`,
            children: [
              el('div', {
                className: 'flex items-center gap-2 min-w-0',
                children: [
                  el('span', {
                    className:
                      'w-5 h-5 shrink-0 rounded-full bg-beige-200 text-beige-900 text-[11px] font-black flex items-center justify-center',
                    text: String(idx + 1),
                  }),
                  renderUserAvatar(
                    entry.display_name,
                    entry.avatar_url,
                    'w-7 h-7 text-xs',
                    entry.equipped_cosmetics,
                  ),
                  el('div', {
                    className: 'min-w-0 flex flex-col gap-0.5',
                    children: [
                      el('div', {
                        className: 'flex items-center gap-1 flex-wrap',
                        children: [
                          renderStyledDisplayName(
                            entry.display_name,
                            entry.equipped_cosmetics,
                            'text-xs font-black text-beige-900 truncate',
                          ),
                          badge,
                        ],
                      }),
                      el('p', {
                        className: 'text-[10px] font-bold text-nashi-600 dark:text-nashi-400',
                        text: `Lv.${entry.level}`,
                      }),
                      updatedStr
                        ? el('p', {
                            className: 'text-[9px] font-bold text-beige-700 tabular-nums',
                            text: `更新 ${updatedStr}`,
                          })
                        : null,
                    ],
                  }),
                ],
              }),
              el('span', {
                className: 'shrink-0 text-xs font-black text-beige-900 tabular-nums',
                text: `${entry.value}${activeMeta.unit}`,
              }),
            ],
          }),
        );
      });
    }
  }

  root.appendChild(body);

  // ストレージ使用状況ミニモニター
  if (params.storageUsage) {
    const u = params.storageUsage;
    const pct = Math.min(100, Math.max(0, u.usage_percent));
    const barTone =
      pct >= 90 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-nashi-500';
    const textTone =
      pct >= 90
        ? 'text-red-600 dark:text-red-400 font-black'
        : pct >= 80
          ? 'text-amber-700 dark:text-amber-300 font-black'
          : 'text-beige-700 font-bold';

    const usageBar = el('div', { className: `h-1.5 rounded-full transition-all ${barTone}` });
    usageBar.style.width = `${pct}%`;

    root.appendChild(
      el('div', {
        className:
          'rounded-xl bg-beige-50 border border-beige-300 px-3 py-2 shrink-0 flex flex-col gap-1',
        children: [
          el('div', {
            className: `flex items-center justify-between text-[10px] ${textTone}`,
            children: [
              el('span', {
                text: pct >= 80 ? '⚠️ サーバー保存容量（残りわずか）' : 'サーバー保存容量',
              }),
              el('span', {
                text: `${formatMegabytes(u.used_bytes)} / ${formatMegabytes(u.limit_bytes)} (${u.usage_percent}%)`,
              }),
            ],
          }),
          el('div', {
            className: 'w-full h-1.5 rounded-full bg-beige-200 overflow-hidden',
            children: [usageBar],
          }),
        ],
      }),
    );
  }

  root.appendChild(
    el('p', {
      className: 'text-[10px] text-beige-700 leading-snug text-center px-1 shrink-0',
      text: '※投稿内容に関する一切の責任は投稿者本人に帰属し、運営（梨Inc.）は一切の責任を負いません。',
    }),
  );
  return root;
}
