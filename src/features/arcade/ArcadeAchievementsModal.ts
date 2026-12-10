// src/features/arcade/ArcadeAchievementsModal.ts
// 梨Arcade 実績（アチーブメント）一覧モーダル ＆ 解除お祝い通知ヘルパー

import {
  ACHIEVEMENT_CATEGORY_LABELS,
  ARCADE_ACHIEVEMENTS,
  getArcadeAchievementById,
  type AchievementCategory,
  type AchievementRarity,
} from '../../config/arcadeAchievements';
import type { ArcadeAchievementUnlock } from '../../types/models';
import { clearChildren, el } from '../../utils/dom';
import { formatJstDateTime } from '../../utils/time';
import { launchConfetti, showToast } from '../layout/ToastAndConfetti';

function rarityBadgeMeta(rarity: AchievementRarity): { label: string; cls: string } {
  switch (rarity) {
    case 'legendary':
      return {
        label: 'LEGENDARY',
        cls: 'bg-[#422006] border-[#FACC15] text-[#FEF08A]',
      };
    case 'epic':
      return {
        label: 'EPIC',
        cls: 'bg-[#2E1065] border-[#C084FC] text-[#F3E8FF]',
      };
    case 'rare':
      return {
        label: 'RARE',
        cls: 'bg-[#0C4A6E] border-[#38BDF8] text-[#E0F2FE]',
      };
    default:
      return {
        label: 'NORMAL',
        cls: 'bg-[#13291C] border-[#4B8A5C] text-[#C7F99B]',
      };
  }
}

/**
 * 新しく解除された実績ID配列を受け取り、お祝いトースト＆紙吹雪を表示する
 */
export function notifyUnlockedAchievements(ids: readonly string[] | undefined): void {
  if (!ids || ids.length === 0) return;
  const defs = ids
    .map((id) => getArcadeAchievementById(id))
    .filter((d): d is NonNullable<typeof d> => Boolean(d));
  if (defs.length === 0) return;

  launchConfetti();
  if (defs.length === 1) {
    const a = defs[0]!;
    showToast(`🏅 実績解除！ ${a.icon}「${a.title}」`, 'success', 4500);
  } else {
    const names = defs.slice(0, 2).map((a) => `「${a.title}」`).join('・');
    const extra = defs.length > 2 ? ` ほか${defs.length - 2}件` : '';
    showToast(`🏅 実績 ${defs.length}件 解除！ ${names}${extra}`, 'success', 5000);
  }
}

export function openArcadeAchievementsModal(params: {
  myAchievements: readonly ArcadeAchievementUnlock[];
  achievementHolders: Readonly<Record<string, number>>;
}): void {
  const overlay = el('div', {
    className:
      'fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto',
  });
  const close = () => overlay.remove();

  const unlockedMap = new Map<string, string>(
    params.myAchievements.map((u) => [u.achievement_id, u.unlocked_at]),
  );

  let activeCat: AchievementCategory | 'all' = 'all';

  const tabsHost = el('div', { className: 'flex items-center gap-1.5 flex-wrap shrink-0' });
  const listHost = el('div', {
    className: 'flex-1 min-h-0 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2.5 pr-1',
  });

  const unlockedCount = ARCADE_ACHIEVEMENTS.filter((a) => unlockedMap.has(a.id)).length;
  const totalCount = ARCADE_ACHIEVEMENTS.length;
  const pct = totalCount > 0 ? Math.round((unlockedCount / totalCount) * 100) : 0;

  const progressFill = el('div', { className: 'arcade-xp-fill' });
  progressFill.style.width = `${pct}%`;

  const renderBody = () => {
    clearChildren(tabsHost);
    clearChildren(listHost);

    const categories: Array<AchievementCategory | 'all'> = [
      'all',
      'overall',
      'slope_normal',
      'slope_assist',
      'nashipaku',
      'social',
    ];

    for (const cat of categories) {
      const isActive = activeCat === cat;
      const btn = el('button', {
        className: isActive
          ? 'rounded-xl bg-[#2E723C] border border-[#85C850] text-white px-2.5 py-1 text-[11px] font-black'
          : 'rounded-xl bg-[#0D1A12] border border-[#294D35] text-[#B9DEC2] hover:border-[#85C850] px-2.5 py-1 text-[11px] font-bold',
        text: ACHIEVEMENT_CATEGORY_LABELS[cat],
        attrs: { type: 'button' },
      });
      btn.addEventListener('click', () => {
        activeCat = cat;
        renderBody();
      });
      tabsHost.appendChild(btn);
    }

    const filtered = ARCADE_ACHIEVEMENTS.filter(
      (a) => activeCat === 'all' || a.category === activeCat,
    );
    // 解除済みを上に並べて見やすくする
    const sorted = [...filtered].sort((a, b) => {
      const ua = unlockedMap.has(a.id) ? 1 : 0;
      const ub = unlockedMap.has(b.id) ? 1 : 0;
      return ub - ua;
    });

    for (const ach of sorted) {
      const unlockedAt = unlockedMap.get(ach.id) ?? null;
      const isUnlocked = Boolean(unlockedAt);
      const holders = params.achievementHolders[ach.id] ?? 0;
      const rarity = rarityBadgeMeta(ach.rarity);

      listHost.appendChild(
        el('div', {
          className: isUnlocked
            ? 'rounded-2xl bg-[#122B1C] border-2 border-[#85C850]/80 p-3 flex items-start gap-2.5 shadow-sm'
            : 'rounded-2xl bg-[#0A140E] border border-[#1E3828] p-3 flex items-start gap-2.5 opacity-75',
          children: [
            el('div', {
              className: isUnlocked
                ? 'w-11 h-11 shrink-0 rounded-xl bg-[#1C472C] border border-[#85C850] flex items-center justify-center text-xl shadow-inner'
                : 'w-11 h-11 shrink-0 rounded-xl bg-[#122018] border border-[#284534] flex items-center justify-center text-lg grayscale',
              text: isUnlocked ? ach.icon : '🔒',
            }),
            el('div', {
              className: 'min-w-0 flex-1 flex flex-col gap-1',
              children: [
                el('div', {
                  className: 'flex items-center gap-1.5 flex-wrap',
                  children: [
                    el('span', {
                      className: `rounded-full border px-1.5 py-0.2 text-[9px] font-black ${rarity.cls}`,
                      text: rarity.label,
                    }),
                    isUnlocked
                      ? el('span', {
                          className:
                            'rounded-full bg-[#85C850] text-[#07150C] px-1.5 py-0.2 text-[9px] font-black',
                          text: '✓ 解除済',
                        })
                      : null,
                    holders > 0
                      ? el('span', {
                          className: 'text-[10px] font-bold text-[#94C4A1] tabular-nums ml-auto',
                          text: `${holders}人達成`,
                        })
                      : null,
                  ],
                }),
                el('p', {
                  className: isUnlocked
                    ? 'text-xs sm:text-sm font-black text-[#F2FFE9] leading-snug'
                    : 'text-xs sm:text-sm font-black text-[#A7C7B0] leading-snug',
                  text: ach.title,
                }),
                el('p', {
                  className: 'text-[11px] font-medium text-[#B9DEC2] leading-snug',
                  text: ach.description,
                }),
                unlockedAt
                  ? el('p', {
                      className: 'text-[10px] font-bold text-[#F4C95D] tabular-nums mt-0.5',
                      text: `解除日時: ${formatJstDateTime(unlockedAt)}`,
                    })
                  : null,
              ],
            }),
          ],
        }),
      );
    }
  };

  renderBody();

  const closeBtn = el('button', {
    className: 'arcade-nav-btn',
    text: '閉じる',
    attrs: { type: 'button' },
  });
  closeBtn.addEventListener('click', close);

  const dialog = el('div', {
    className:
      'dark-surface-ctx w-full max-w-2xl max-h-[88dvh] rounded-3xl bg-[#09130D] border-2 border-[#3E7B4E] shadow-2xl p-4 sm:p-5 flex flex-col gap-3 my-auto text-[#EAF7EC]',
    children: [
      el('div', {
        className: 'flex items-center justify-between gap-2 shrink-0',
        children: [
          el('div', {
            children: [
              el('h2', {
                className: 'text-base sm:text-lg font-black arcade-neon-sign',
                text: '🏅 梨Arcade 実績コレクション',
              }),
              el('p', {
                className: 'text-[11px] font-bold text-[#9CC5A6] mt-0.5',
                text: `解除済み ${unlockedCount} / ${totalCount}（達成率 ${pct}%）`,
              }),
            ],
          }),
          closeBtn,
        ],
      }),
      el('div', {
        className: 'arcade-xp-track shrink-0',
        children: [progressFill],
      }),
      tabsHost,
      listHost,
    ],
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  overlay.appendChild(dialog);
  document.body.appendChild(overlay);
}
