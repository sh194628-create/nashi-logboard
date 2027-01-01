import { GAME_CONFIG, type SizeTier } from '../../config/gameConfig';
import type { DraftPost } from '../../types/models';
import { clearChildren, el } from '../../utils/dom';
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
      'shrink-0 sticky bottom-0 z-30 bg-beige-50 sm:bg-beige-50/95 sm:backdrop-blur border-t-2 border-beige-300 px-3 py-2.5 shadow-soft',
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
          'flex-1 rounded-2xl bg-gradient-to-r from-nashi-700 to-nashi-500 text-white font-black py-2.5 px-3 text-sm shadow-soft hover:brightness-105 active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed transition flex flex-col items-center leading-tight',
        attrs: { type: 'button' },
        children: [
          el('span', { text: label }),
          el('span', { className: 'text-[10px] font-bold text-[#E8F8DC] mt-0.5', text: xp }),
        ],
      });
      btn.addEventListener('click', onClick);
      normalBtns.push(btn);
      return btn;
    };

    normalHintEl = el('p', { className: 'text-center text-[11px] font-bold text-beige-700' });

    footerEl.appendChild(
      el('div', {
        className: 'max-w-4xl mx-auto flex flex-col gap-1.5',
        children: [
          el('div', {
            className: 'flex items-center gap-2',
            children: [
              makeBtn('付箋', '+10pt', callbacks.onOpenText),
              makeBtn('画像＋ひとこと', '+20pt', callbacks.onOpenImage),
              makeBtn('手書き', '+25pt', callbacks.onOpenDraw),
            ],
          }),
          normalHintEl,
        ],
      }),
    );
  };

  const buildDraftMode = (draft: DraftPost, userLevel: number) => {
    clearChildren(footerEl);
    sizeBtns = {};
    decoSelectEl = null;
    captionInputEl = null;

    const sizeGroup = el('div', { className: 'flex items-center gap-1' });
    (['sm', 'md', 'lg'] as SizeTier[]).forEach((tier) => {
      const btn = el('button', {
        text: GAME_CONFIG.sizeSpecs.media[tier].label,
        attrs: { type: 'button' },
      });
      btn.addEventListener('click', () => callbacks.onUpdateDraft({ size_tier: tier }));
      sizeBtns[tier] = btn;
      sizeGroup.appendChild(btn);
    });

    rotLabelEl = el('span', {
      className: 'text-xs font-black text-beige-800 w-10 text-right',
      text: `${draft.rotation}°`,
    });

    rotInputEl = el('input', {
      className: 'w-28 accent-nashi-700',
      attrs: {
        type: 'range',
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
      className: 'rounded-lg px-2 py-1 text-[11px] font-bold bg-beige-200 text-beige-800',
      text: '0°',
      attrs: { type: 'button' },
    });
    resetRotBtn.addEventListener('click', () => {
      if (rotInputEl) rotInputEl.value = '0';
      if (rotLabelEl) rotLabelEl.textContent = '0°';
      callbacks.onUpdateDraft({ rotation: 0 });
    });

    const decoControls = el('div', { className: 'flex items-center gap-1.5 flex-wrap' });
    if (draft.post_type === 'text') {
      decoSelectEl = el('select', {
        className:
          'rounded-lg border border-beige-300 bg-white px-2 py-1 text-xs font-bold text-beige-900',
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
          'rounded-lg border border-beige-300 bg-white px-2 py-1 text-xs font-bold text-beige-900',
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
          'rounded-lg border border-beige-300 bg-white px-2.5 py-1 text-xs text-beige-900 w-40 sm:w-52',
        attrs: {
          type: 'text',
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
        'rounded-xl bg-beige-200 hover:bg-beige-300 text-beige-900 font-bold px-3.5 py-2 text-xs transition',
      text: 'やめる',
      attrs: { type: 'button' },
    });
    cancelBtnEl.addEventListener('click', callbacks.onCancelDraft);

    confirmBtnEl = el('button', {
      className:
        'rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-500 text-white font-black px-5 py-2 text-sm shadow-soft hover:brightness-105 disabled:opacity-50 transition',
      attrs: { type: 'button' },
    });
    confirmBtnEl.addEventListener('click', callbacks.onConfirmDraft);

    footerEl.appendChild(
      el('div', {
        className: 'max-w-5xl mx-auto flex flex-col gap-2',
        children: [
          el('div', {
            className: 'flex items-center justify-between gap-2 flex-wrap',
            children: [
              el('span', {
                className: 'text-xs font-black text-nashi-700',
                text: '仮配置中：ボード上でドラッグ移動できます',
              }),
              el('div', {
                className: 'flex items-center gap-2 flex-wrap',
                children: [sizeGroup, rotInputEl, rotLabelEl, resetRotBtn, decoControls],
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
        normalHintEl.className = `text-center text-[11px] font-bold ${
          disabled ? 'text-amber-700' : 'text-beige-700'
        }`;
        normalHintEl.textContent = disabled
          ? `クールタイム中：あと ${cooldownRemaining} 秒`
          : '投稿は決定後に移動・削除できません ／ 投稿内容の責任は投稿者本人に帰属し、運営は一切の責任を負いません';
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
      btn.className =
        draft.size_tier === tier
          ? 'rounded-lg px-2.5 py-1 text-xs font-black bg-nashi-700 text-white'
          : 'rounded-lg px-2.5 py-1 text-xs font-bold bg-beige-200 text-beige-800';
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
