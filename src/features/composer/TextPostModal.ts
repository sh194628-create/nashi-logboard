import { GAME_CONFIG, type SizeTier } from '../../config/gameConfig';
import type { DraftPost } from '../../types/models';
import { el } from '../../utils/dom';
import { countChars } from '../../utils/emoji';
import { createNativeDialog, nextUiId } from '../../utils/modernUi';
import { createEmojiPicker } from './EmojiPicker';

export function openTextPostModal(
  userLevel: number,
  onStartDraft: (draft: DraftPost) => void,
): void {
  const titleId = nextUiId('text-modal-title');
  const textareaId = nextUiId('text-modal-input');

  const dlg = createNativeDialog({
    className: 'max-w-md',
    closedby: 'any',
    labelledBy: titleId,
  });

  let selectedSize: SizeTier = 'md';
  let selectedDeco = GAME_CONFIG.decorations.sticky[0].id;

  const textarea = el('textarea', {
    className:
      'w-full rounded-xl border-2 border-beige-300 bg-white p-3.5 text-sm text-beige-900 focus:border-nashi-600 resize-none leading-relaxed',
    attrs: {
      id: textareaId,
      rows: '4',
      // 複合絵文字でも途中で切れないようバッファを持たせ、文字数判定は countChars で厳密管理
      maxlength: String(GAME_CONFIG.limits.textMaxChars * 4),
      placeholder: 'いまの出来事やひとことを貼ろう...（絵文字も使えます🍐）',
      autofocus: '',
    },
  });

  const counter = el('p', {
    className: 'text-right text-xs font-bold text-beige-700 tabular-nums',
    text: `0 / ${GAME_CONFIG.limits.textMaxChars}文字`,
  });

  const submitBtn = el('button', {
    className:
      'nashi-btn-transition min-h-[44px] rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-600 hover:from-nashi-800 hover:to-nashi-700 text-white font-black px-5 py-2.5 text-sm shadow-soft disabled:opacity-40 disabled:cursor-not-allowed',
    text: 'ボードに仮配置する',
    attrs: { type: 'button', disabled: 'true' },
  });

  textarea.addEventListener('input', () => {
    const len = countChars(textarea.value);
    const over = len > GAME_CONFIG.limits.textMaxChars;
    counter.textContent = `${len} / ${GAME_CONFIG.limits.textMaxChars}文字`;
    counter.className = over
      ? 'text-right text-xs font-black text-red-700 tabular-nums'
      : 'text-right text-xs font-bold text-beige-700 tabular-nums';
    submitBtn.disabled = textarea.value.trim().length === 0 || over;
  });

  const emojiPicker = createEmojiPicker(textarea);

  // サイズ選択
  const sizeWrap = el('div', {
    className: 'grid grid-cols-3 gap-2',
    attrs: { role: 'group', 'aria-label': '付箋サイズ選択' },
  });
  const sizeBtns: Record<SizeTier, HTMLButtonElement> = {} as Record<SizeTier, HTMLButtonElement>;
  (['sm', 'md', 'lg'] as SizeTier[]).forEach((tier) => {
    const btn = el('button', {
      className: 'nashi-btn-transition min-h-[44px] rounded-xl border-2 py-2 text-xs font-black',
      text: `${GAME_CONFIG.sizeSpecs.text[tier].label}（${GAME_CONFIG.sizeSpecs.text[tier].fontSize}px）`,
      attrs: { type: 'button', 'aria-pressed': 'false' },
    });
    btn.addEventListener('click', () => {
      selectedSize = tier;
      refreshSizeButtons();
    });
    sizeBtns[tier] = btn;
    sizeWrap.appendChild(btn);
  });

  const refreshSizeButtons = () => {
    (['sm', 'md', 'lg'] as SizeTier[]).forEach((tier) => {
      const active = tier === selectedSize;
      sizeBtns[tier].setAttribute('aria-pressed', active ? 'true' : 'false');
      sizeBtns[tier].className = active
        ? 'nashi-btn-transition min-h-[44px] rounded-xl border-2 border-nashi-600 bg-nashi-50 text-nashi-800 py-2 text-xs font-black'
        : 'nashi-btn-transition min-h-[44px] rounded-xl border-2 border-beige-300 bg-white hover:bg-beige-150 text-beige-800 py-2 text-xs font-bold';
    });
  };
  refreshSizeButtons();

  // 付箋カラー選択（レベル解放対応）
  const decoWrap = el('div', {
    className: 'grid grid-cols-3 gap-2',
    attrs: { role: 'group', 'aria-label': '付箋カラー選択' },
  });
  const decoBtns = new Map<string, HTMLButtonElement>();
  for (const deco of GAME_CONFIG.decorations.sticky) {
    const locked = userLevel < deco.requiredLevel;
    const swatch = el('span', {
      className: 'w-6 h-6 rounded-full border border-beige-400 shrink-0',
      attrs: { 'aria-hidden': 'true' },
    });
    swatch.style.backgroundColor = deco.bg;

    const btn = el('button', {
      className:
        'nashi-btn-transition min-h-[56px] rounded-xl border-2 p-2 text-xs font-bold flex flex-col items-center justify-center gap-1',
      attrs: { type: 'button', 'aria-pressed': 'false' },
      children: [
        swatch,
        el('span', {
          className: 'leading-tight text-center',
          text: locked ? `🔒 Lv.${deco.requiredLevel}` : deco.label,
        }),
      ],
    });
    if (locked) {
      btn.disabled = true;
      btn.classList.add('opacity-50', 'cursor-not-allowed', 'border-beige-200', 'bg-beige-100');
    } else {
      btn.addEventListener('click', () => {
        selectedDeco = deco.id;
        refreshDecoButtons();
      });
    }
    decoBtns.set(deco.id, btn);
    decoWrap.appendChild(btn);
  }

  const refreshDecoButtons = () => {
    for (const deco of GAME_CONFIG.decorations.sticky) {
      const btn = decoBtns.get(deco.id);
      if (!btn || btn.disabled) continue;
      const active = deco.id === selectedDeco;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.className = active
        ? 'nashi-btn-transition min-h-[56px] rounded-xl border-2 border-nashi-600 bg-nashi-50 text-nashi-800 p-2 text-xs font-black flex flex-col items-center justify-center gap-1'
        : 'nashi-btn-transition min-h-[56px] rounded-xl border-2 border-beige-300 bg-white hover:bg-beige-150 text-beige-800 p-2 text-xs font-bold flex flex-col items-center justify-center gap-1';
    }
  };
  refreshDecoButtons();

  const headerCloseBtn = el('button', {
    className:
      'nashi-btn-transition nashi-touch-target inline-flex items-center justify-center rounded-xl bg-beige-200 hover:bg-beige-300 text-beige-900 px-2.5 text-sm font-black',
    text: '✕',
    attrs: { type: 'button', 'aria-label': 'モーダルを閉じる' },
  });
  headerCloseBtn.addEventListener('click', () => dlg.close('dismiss'));

  const cancelBtn = el('button', {
    className:
      'nashi-btn-transition min-h-[44px] rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 text-beige-900 font-bold px-4 py-2.5 text-sm',
    text: 'キャンセル',
    attrs: { type: 'button' },
  });
  cancelBtn.addEventListener('click', () => dlg.close('dismiss'));

  submitBtn.addEventListener('click', () => {
    const text = textarea.value.trim();
    if (!text || countChars(text) > GAME_CONFIG.limits.textMaxChars) return;
    dlg.close('submit');
    onStartDraft({
      post_type: 'text',
      body_text: text,
      size_tier: selectedSize,
      pos_x: 600,
      pos_y: 600,
      rotation: 0,
      deco_id: selectedDeco,
    });
  });

  const panel = el('div', {
    className: 'nashi-modal-panel',
    children: [
      el('div', {
        className: 'nashi-modal-header',
        children: [
          el('div', {
            className: 'flex items-center gap-2 min-w-0',
            children: [
              el('h2', {
                className: 'text-base sm:text-lg font-black text-beige-900',
                text: '付箋を貼る（+10pt）',
                attrs: { id: titleId },
              }),
              el('span', {
                className:
                  'rounded-full bg-nashi-100 border border-nashi-300 px-2 py-0.5 text-xs font-black text-nashi-800 tabular-nums shrink-0',
                text: `Lv.${userLevel}`,
              }),
            ],
          }),
          headerCloseBtn,
        ],
      }),
      el('div', {
        className: 'nashi-modal-body flex flex-col gap-4',
        children: [
          el('div', {
            className: 'flex flex-col gap-1.5',
            children: [
              el('div', {
                className: 'flex items-center justify-between gap-2',
                children: [
                  el('label', {
                    className: 'text-xs font-black text-beige-800',
                    text: 'ひとことメモ',
                    attrs: { for: textareaId },
                  }),
                  counter,
                ],
              }),
              textarea,
              emojiPicker,
            ],
          }),
          el('div', {
            children: [
              el('p', {
                className: 'text-xs font-black text-beige-800 mb-2',
                text: 'サイズ（3段階固定）',
              }),
              sizeWrap,
            ],
          }),
          el('div', {
            children: [
              el('p', {
                className: 'text-xs font-black text-beige-800 mb-2',
                text: '付箋カラー',
              }),
              decoWrap,
            ],
          }),
        ],
      }),
      el('div', {
        className: 'nashi-modal-footer',
        children: [cancelBtn, submitBtn],
      }),
    ],
  });

  dlg.dialog.appendChild(panel);
  dlg.show();
  textarea.focus();
}
