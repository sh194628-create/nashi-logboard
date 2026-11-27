import { GAME_CONFIG, type SizeTier } from '../../config/gameConfig';
import type { DraftPost } from '../../types/models';
import { el } from '../../utils/dom';
import { countChars } from '../../utils/emoji';
import { createEmojiPicker } from './EmojiPicker';

export function openTextPostModal(
  userLevel: number,
  onStartDraft: (draft: DraftPost) => void,
): void {
  const overlay = el('div', {
    className:
      'fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto',
  });

  let selectedSize: SizeTier = 'md';
  let selectedDeco = GAME_CONFIG.decorations.sticky[0].id;

  const textarea = el('textarea', {
    className:
      'w-full rounded-xl border-2 border-beige-300 bg-white p-3 text-sm text-beige-900 focus:border-nashi-600 focus:outline-none resize-none',
    attrs: {
      rows: '4',
      // 複合絵文字でも途中で切れないようバッファを持たせ、文字数判定は countChars で厳密管理
      maxlength: String(GAME_CONFIG.limits.textMaxChars * 4),
      placeholder: 'いまの出来事やひとことを貼ろう...（絵文字も使えます🍐）',
    },
  });

  const counter = el('p', {
    className: 'text-right text-xs font-bold text-beige-700',
    text: `0 / ${GAME_CONFIG.limits.textMaxChars}文字`,
  });

  const submitBtn = el('button', {
    className:
      'rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-500 text-white font-black px-5 py-2.5 text-sm shadow-soft disabled:opacity-40 transition',
    text: 'ボードに仮配置する',
    attrs: { type: 'button', disabled: 'true' },
  });

  textarea.addEventListener('input', () => {
    const len = countChars(textarea.value);
    const over = len > GAME_CONFIG.limits.textMaxChars;
    counter.textContent = `${len} / ${GAME_CONFIG.limits.textMaxChars}文字`;
    counter.className = over
      ? 'text-right text-xs font-black text-red-600'
      : 'text-right text-xs font-bold text-beige-700';
    submitBtn.disabled = textarea.value.trim().length === 0 || over;
  });

  const emojiPicker = createEmojiPicker(textarea);

  // サイズ選択
  const sizeWrap = el('div', { className: 'flex gap-2' });
  const sizeBtns: Record<SizeTier, HTMLButtonElement> = {} as Record<SizeTier, HTMLButtonElement>;
  (['sm', 'md', 'lg'] as SizeTier[]).forEach((tier) => {
    const btn = el('button', {
      className: 'flex-1 rounded-xl border-2 py-2 text-xs font-black transition',
      text: `${GAME_CONFIG.sizeSpecs.text[tier].label}（${GAME_CONFIG.sizeSpecs.text[tier].fontSize}px）`,
      attrs: { type: 'button' },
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
      sizeBtns[tier].className = active
        ? 'flex-1 rounded-xl border-2 border-nashi-600 bg-nashi-50 text-nashi-800 py-2 text-xs font-black transition'
        : 'flex-1 rounded-xl border-2 border-beige-300 bg-white text-beige-800 py-2 text-xs font-bold transition';
    });
  };
  refreshSizeButtons();

  // 付箋カラー選択（レベル解放対応）
  const decoWrap = el('div', { className: 'grid grid-cols-3 gap-2' });
  const decoBtns = new Map<string, HTMLButtonElement>();
  for (const deco of GAME_CONFIG.decorations.sticky) {
    const locked = userLevel < deco.requiredLevel;
    const btn = el('button', {
      className: 'rounded-xl border-2 p-2 text-xs font-bold flex flex-col items-center gap-1 transition',
      attrs: { type: 'button' },
      children: [
        el('span', {
          className: 'w-6 h-6 rounded-full border border-beige-400',
        }),
        el('span', { text: locked ? `🔒 Lv.${deco.requiredLevel}` : deco.label }),
      ],
    });
    (btn.firstChild as HTMLElement).style.backgroundColor = deco.bg;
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
      btn.className = active
        ? 'rounded-xl border-2 border-nashi-600 bg-nashi-50 text-nashi-800 p-2 text-xs font-black flex flex-col items-center gap-1 transition'
        : 'rounded-xl border-2 border-beige-300 bg-white text-beige-800 p-2 text-xs font-bold flex flex-col items-center gap-1 transition';
    }
  };
  refreshDecoButtons();

  const close = () => overlay.remove();

  const cancelBtn = el('button', {
    className: 'rounded-xl bg-beige-200 hover:bg-beige-300 text-beige-900 font-bold px-4 py-2.5 text-sm transition',
    text: 'キャンセル',
    attrs: { type: 'button' },
  });
  cancelBtn.addEventListener('click', close);

  submitBtn.addEventListener('click', () => {
    const text = textarea.value.trim();
    if (!text || countChars(text) > GAME_CONFIG.limits.textMaxChars) return;
    close();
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

  const modal = el('div', {
    className:
      'w-full max-w-md rounded-3xl bg-beige-50 border-2 border-beige-300 shadow-board p-6 flex flex-col gap-4 my-auto',
    children: [
      el('div', {
        className: 'flex items-center justify-between',
        children: [
          el('h2', { className: 'text-lg font-black text-beige-900', text: '付箋を貼る（+10pt）' }),
          el('span', { className: 'text-xs font-bold text-nashi-600', text: `現在 Lv.${userLevel}` }),
        ],
      }),
      el('div', {
        className: 'flex flex-col gap-1.5',
        children: [textarea, el('div', { className: 'flex items-center justify-between gap-2', children: [el('span', { className: 'text-[11px] text-beige-700', text: '絵文字も自由に使えます' }), counter] }), emojiPicker],
      }),
      el('div', {
        children: [
          el('p', { className: 'text-xs font-black text-beige-700 mb-1.5', text: 'サイズ（3段階固定）' }),
          sizeWrap,
        ],
      }),
      el('div', {
        children: [
          el('p', { className: 'text-xs font-black text-beige-700 mb-1.5', text: '付箋カラー' }),
          decoWrap,
        ],
      }),
      el('div', {
        className: 'flex justify-end gap-2 pt-2',
        children: [cancelBtn, submitBtn],
      }),
    ],
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  textarea.focus();
}
