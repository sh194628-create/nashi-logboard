import { GAME_CONFIG, type SizeTier } from '../../config/gameConfig';
import type { DraftPost } from '../../types/models';
import { clearChildren, el } from '../../utils/dom';
import { wirePopoverTrigger } from '../../utils/modernUi';
import { createEmojiPicker } from './EmojiPicker';

export interface FooterBarController {
  footerEl: HTMLElement;
  update: (params: {
    draft: DraftPost | null;
    userLevel: number;
    cooldownRemaining: number;
    submitting: boolean;
  }) => void;
}

export function createFooterBar(callbacks: {
  onOpenText: () => void;
  onOpenImage: () => void;
  onOpenDraw: () => void;
  onUpdateDraft: (patch: Partial<DraftPost>) => void;
  onConfirmDraft: () => void;
  onCancelDraft: () => void;
}): FooterBarController {
  const footerEl = el('footer', {
    className:
      'shrink-0 sticky bottom-0 z-30 bg-beige-50 sm:bg-beige-50/95 sm:backdrop-blur border-t-2 border-beige-300 px-3 sm:px-5 py-2.5 shadow-soft',
  });

  let currentMode: 'normal' | 'draft' | null = null;
  let currentDraftType: DraftPost['post_type'] | null = null;
  let currentLevel = 0;

  // 通常モード要素参照
  let normalBtns: HTMLButtonElement[] = [];
  let normalHintEl: HTMLElement | null = null;

  // 仮配置モード要素参照
  let sizeBtns: Partial<Record<SizeTier, HTMLButtonElement>> = {};
  let rotInputEl: HTMLInputElement | null = null;
  let rotLabelEl: HTMLElement | null = null;
  let decoSelectEl: HTMLSelectElement | null = null;
  let captionInputEl: HTMLInputElement | null = null;
  let cancelBtnEl: HTMLButtonElement | null = null;
  let confirmBtnEl: HTMLButtonElement | null = null;

  const buildNormalMode = () => {
    clearChildren(footerEl);
    normalBtns = [];

    const makeBtn = (label: string, xp: string, onClick: () => void) => {
      const btn = el('button', {
        className:
          'nashi-btn-transition flex-1 min-h-[48px] rounded-2xl bg-gradient-to-r from-nashi-700 to-nashi-600 hover:from-nashi-800 hover:to-nashi-700 text-white font-black py-2 px-3 text-xs sm:text-sm shadow-soft active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed flex flex-col items-center justify-center leading-tight',
        attrs: { type: 'button' },
        children: [
          el('span', { text: label }),
          el('span', {
            className: 'text-[11px] font-bold text-[#E8F8DC] mt-0.5 tabular-nums',
            text: xp,
          }),
        ],
      });
      btn.addEventListener('click', onClick);
      normalBtns.push(btn);
      return btn;
    };

    normalHintEl = el('p', {
      className: 'text-xs font-bold text-beige-700 truncate',
      attrs: { role: 'status' },
    });

    const ruleBtn = el('button', {
      className:
        'nashi-btn-transition nashi-touch-target shrink-0 inline-flex items-center justify-center rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-3 text-xs font-bold text-beige-900',
      text: '投稿ルール・免責',
      attrs: { type: 'button' },
    });

    const rulePopover = el('div', {
      children: [
        el('p', {
          className: 'text-xs font-black text-nashi-800 mb-1',
          text: '重ね貼りボードのルール・免責事項',
        }),
        el('p', {
          className: 'text-xs text-beige-800 leading-relaxed',
          text: '確定した投稿はあとから移動・削除できません（永続重ね貼り仕様）。連投クールタイムは1分、XP獲得は1日10回までです。',
        }),
        el('p', {
          className: 'mt-2 pt-2 border-t border-beige-300 text-[11px] text-beige-700 leading-relaxed',
          text: '投稿された内容に関する一切の責任は投稿者本人に帰属し、運営（梨Inc.）は一切の責任を負いません。',
        }),
      ],
    });
    wirePopoverTrigger(ruleBtn, rulePopover);

    footerEl.appendChild(
      el('div', {
        className: 'max-w-4xl mx-auto flex flex-col gap-2',
        children: [
          el('div', {
            className: 'flex items-center gap-2',
            attrs: { role: 'toolbar', 'aria-label': '新規投稿ツールバー' },
            children: [
              makeBtn('付箋を貼る', '+10pt', callbacks.onOpenText),
              makeBtn('画像＋ひとこと', '+20pt', callbacks.onOpenImage),
              makeBtn('手書きを描く', '+25pt', callbacks.onOpenDraw),
            ],
          }),
          el('div', {
            className: 'flex items-center justify-between gap-2',
            children: [normalHintEl, ruleBtn, rulePopover],
          }),
        ],
      }),
    );
  };

  const buildDraftMode = (draft: DraftPost, userLevel: number) => {
    clearChildren(footerEl);
    sizeBtns = {};
    decoSelectEl = null;
    captionInputEl = null;

    const sizeGroup = el('div', {
      className:
        'inline-flex items-center gap-1 rounded-xl bg-beige-200/90 border border-beige-300 p-0.5',
      attrs: { role: 'group', 'aria-label': 'サイズ選択' },
    });
    (['sm', 'md', 'lg'] as SizeTier[]).forEach((tier) => {
      const btn = el('button', {
        text: GAME_CONFIG.sizeSpecs.media[tier].label,
        attrs: { type: 'button', 'aria-pressed': 'false' },
      });
      btn.addEventListener('click', () => callbacks.onUpdateDraft({ size_tier: tier }));
      sizeBtns[tier] = btn;
      sizeGroup.appendChild(btn);
    });

    rotLabelEl = el('span', {
      className: 'text-xs font-black text-beige-900 w-9 text-right tabular-nums',
      text: `${draft.rotation}°`,
    });

    rotInputEl = el('input', {
      className: 'w-24 sm:w-28 accent-nashi-700 cursor-pointer',
      attrs: {
        type: 'range',
        'aria-label': '傾き角度',
        min: String(GAME_CONFIG.limits.minRotation),
        max: String(GAME_CONFIG.limits.maxRotation),
        step: '1',
        value: String(draft.rotation),
      },
    });
    rotInputEl.addEventListener('input', () => {
      const val = Number(rotInputEl!.value);
      if (rotLabelEl) rotLabelEl.textContent = `${val}°`;
      callbacks.onUpdateDraft({ rotation: val });
    });

    const resetRotBtn = el('button', {
      className:
        'nashi-btn-transition min-h-[36px] rounded-lg px-2.5 py-1 text-xs font-bold bg-beige-200 hover:bg-beige-300 text-beige-900',
      text: '0°',
      attrs: { type: 'button', title: '傾きを0度に戻す', 'aria-label': '傾きを0度に戻す' },
    });
    resetRotBtn.addEventListener('click', () => {
      if (rotInputEl) rotInputEl.value = '0';
      if (rotLabelEl) rotLabelEl.textContent = '0°';
      callbacks.onUpdateDraft({ rotation: 0 });
    });

    const tiltGroup = el('div', {
      className:
        'inline-flex items-center gap-1.5 rounded-xl bg-beige-150 border border-beige-300 px-2.5 py-1',
      attrs: { role: 'group', 'aria-label': '傾き調整' },
      children: [
        el('span', { className: 'text-xs font-bold text-beige-800', text: '傾き' }),
        rotInputEl,
        rotLabelEl,
        resetRotBtn,
      ],
    });

    const decoControls = el('div', { className: 'flex items-center gap-1.5 flex-wrap' });
    if (draft.post_type === 'text') {
      decoSelectEl = el('select', {
        className:
          'min-h-[38px] rounded-xl border border-beige-300 bg-white px-2.5 py-1 text-xs font-bold text-beige-900',
        attrs: { 'aria-label': '付箋カラーを選択' },
      });
      for (const d of GAME_CONFIG.decorations.sticky) {
        if (userLevel < d.requiredLevel) continue;
        const opt = el('option', { text: d.label, attrs: { value: d.id } });
        decoSelectEl.appendChild(opt);
      }
      decoSelectEl.addEventListener('change', () =>
        callbacks.onUpdateDraft({ deco_id: decoSelectEl!.value }),
      );
      decoControls.appendChild(decoSelectEl);
    } else if (draft.post_type === 'image') {
      decoSelectEl = el('select', {
        className:
          'min-h-[38px] rounded-xl border border-beige-300 bg-white px-2.5 py-1 text-xs font-bold text-beige-900',
        attrs: { 'aria-label': '写真フレームを選択' },
      });
      for (const f of GAME_CONFIG.decorations.frame) {
        if (userLevel < f.requiredLevel) continue;
        const opt = el('option', { text: f.label, attrs: { value: f.id } });
        decoSelectEl.appendChild(opt);
      }
      decoSelectEl.addEventListener('change', () =>
        callbacks.onUpdateDraft({ deco_id: decoSelectEl!.value }),
      );
      decoControls.appendChild(decoSelectEl);

      const maxEditChars =
        draft.boardMode === 'twitter'
          ? GAME_CONFIG.limits.textMaxChars
          : GAME_CONFIG.limits.captionMaxChars;
      captionInputEl = el('input', {
        className:
          'min-h-[38px] rounded-xl border border-beige-300 bg-white px-3 py-1 text-xs text-beige-900 w-44 sm:w-56',
        attrs: {
          type: 'text',
          'aria-label': '画像に添えるひとこと',
          maxlength: String(maxEditChars * 4),
          placeholder: 'ひとこと編集（任意）',
          value: draft.body_text,
        },
      });
      captionInputEl.addEventListener('input', () =>
        callbacks.onUpdateDraft({ body_text: captionInputEl!.value }),
      );
      decoControls.appendChild(captionInputEl);
      decoControls.appendChild(createEmojiPicker(captionInputEl, { compact: true }));
    }

    cancelBtnEl = el('button', {
      className:
        'nashi-btn-transition min-h-[44px] rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 text-beige-900 font-bold px-4 py-2 text-xs sm:text-sm',
      text: 'やめる',
      attrs: { type: 'button' },
    });
    cancelBtnEl.addEventListener('click', callbacks.onCancelDraft);

    confirmBtnEl = el('button', {
      className:
        'nashi-btn-transition min-h-[44px] flex-1 sm:flex-initial rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-600 hover:from-nashi-800 hover:to-nashi-700 text-white font-black px-5 py-2 text-xs sm:text-sm shadow-soft disabled:opacity-50',
      attrs: { type: 'button' },
    });
    confirmBtnEl.addEventListener('click', callbacks.onConfirmDraft);

    footerEl.appendChild(
      el('div', {
        className: 'max-w-5xl mx-auto flex flex-col gap-2.5',
        attrs: { role: 'toolbar', 'aria-label': '仮配置調整ツールバー' },
        children: [
          el('div', {
            className: 'flex items-center justify-between gap-2 flex-wrap',
            children: [
              el('span', {
                className:
                  'inline-flex items-center gap-1.5 rounded-full bg-nashi-100 border border-nashi-300 px-3 py-1 text-xs font-black text-nashi-800',
                text: '仮配置中：ボード上でドラッグ移動できます',
              }),
              el('div', {
                className: 'flex items-center gap-2 flex-wrap',
                children: [sizeGroup, tiltGroup, decoControls],
              }),
            ],
          }),
          el('div', {
            className: 'flex items-center justify-end gap-2',
            children: [cancelBtnEl, confirmBtnEl],
          }),
        ],
      }),
    );
  };

  const update: FooterBarController['update'] = ({
    draft,
    userLevel,
    cooldownRemaining,
    submitting,
  }) => {
    if (!draft) {
      if (currentMode !== 'normal') {
        buildNormalMode();
        currentMode = 'normal';
        currentDraftType = null;
      }
      const disabled = cooldownRemaining > 0;
      for (const btn of normalBtns) btn.disabled = disabled;
      if (normalHintEl) {
        normalHintEl.className = `text-xs font-bold truncate tabular-nums ${
          disabled ? 'text-amber-800' : 'text-beige-700'
        }`;
        normalHintEl.textContent = disabled
          ? `クールタイム中：あと ${cooldownRemaining} 秒`
          : '確定後は移動・削除不可（永続重ね貼り）';
      }
      return;
    }

    if (
      currentMode !== 'draft' ||
      currentDraftType !== draft.post_type ||
      currentLevel !== userLevel
    ) {
      buildDraftMode(draft, userLevel);
      currentMode = 'draft';
      currentDraftType = draft.post_type;
      currentLevel = userLevel;
    }

    (['sm', 'md', 'lg'] as SizeTier[]).forEach((tier) => {
      const btn = sizeBtns[tier];
      if (!btn) return;
      const active = draft.size_tier === tier;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.className = active
        ? 'nashi-btn-transition min-h-[36px] min-w-[38px] rounded-lg px-2.5 py-1 text-xs font-black bg-nashi-700 text-white shadow-sm'
        : 'nashi-btn-transition min-h-[36px] min-w-[38px] rounded-lg px-2.5 py-1 text-xs font-bold bg-transparent hover:bg-beige-50 text-beige-900';
    });

    if (rotInputEl && document.activeElement !== rotInputEl) {
      rotInputEl.value = String(draft.rotation);
    }
    if (rotLabelEl) {
      rotLabelEl.textContent = `${draft.rotation}°`;
    }
    if (decoSelectEl && decoSelectEl.value !== draft.deco_id) {
      decoSelectEl.value = draft.deco_id;
    }
    if (captionInputEl && document.activeElement !== captionInputEl) {
      captionInputEl.value = draft.body_text;
    }
    if (cancelBtnEl) {
      cancelBtnEl.disabled = submitting;
    }
    if (confirmBtnEl) {
      confirmBtnEl.disabled = submitting || cooldownRemaining > 0;
      confirmBtnEl.textContent = submitting
        ? '貼り付け中...'
        : cooldownRemaining > 0
          ? `クールタイム中（あと ${cooldownRemaining} 秒）`
          : 'ここに決定！（やり直し不可）';
    }
  };

  return { footerEl, update };
}
