// src/features/rewards/RewardsModal.ts
// Lv.1〜100 全段階報酬カタログ＆ワンタップ着せ替えモーダル ＋ レベルアップ解放通知モーダル

import { saveEquippedCosmetics } from '../../api/portalArcadeApi';
import {
  CATEGORY_LABELS,
  CATEGORY_TO_SLOT,
  REWARDS_CONFIG,
  getRewardsUnlockedBetween,
  getUnlockedRewardsCount,
  isRewardUnlocked,
  setCachedCosmetics,
  type EquippedCosmetics,
  type RewardCategory,
  type RewardItem,
  type RewardTrack,
} from '../../config/rewards';
import { renderStyledDisplayName, renderUserAvatar, renderUserTitleBadge } from '../../utils/avatar';
import { clearChildren, el } from '../../utils/dom';
import { createNativeDialog, nextUiId } from '../../utils/modernUi';
import { showToast } from '../layout/ToastAndConfetti';

function rarityBadgeInfo(rarity: RewardItem['rarity']): { label: string; cls: string } {
  switch (rarity) {
    case 'legendary':
      return { label: 'LEGENDARY', cls: 'bg-amber-200 text-amber-950 border-amber-500' };
    case 'epic':
      return { label: 'MILESTONE', cls: 'bg-purple-200 text-purple-950 border-purple-400' };
    case 'rare':
      return { label: 'RARE', cls: 'bg-sky-200 text-sky-950 border-sky-400' };
    default:
      return { label: 'NORMAL', cls: 'bg-beige-200 text-beige-800 border-beige-300' };
  }
}

function renderRewardPreviewSwatch(item: RewardItem, locked: boolean): HTMLElement {
  const box = el('div', {
    className:
      'w-12 h-12 shrink-0 rounded-xl border border-beige-300 flex items-center justify-center overflow-hidden select-none text-xs font-black',
  });

  if (locked) {
    box.classList.add('bg-beige-200/80', 'text-beige-700');
    box.textContent = '🔒';
    return box;
  }

  switch (item.category) {
    case 'title': {
      box.style.background = item.bg || '#E6F4EA';
      box.style.borderColor = item.border || '#85C850';
      box.style.color = item.text || '#1B4D2E';
      box.textContent = '称号';
      break;
    }
    case 'avatar_frame': {
      box.className =
        'w-12 h-12 shrink-0 rounded-full bg-beige-100 flex items-center justify-center text-xs font-black text-beige-900';
      if (item.ringCss) box.style.border = item.ringCss;
      if (item.shadowCss) box.style.boxShadow = item.shadowCss;
      box.textContent = item.crown ? '👑' : '枠';
      break;
    }
    case 'name_style': {
      box.classList.add('bg-beige-100');
      const sample = el('span', { className: 'text-sm font-black', text: '梨名' });
      if (item.isGradient && item.gradientCss) {
        sample.classList.add('styled-user-name--grad');
        sample.style.setProperty('--ns-grad-light', item.gradientCss);
        sample.style.setProperty('--ns-grad-dark', item.darkGradientCss || item.gradientCss);
      } else if (item.colorCss) {
        sample.classList.add('styled-user-name--solid');
        sample.style.setProperty('--ns-color-light', item.colorCss);
        sample.style.setProperty('--ns-color-dark', item.darkColorCss || item.colorCss);
      }
      box.appendChild(sample);
      break;
    }
    case 'sticky': {
      box.style.backgroundColor = item.bg || '#FFFDF5';
      box.style.border = `2.5px solid ${item.border || '#D8C7A8'}`;
      box.style.color = item.text || '#2D2820';
      box.textContent = 'メモ';
      break;
    }
    case 'photo_frame': {
      box.style.backgroundColor = item.frameBg || '#FFFFFF';
      box.style.border = `3px solid ${item.frameBorder || '#C8A24A'}`;
      box.textContent = '📷';
      break;
    }
    case 'pen': {
      const dot = el('span', { className: 'w-7 h-7 rounded-full border border-black/10' });
      dot.style.background =
        item.isGradient && item.gradientStops
          ? `linear-gradient(135deg, ${item.gradientStops.join(', ')})`
          : item.color || '#1B4D2E';
      box.classList.add('bg-white');
      box.appendChild(dot);
      break;
    }
    case 'tamakoro_skin':
    case 'tamakoro_trail': {
      box.style.backgroundColor = '#07120C';
      const ball = el('span', { className: 'w-7 h-7 rounded-full inline-block' });
      const c1 = item.coreColor || item.trailColor || '#85C850';
      const c2 = item.wireColor || item.secondaryColor || '#E8FFAE';
      ball.style.background = item.rainbow
        ? 'linear-gradient(135deg,#F43F5E,#FACC15,#4ADE80,#38BDF8)'
        : `radial-gradient(circle at 35% 30%, ${c2}, ${c1})`;
      box.appendChild(ball);
      break;
    }
    case 'nashipaku_skin': {
      box.style.backgroundColor = '#09150E';
      const pac = el('span', {
        className: 'w-7 h-7 rounded-full inline-flex items-center justify-center text-[10px]',
        text: item.accessory === 'crown' || item.accessory === 'rainbow_crown' ? '👑' : '😮',
      });
      pac.style.backgroundColor = item.bodyColor || '#A3E635';
      box.appendChild(pac);
      break;
    }
    case 'nashipaku_maze': {
      box.style.backgroundColor = item.bgColor || '#050C08';
      box.style.border = `3px solid ${item.wallStroke || '#85C850'}`;
      box.style.color = item.powerColor || '#FACC15';
      box.textContent = '迷路';
      break;
    }
    case 'icchi_card': {
      box.style.backgroundColor = item.cardBg || '#0E2418';
      box.style.border = `2px solid ${item.cardBorder || '#4ADE80'}`;
      box.style.color = item.headerText || '#DCFCE7';
      box.textContent = '回答';
      break;
    }
    case 'icchi_effect': {
      box.style.backgroundColor = '#141B29';
      box.style.color = '#FDE047';
      box.textContent = '🎉';
      break;
    }
    case 'portal_theme':
    default: {
      if (item.previewBg) {
        box.style.background = item.previewBg;
        box.style.color = item.previewAccent || '#FFFFFF';
        box.style.borderColor = 'rgba(255,255,255,0.45)';
        box.classList.add('text-lg', 'shadow-inner');
        box.textContent = item.previewIcon || '🎨';
      } else {
        box.classList.add('bg-nashi-100', 'text-nashi-800');
        box.textContent = '🎨';
      }
      break;
    }
  }

  return box;
}

export function openRewardsModal(params: {
  displayName: string;
  avatarUrl: string | null | undefined;
  logboardLevel: number;
  logboardXp: number;
  arcadeLevel: number;
  arcadeXp: number;
  equippedCosmetics: EquippedCosmetics;
  initialTrack?: RewardTrack;
  onCosmeticsUpdated: (next: EquippedCosmetics) => void;
}): void {
  const titleId = nextUiId('rewards-modal-title');
  const dlg = createNativeDialog({
    className: 'max-w-3xl',
    closedby: 'any',
    labelledBy: titleId,
  });
  const close = () => dlg.close('dismiss');

  let currentEquipped: EquippedCosmetics = { ...params.equippedCosmetics };
  let activeTab: 'logboard' | 'arcade' | 'unlocked' = params.initialTrack ?? 'logboard';
  let categoryFilter: RewardCategory | 'all' = 'all';
  let savingId: string | null = null;

  const previewHost = el('div', {
    className:
      'rounded-2xl bg-beige-100 border border-beige-300 p-3 flex items-center justify-between gap-3 flex-wrap shrink-0',
  });
  const tabsHost = el('div', { className: 'flex items-center gap-1.5 flex-wrap shrink-0' });
  const catHost = el('div', {
    className: 'flex items-center gap-1 overflow-x-auto pb-1 shrink-0',
  });
  const listHost = el('div', {
    className:
      'flex-1 min-h-0 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2.5 pr-1',
  });

  const handleToggleEquip = async (item: RewardItem) => {
    const slotKey = CATEGORY_TO_SLOT[item.category];
    if (!slotKey || savingId) return;

    const alreadyEquipped = currentEquipped[slotKey] === item.id;
    const patchValue = alreadyEquipped ? '' : item.id;
    savingId = item.id;
    renderAll();

    try {
      const res = await saveEquippedCosmetics({ [slotKey]: patchValue });
      currentEquipped = res.equipped_cosmetics;
      setCachedCosmetics(currentEquipped);
      params.onCosmeticsUpdated(currentEquipped);
      showToast(
        alreadyEquipped
          ? `「${item.label}」を外しました。`
          : `「${item.label}」を装備しました！`,
        'success',
        2200,
      );
    } catch {
      showToast(
        '装備の保存に失敗しました（DBマイグレーション未適用または通信エラーの可能性があります）。',
        'error',
      );
    } finally {
      savingId = null;
      renderAll();
    }
  };

  const renderAll = () => {
    // 1. 装着中プレビューバー
    clearChildren(previewHost);
    const counts = getUnlockedRewardsCount(params.logboardLevel, params.arcadeLevel);
    const titleBadge = renderUserTitleBadge(currentEquipped);

    previewHost.appendChild(
      el('div', {
        className: 'flex items-center gap-3 min-w-0',
        children: [
          renderUserAvatar(
            params.displayName,
            params.avatarUrl,
            'w-11 h-11 text-sm',
            currentEquipped,
          ),
          el('div', {
            className: 'min-w-0 flex flex-col gap-0.5',
            children: [
              el('div', {
                className: 'flex items-center gap-1.5 flex-wrap',
                children: [
                  renderStyledDisplayName(
                    params.displayName,
                    currentEquipped,
                    'text-sm sm:text-base font-black text-beige-900 truncate',
                  ),
                  titleBadge,
                ],
              }),
              el('p', {
                className: 'text-[11px] font-bold text-beige-700',
                text: `現在 LogBoard Lv.${params.logboardLevel} ／ Arcade Lv.${params.arcadeLevel} ｜ コレクション解放 ${counts.unlocked} / ${counts.total}`,
              }),
            ],
          }),
        ],
      }),
    );

    // 2. トラック切替タブ
    clearChildren(tabsHost);
    const mainTabs: Array<{ id: typeof activeTab; label: string }> = [
      { id: 'logboard', label: `📌 LogBoard報酬 (Lv.${params.logboardLevel}/100)` },
      { id: 'arcade', label: `🕹️ Arcade報酬 (Lv.${params.arcadeLevel}/100)` },
      { id: 'unlocked', label: `✨ 解放済み (${counts.unlocked})` },
    ];
    for (const t of mainTabs) {
      const active = activeTab === t.id;
      const b = el('button', {
        className: active
          ? 'rounded-xl bg-nashi-700 text-white px-3 py-1.5 text-xs font-black transition'
          : 'rounded-xl bg-beige-200 hover:bg-beige-300 text-beige-900 px-3 py-1.5 text-xs font-bold transition',
        text: t.label,
        attrs: { type: 'button' },
      });
      b.addEventListener('click', () => {
        activeTab = t.id;
        categoryFilter = 'all';
        renderAll();
      });
      tabsHost.appendChild(b);
    }

    // 3. カテゴリ絞り込みピル
    clearChildren(catHost);
    const baseItems = REWARDS_CONFIG.rewards.filter((r) => {
      if (activeTab === 'unlocked') {
        return isRewardUnlocked(r, params.logboardLevel, params.arcadeLevel);
      }
      return r.track === activeTab;
    });
    const presentCategories = Array.from(new Set(baseItems.map((r) => r.category)));

    const makeCatBtn = (cat: RewardCategory | 'all', label: string) => {
      const active = categoryFilter === cat;
      const b = el('button', {
        className: active
          ? 'shrink-0 rounded-full bg-nashi-100 border border-nashi-600 text-nashi-800 px-2.5 py-1 text-[11px] font-black'
          : 'shrink-0 rounded-full bg-white border border-beige-300 text-beige-700 px-2.5 py-1 text-[11px] font-bold',
        text: label,
        attrs: { type: 'button' },
      });
      b.addEventListener('click', () => {
        categoryFilter = cat;
        renderAll();
      });
      return b;
    };

    catHost.appendChild(makeCatBtn('all', 'すべて'));
    for (const cat of presentCategories) {
      catHost.appendChild(makeCatBtn(cat, CATEGORY_LABELS[cat]));
    }

    // 4. 報酬カード一覧
    clearChildren(listHost);
    const filtered = baseItems.filter(
      (r) => categoryFilter === 'all' || r.category === categoryFilter,
    );

    for (const item of filtered) {
      const unlocked = isRewardUnlocked(item, params.logboardLevel, params.arcadeLevel);
      const slotKey = CATEGORY_TO_SLOT[item.category];
      const isEquipped = Boolean(slotKey && currentEquipped[slotKey] === item.id);
      const rarity = rarityBadgeInfo(item.rarity);

      const reqThresholds =
        item.track === 'logboard'
          ? REWARDS_CONFIG.logboardLevelThresholds
          : REWARDS_CONFIG.arcadeLevelThresholds;
      const reqXp = reqThresholds[item.level - 1] ?? 0;
      const curXp = item.track === 'logboard' ? params.logboardXp : params.arcadeXp;
      const remXp = Math.max(0, reqXp - curXp);

      let actionEl: HTMLElement;
      if (!unlocked) {
        actionEl = el('span', {
          className: 'text-[11px] font-bold text-beige-700',
          text: `🔒 ${item.track === 'logboard' ? 'LogBoard' : 'Arcade'} Lv.${item.level}（あと ${remXp} pt）`,
        });
      } else if (slotKey) {
        const btn = el('button', {
          className: isEquipped
            ? 'rounded-lg bg-nashi-700 text-white px-3 py-1 text-xs font-black transition'
            : 'rounded-lg bg-nashi-100 hover:bg-nashi-200 border border-nashi-400 text-nashi-800 px-3 py-1 text-xs font-black transition',
          text:
            savingId === item.id
              ? '保存中...'
              : isEquipped
                ? '✓ 装備中（外す）'
                : '装備する',
          attrs: { type: 'button' },
        });
        if (savingId) btn.disabled = true;
        btn.addEventListener('click', () => void handleToggleEquip(item));
        actionEl = btn;
      } else {
        actionEl = el('span', {
          className: 'text-[11px] font-black text-nashi-700',
          text: '✓ 解放済み（投稿・手書きで使用可能）',
        });
      }

      listHost.appendChild(
        el('div', {
          className: isEquipped
            ? 'rounded-2xl bg-nashi-50 border-2 border-nashi-600 p-3 flex items-center gap-3 shadow-sm'
            : unlocked
              ? 'rounded-2xl bg-white border border-beige-300 p-3 flex items-center gap-3 shadow-sm'
              : 'rounded-2xl bg-beige-100/70 border border-beige-200 p-3 flex items-center gap-3 opacity-80',
          children: [
            renderRewardPreviewSwatch(item, !unlocked),
            el('div', {
              className: 'flex-1 min-w-0 flex flex-col gap-1',
              children: [
                el('div', {
                  className: 'flex items-center gap-1.5 flex-wrap',
                  children: [
                    el('span', {
                      className:
                        'rounded-md bg-beige-200 text-beige-900 px-1.5 py-0.5 text-[10px] font-black',
                      text: `Lv.${item.level}`,
                    }),
                    el('span', {
                      className: `rounded-full border px-1.5 py-0.2 text-[9px] font-black ${rarity.cls}`,
                      text: rarity.label,
                    }),
                    el('span', {
                      className: 'text-[10px] font-bold text-beige-700',
                      text: CATEGORY_LABELS[item.category],
                    }),
                  ],
                }),
                el('p', {
                  className: 'text-xs sm:text-sm font-black text-beige-900 truncate',
                  text: unlocked ? item.label : `？？？ (${CATEGORY_LABELS[item.category]})`,
                }),
                el('div', {
                  className: 'mt-0.5 flex items-center justify-between',
                  children: [actionEl],
                }),
              ],
            }),
          ],
        }),
      );
    }
  };

  const closeBtn = el('button', {
    className:
      'nashi-btn-transition nashi-touch-target inline-flex items-center justify-center rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 px-3 text-xs font-black text-beige-900 shrink-0',
    text: '✕ 閉じる',
    attrs: { type: 'button', 'aria-label': '報酬カタログを閉じる' },
  });
  closeBtn.addEventListener('click', close);

  const panel = el('div', {
    className: 'nashi-modal-panel h-[86dvh]',
    children: [
      el('div', {
        className: 'nashi-modal-header',
        children: [
          el('h2', {
            className: 'text-base sm:text-lg font-black text-beige-900',
            text: '🎁 レベル1〜100 報酬カタログ＆着せ替え',
            attrs: { id: titleId },
          }),
          closeBtn,
        ],
      }),
      el('div', {
        className: 'nashi-modal-body flex flex-col gap-3 overflow-hidden',
        children: [previewHost, tabsHost, catHost, listHost],
      }),
    ],
  });

  dlg.dialog.appendChild(panel);
  dlg.show();
  renderAll();
}

/**
 * レベルアップ時に新しく解放された報酬をお祝い表示し、その場でワンタップ装備できるモーダル
 */
export function openLevelUpRewardsModal(params: {
  track: RewardTrack;
  oldLevel: number;
  newLevel: number;
  equippedCosmetics: EquippedCosmetics;
  onCosmeticsUpdated: (next: EquippedCosmetics) => void;
}): void {
  const unlockedItems = getRewardsUnlockedBetween(
    params.track,
    params.oldLevel,
    params.newLevel,
  );
  if (unlockedItems.length === 0) return;

  const titleId = nextUiId('levelup-modal-title');
  const dlg = createNativeDialog({
    className: 'max-w-md',
    closedby: 'any',
    labelledBy: titleId,
  });
  const close = () => dlg.close('dismiss');

  let currentEquipped = { ...params.equippedCosmetics };
  const cardsBox = el('div', {
    className: 'flex flex-col gap-2 max-h-[52dvh] overflow-y-auto pr-1',
  });

  const renderItems = () => {
    clearChildren(cardsBox);
    for (const item of unlockedItems) {
      const slotKey = CATEGORY_TO_SLOT[item.category];
      const isEq = Boolean(slotKey && currentEquipped[slotKey] === item.id);

      let equipBtn: HTMLElement | null = null;
      if (slotKey) {
        const b = el('button', {
          className: isEq
            ? 'shrink-0 rounded-xl bg-nashi-700 text-white px-3 py-1.5 text-xs font-black'
            : 'shrink-0 rounded-xl bg-amber-300 hover:bg-amber-400 text-amber-950 px-3 py-1.5 text-xs font-black',
          text: isEq ? '✓ 装備済み' : '✨ 今すぐ装備',
          attrs: { type: 'button' },
        });
        b.addEventListener('click', async () => {
          if (isEq) return;
          try {
            const res = await saveEquippedCosmetics({ [slotKey]: item.id });
            currentEquipped = res.equipped_cosmetics;
            setCachedCosmetics(currentEquipped);
            params.onCosmeticsUpdated(currentEquipped);
            showToast(`「${item.label}」を装備しました！`, 'success');
            renderItems();
          } catch {
            showToast('装備の保存に失敗しました。', 'error');
          }
        });
        equipBtn = b;
      }

      cardsBox.appendChild(
        el('div', {
          className:
            'rounded-2xl bg-white border-2 border-nashi-300 p-3 flex items-center justify-between gap-2.5',
          children: [
            el('div', {
              className: 'flex items-center gap-2.5 min-w-0',
              children: [
                renderRewardPreviewSwatch(item, false),
                el('div', {
                  className: 'min-w-0',
                  children: [
                    el('span', {
                      className: 'text-[10px] font-black text-nashi-700',
                      text: `Lv.${item.level} 解放報酬`,
                    }),
                    el('p', {
                      className: 'text-xs sm:text-sm font-black text-beige-900 truncate',
                      text: item.label,
                    }),
                  ],
                }),
              ],
            }),
            equipBtn,
          ],
        }),
      );
    }
  };

  renderItems();

  const okBtn = el('button', {
    className:
      'nashi-btn-transition min-h-[44px] w-full rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-600 hover:from-nashi-800 hover:to-nashi-700 text-white py-2.5 text-sm font-black shadow-soft',
    text: 'やったね！閉じる',
    attrs: { type: 'button' },
  });
  okBtn.addEventListener('click', close);

  dlg.dialog.appendChild(
    el('div', {
      className:
        'nashi-modal-panel border-amber-400 p-5 flex flex-col gap-3.5',
      children: [
        el('div', {
          className: 'text-center flex flex-col gap-1',
          children: [
            el('span', {
              className: 'text-xs font-black text-amber-800',
              text: '🎉 LEVEL UP REWARD UNLOCKED!',
            }),
            el('h2', {
              className: 'text-xl font-black text-beige-900',
              text: `${params.track === 'logboard' ? '梨LogBoard' : '梨Arcade'} Lv.${params.newLevel} 到達！`,
              attrs: { id: titleId },
            }),
            el('p', {
              className: 'text-xs font-bold text-beige-700',
              text: '新しいレベル報酬が解放されました！',
            }),
          ],
        }),
        cardsBox,
        okBtn,
      ],
    }),
  );

  dlg.show();
}
