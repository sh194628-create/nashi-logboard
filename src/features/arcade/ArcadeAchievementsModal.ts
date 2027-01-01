// src/features/arcade/ArcadeAchievementsModal.ts
// 梨Arcade 実績（アチーブメント）一覧モーダル ＆ 解除演出（お祝いモーダル・スライドイントロフィー通知・ファンファーレ）

import {
  ACHIEVEMENT_CATEGORY_LABELS,
  ARCADE_ACHIEVEMENTS,
  getArcadeAchievementById,
  type AchievementCategory,
  type AchievementRarity,
  type ArcadeAchievementDef,
} from '../../config/arcadeAchievements';
import type { ArcadeAchievementUnlock } from '../../types/models';
import { clearChildren, el } from '../../utils/dom';
import { createNativeDialog, nextUiId, runViewTransition } from '../../utils/modernUi';
import { formatJstDateTime } from '../../utils/time';
import { launchConfetti } from '../layout/ToastAndConfetti';

const RARITY_WEIGHT: Record<AchievementRarity, number> = {
  common: 1,
  rare: 2,
  epic: 3,
  legendary: 4,
};

function rarityBadgeMeta(rarity: AchievementRarity): {
  label: string;
  cls: string;
  dialogBorder: string;
  dialogGlow: string;
  iconBoxCls: string;
  ringColor: string;
  titleColor: string;
} {
  switch (rarity) {
    case 'legendary':
      return {
        label: 'LEGENDARY',
        cls: 'bg-[#422006] border-[#FACC15] text-[#FEF08A]',
        dialogBorder: 'border-[#FACC15]',
        dialogGlow:
          '0 24px 60px rgba(0,0,0,0.88), 0 0 42px rgba(250, 204, 21, 0.42), inset 0 0 28px rgba(250, 204, 21, 0.12)',
        iconBoxCls: 'bg-gradient-to-br from-[#713F12] to-[#422006] border-[#FACC15]',
        ringColor: '#FACC15',
        titleColor: 'text-[#FEF08A]',
      };
    case 'epic':
      return {
        label: 'EPIC',
        cls: 'bg-[#2E1065] border-[#C084FC] text-[#F3E8FF]',
        dialogBorder: 'border-[#C084FC]',
        dialogGlow:
          '0 24px 60px rgba(0,0,0,0.88), 0 0 38px rgba(192, 132, 252, 0.38), inset 0 0 24px rgba(192, 132, 252, 0.12)',
        iconBoxCls: 'bg-gradient-to-br from-[#4C1D95] to-[#2E1065] border-[#C084FC]',
        ringColor: '#C084FC',
        titleColor: 'text-[#F3E8FF]',
      };
    case 'rare':
      return {
        label: 'RARE',
        cls: 'bg-[#0C4A6E] border-[#38BDF8] text-[#E0F2FE]',
        dialogBorder: 'border-[#38BDF8]',
        dialogGlow:
          '0 24px 56px rgba(0,0,0,0.86), 0 0 34px rgba(56, 189, 248, 0.34), inset 0 0 20px rgba(56, 189, 248, 0.10)',
        iconBoxCls: 'bg-gradient-to-br from-[#075985] to-[#0C4A6E] border-[#38BDF8]',
        ringColor: '#38BDF8',
        titleColor: 'text-[#E0F2FE]',
      };
    default:
      return {
        label: 'NORMAL',
        cls: 'bg-[#13291C] border-[#4B8A5C] text-[#C7F99B]',
        dialogBorder: 'border-[#85C850]',
        dialogGlow:
          '0 24px 52px rgba(0,0,0,0.85), 0 0 30px rgba(133, 200, 80, 0.32), inset 0 0 18px rgba(133, 200, 80, 0.10)',
        iconBoxCls: 'bg-gradient-to-br from-[#1F5632] to-[#13291C] border-[#85C850]',
        ringColor: '#85C850',
        titleColor: 'text-[#E8FFAE]',
      };
  }
}

/**
 * Web Audio でレア度に応じた実績解除ファンファーレを再生する（外部音声アセット不要・自動解放）
 */
function playAchievementFanfare(rarity: AchievementRarity): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const now = ctx.currentTime + 0.02;
    const notes: Array<{ freq: number; at: number; dur: number; type: OscillatorType; gain: number }> =
      rarity === 'legendary'
        ? [
            { freq: 523.25, at: 0.0, dur: 0.16, type: 'triangle', gain: 0.14 }, // C5
            { freq: 659.25, at: 0.09, dur: 0.16, type: 'triangle', gain: 0.14 }, // E5
            { freq: 783.99, at: 0.18, dur: 0.18, type: 'triangle', gain: 0.15 }, // G5
            { freq: 1046.5, at: 0.28, dur: 0.45, type: 'triangle', gain: 0.18 }, // C6
            { freq: 1318.5, at: 0.36, dur: 0.52, type: 'sine', gain: 0.13 }, // E6
            { freq: 1567.98, at: 0.44, dur: 0.62, type: 'sine', gain: 0.14 }, // G6
          ]
        : rarity === 'epic'
          ? [
              { freq: 587.33, at: 0.0, dur: 0.15, type: 'triangle', gain: 0.13 }, // D5
              { freq: 739.99, at: 0.09, dur: 0.15, type: 'triangle', gain: 0.13 }, // F#5
              { freq: 880.0, at: 0.18, dur: 0.18, type: 'triangle', gain: 0.14 }, // A5
              { freq: 1174.66, at: 0.28, dur: 0.5, type: 'sine', gain: 0.16 }, // D6
            ]
          : [
              { freq: 523.25, at: 0.0, dur: 0.13, type: 'triangle', gain: 0.12 }, // C5
              { freq: 659.25, at: 0.09, dur: 0.14, type: 'triangle', gain: 0.12 }, // E5
              { freq: 783.99, at: 0.18, dur: 0.16, type: 'triangle', gain: 0.13 }, // G5
              { freq: 1046.5, at: 0.27, dur: 0.38, type: 'sine', gain: 0.14 }, // C6
            ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = n.type;
      osc.frequency.setValueAtTime(n.freq, now + n.at);
      g.gain.setValueAtTime(0.0001, now + n.at);
      g.gain.linearRampToValueAtTime(n.gain, now + n.at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + n.at + n.dur);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + n.at);
      osc.stop(now + n.at + n.dur + 0.04);
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 1500);
  } catch {
    // Audio再生不可環境では無音のまま演出のみ表示
  }
}

function resolveHighestRarity(defs: readonly ArcadeAchievementDef[]): AchievementRarity {
  let top: AchievementRarity = 'common';
  for (const d of defs) {
    if (RARITY_WEIGHT[d.rarity] > RARITY_WEIGHT[top]) {
      top = d.rarity;
    }
  }
  return top;
}

/**
 * 観戦時などプレイを遮りたくない場面向け：画面上部からスライドインするトロフィー解除バナー
 */
function showAchievementSlideBanner(defs: readonly ArcadeAchievementDef[]): void {
  const topRarity = resolveHighestRarity(defs);
  const style = rarityBadgeMeta(topRarity);
  const first = defs[0]!;

  const banner = el('div', {
    className: `arcade-ach-banner dark-surface-ctx rounded-2xl bg-[#08130D]/95 border-2 ${style.dialogBorder} px-3.5 py-3 flex items-center gap-3 cursor-pointer text-[#EAF7EC]`,
    attrs: { role: 'status', 'aria-live': 'polite', title: 'タップして閉じる' },
  });
  banner.style.boxShadow = style.dialogGlow;

  const ring = el('span', { className: 'arcade-ach-ring' });
  ring.style.color = style.ringColor;

  const iconBox = el('div', {
    className: `relative w-11 h-11 shrink-0 rounded-xl border-2 ${style.iconBoxCls} flex items-center justify-center text-xl`,
    children: [el('span', { text: first.icon }), ring],
  });

  const subText =
    defs.length === 1
      ? first.description
      : `${first.title} ほか計 ${defs.length}件 の実績を解除しました！`;

  banner.appendChild(iconBox);
  banner.appendChild(
    el('div', {
      className: 'min-w-0 flex-1 flex flex-col gap-0.5',
      children: [
        el('div', {
          className: 'flex items-center gap-1.5 flex-wrap',
          children: [
            el('span', {
              className: 'text-[10px] font-black tracking-widest text-[#F4C95D]',
              text: '🏆 ACHIEVEMENT UNLOCKED!',
            }),
            el('span', {
              className: `rounded-full border px-1.5 py-0.2 text-[9px] font-black ${style.cls}`,
              text: style.label,
            }),
          ],
        }),
        el('p', {
          className: `text-sm font-black leading-snug truncate ${style.titleColor}`,
          text: defs.length === 1 ? first.title : `実績 ${defs.length}件 同時解除！`,
        }),
        el('p', {
          className: 'text-[11px] font-bold text-[#B9DEC2] leading-snug line-clamp-2',
          text: subText,
        }),
      ],
    }),
  );

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    banner.classList.add('is-leaving');
    window.setTimeout(() => banner.remove(), 250);
  };

  banner.addEventListener('click', dismiss);
  document.body.appendChild(banner);
  window.setTimeout(dismiss, 5500);
}

/**
 * ゲーム終了時向け：華やかなトロフィー解除お祝いモーダル（複数同時解除もカード一覧で演出）
 */
function showAchievementCelebrationModal(defs: readonly ArcadeAchievementDef[]): void {
  const topRarity = resolveHighestRarity(defs);
  const topStyle = rarityBadgeMeta(topRarity);
  const first = defs[0]!;

  const titleId = nextUiId('arcade-ach-celebration-title');
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      dlg.close('dismiss');
    }
  };
  const dlg = createNativeDialog({
    className: 'max-w-md',
    closedby: 'any',
    labelledBy: titleId,
    onClose: () => {
      window.removeEventListener('keydown', onKey, true);
    },
  });
  const close = () => dlg.close('dismiss');
  window.addEventListener('keydown', onKey, true);

  const ring = el('span', { className: 'arcade-ach-ring' });
  ring.style.color = topStyle.ringColor;

  const emblem = el('div', {
    className: `relative self-center w-16 h-16 rounded-2xl border-2 ${topStyle.iconBoxCls} flex items-center justify-center text-3xl shadow-xl`,
    children: [el('span', { text: defs.length === 1 ? first.icon : '🏆' }), ring],
  });

  const cardsWrap = el('div', {
    className: 'flex flex-col gap-2 max-h-[42dvh] overflow-y-auto pr-0.5 text-left',
  });

  defs.forEach((ach, idx) => {
    const r = rarityBadgeMeta(ach.rarity);
    const card = el('div', {
      className: `arcade-ach-card-enter rounded-2xl bg-[#0D1E15]/95 border-2 ${r.dialogBorder} p-3 flex items-center gap-3`,
      children: [
        el('div', {
          className: `w-11 h-11 shrink-0 rounded-xl border ${r.iconBoxCls} flex items-center justify-center text-xl`,
          text: ach.icon,
        }),
        el('div', {
          className: 'min-w-0 flex-1 flex flex-col gap-0.5',
          children: [
            el('div', {
              className: 'flex items-center gap-1.5 flex-wrap',
              children: [
                el('span', {
                  className: `rounded-full border px-1.5 py-0.2 text-[9px] font-black ${r.cls}`,
                  text: r.label,
                }),
                el('span', {
                  className:
                    'rounded-full bg-[#85C850] text-[#07150C] px-1.5 py-0.2 text-[9px] font-black',
                  text: 'NEW UNLOCK',
                }),
              ],
            }),
            el('p', {
              className: `text-sm font-black leading-snug ${r.titleColor}`,
              text: ach.title,
            }),
            el('p', {
              className: 'text-[11px] font-bold text-[#B9DEC2] leading-snug',
              text: ach.description,
            }),
          ],
        }),
      ],
    });
    card.style.animationDelay = `${110 + idx * 110}ms`;
    cardsWrap.appendChild(card);
  });

  const okBtn = el('button', {
    className: 'arcade-play-btn min-h-[44px] text-sm py-2.5',
    text: '🎉 受け取る（閉じる）',
    attrs: { type: 'button', autofocus: '' },
  });
  okBtn.addEventListener('click', close);

  const panel = el('div', {
    className: `arcade-ach-dialog dark-surface-ctx w-full rounded-3xl bg-gradient-to-b from-[#102218] to-[#07110C] border-2 ${topStyle.dialogBorder} p-5 flex flex-col gap-3.5 text-center text-[#EAF7EC]`,
    children: [
      el('div', {
        className: 'flex flex-col items-center gap-1.5',
        children: [
          el('span', {
            className: 'text-[11px] font-black tracking-[0.18em] text-[#F4C95D]',
            text: '🏆 ACHIEVEMENT UNLOCKED!',
          }),
          emblem,
          el('h2', {
            className: `text-xl font-black mt-1 ${topStyle.titleColor}`,
            text:
              defs.length === 1
                ? '実績を解除しました！'
                : `実績 ${defs.length}件 を同時解除！`,
            attrs: { id: titleId },
          }),
          el('p', {
            className: 'text-[11px] font-bold text-[#9CC5A6]',
            text: '梨Arcade 実績コレクションに刻まれました',
          }),
        ],
      }),
      cardsWrap,
      okBtn,
    ],
  });
  panel.style.boxShadow = topStyle.dialogGlow;

  dlg.dialog.appendChild(panel);
  dlg.show();
}

/**
 * 新しく解除された実績ID配列を受け取り、解除演出（モーダルorスライドインバナー）＋ファンファーレ＋紙吹雪を発動する
 */
export function notifyUnlockedAchievements(
  ids: readonly string[] | undefined,
  options?: { variant?: 'celebration' | 'banner' },
): void {
  if (!ids || ids.length === 0) return;
  const defs = ids
    .map((id) => getArcadeAchievementById(id))
    .filter((d): d is NonNullable<typeof d> => Boolean(d));
  if (defs.length === 0) return;

  // レア度が高い順に並べて主役実績を先頭にする
  const sorted = [...defs].sort((a, b) => RARITY_WEIGHT[b.rarity] - RARITY_WEIGHT[a.rarity]);
  const topRarity = sorted[0]!.rarity;

  playAchievementFanfare(topRarity);
  launchConfetti();
  if (topRarity === 'legendary' || topRarity === 'epic') {
    window.setTimeout(() => launchConfetti(), 360);
  }

  if (options?.variant === 'banner') {
    showAchievementSlideBanner(sorted);
  } else {
    showAchievementCelebrationModal(sorted);
  }
}

/**
 * ゲーム終了リザルト欄へ埋め込む「今回解除した実績」インラインバッジ群を生成する
 */
export function renderInlineUnlockedAchievements(
  ids: readonly string[] | undefined,
): HTMLElement | null {
  if (!ids || ids.length === 0) return null;
  const defs = ids
    .map((id) => getArcadeAchievementById(id))
    .filter((d): d is NonNullable<typeof d> => Boolean(d));
  if (defs.length === 0) return null;

  const sorted = [...defs].sort((a, b) => RARITY_WEIGHT[b.rarity] - RARITY_WEIGHT[a.rarity]);

  return el('div', {
    className:
      'mt-1.5 pt-1.5 border-t border-[#2E5D3F] flex flex-col gap-1 text-left',
    children: [
      el('p', {
        className: 'text-[10px] font-black tracking-wider text-[#F4C95D]',
        text: `🏅 今回解除した実績（${sorted.length}件）`,
      }),
      el('div', {
        className: 'flex items-center gap-1.5 flex-wrap',
        children: sorted.map((ach) => {
          const r = rarityBadgeMeta(ach.rarity);
          return el('span', {
            className: `inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-black ${r.cls}`,
            text: `${ach.icon} ${ach.title}`,
          });
        }),
      }),
    ],
  });
}

export function openArcadeAchievementsModal(params: {
  myAchievements: readonly ArcadeAchievementUnlock[];
  achievementHolders: Readonly<Record<string, number>>;
}): void {
  const titleId = nextUiId('arcade-ach-list-title');
  const dlg = createNativeDialog({
    className: 'max-w-2xl',
    closedby: 'any',
    labelledBy: titleId,
  });
  const close = () => dlg.close('dismiss');

  const unlockedMap = new Map<string, string>(
    params.myAchievements.map((u) => [u.achievement_id, u.unlocked_at]),
  );

  let activeCat: AchievementCategory | 'all' = 'all';

  const tabsHost = el('div', {
    className: 'flex items-center gap-1.5 flex-wrap shrink-0',
    attrs: { role: 'tablist', 'aria-label': '実績カテゴリ切替' },
  });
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
      'nashipaku_score',
      'nashipaku_time',
      'social',
    ];

    for (const cat of categories) {
      const isActive = activeCat === cat;
      const btn = el('button', {
        className: isActive
          ? 'nashi-btn-transition min-h-[38px] rounded-xl bg-[#2E723C] border border-[#85C850] text-white px-3 py-1.5 text-xs font-black'
          : 'nashi-btn-transition min-h-[38px] rounded-xl bg-[#0D1A12] border border-[#294D35] text-[#B9DEC2] hover:border-[#85C850] px-3 py-1.5 text-xs font-bold',
        text: ACHIEVEMENT_CATEGORY_LABELS[cat],
        attrs: { type: 'button', role: 'tab', 'aria-selected': isActive ? 'true' : 'false' },
      });
      btn.addEventListener('click', () => {
        if (activeCat === cat) return;
        runViewTransition(() => {
          activeCat = cat;
          renderBody();
        }, listHost);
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
    className: 'arcade-nav-btn nashi-touch-target shrink-0',
    text: '✕ 閉じる',
    attrs: { type: 'button', 'aria-label': '実績コレクションを閉じる' },
  });
  closeBtn.addEventListener('click', close);

  const panel = el('div', {
    className:
      'dark-surface-ctx w-full max-h-[88dvh] rounded-3xl bg-[#09130D] border-2 border-[#3E7B4E] shadow-2xl p-4 sm:p-5 flex flex-col gap-3 text-[#EAF7EC] overflow-hidden',
    children: [
      el('div', {
        className: 'flex items-center justify-between gap-2 shrink-0',
        children: [
          el('div', {
            children: [
              el('h2', {
                className: 'text-base sm:text-lg font-black arcade-neon-sign',
                text: '🏅 梨Arcade 実績コレクション',
                attrs: { id: titleId },
              }),
              el('p', {
                className: 'text-xs font-bold text-[#9CC5A6] mt-0.5 tabular-nums',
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

  dlg.dialog.appendChild(panel);
  dlg.show();
}
