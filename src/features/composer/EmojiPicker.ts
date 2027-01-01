import { clearChildren, el } from '../../utils/dom';
import { EMOJI_CATEGORIES, insertTextAtCursor } from '../../utils/emoji';

export function createEmojiPicker(
  targetInput: HTMLTextAreaElement | HTMLInputElement,
  options?: { compact?: boolean },
): HTMLElement {
  const wrap = el('div', { className: 'relative flex flex-col gap-1.5' });
  let isOpen = false;
  let activeCatId = EMOJI_CATEGORIES[0].id;

  const quickEmojis = ['🍐', '✨', '😂', '🥰', '👍', '🎉', '☕', '🎮'];
  const barRow = el('div', { className: 'flex items-center gap-1 flex-wrap' });

  const toggleBtn = el('button', {
    className:
      'nashi-btn-transition shrink-0 min-h-[38px] whitespace-nowrap rounded-xl border border-beige-300 bg-beige-150 hover:bg-beige-200 px-3 py-1.5 text-xs font-bold text-beige-900 flex items-center gap-1',
    attrs: { type: 'button', 'aria-expanded': 'false' },
    children: [
      el('span', { text: '😊', attrs: { 'aria-hidden': 'true' } }),
      el('span', { text: options?.compact ? '絵文字' : '絵文字パレット' }),
    ],
  });

  barRow.appendChild(toggleBtn);

  if (!options?.compact) {
    for (const em of quickEmojis) {
      const qBtn = el('button', {
        className:
          'nashi-btn-transition w-9 h-9 rounded-lg hover:bg-beige-200 text-base flex items-center justify-center',
        text: em,
        attrs: { type: 'button', title: `${em} を入力`, 'aria-label': `絵文字 ${em} を入力` },
      });
      qBtn.addEventListener('click', () => insertTextAtCursor(targetInput, em));
      barRow.appendChild(qBtn);
    }
  }

  const panel = el('div', {
    className:
      'hidden rounded-2xl border-2 border-beige-300 bg-beige-50 p-2.5 shadow-soft flex-col gap-2 z-40',
  });
  if (options?.compact) {
    panel.classList.add(
      'absolute',
      'bottom-full',
      'left-0',
      'sm:left-auto',
      'sm:right-0',
      'mb-2',
      'w-72',
      'max-w-[calc(100vw-2rem)]',
    );
  }

  const tabRow = el('div', { className: 'flex items-center gap-1 overflow-x-auto pb-1' });
  const grid = el('div', {
    className: 'grid grid-cols-10 gap-1 max-h-36 overflow-y-auto p-0.5',
  });
  if (options?.compact) {
    grid.className = 'grid grid-cols-7 gap-1 max-h-40 overflow-y-auto p-0.5';
  }

  const renderPanelContent = () => {
    clearChildren(tabRow);
    for (const cat of EMOJI_CATEGORIES) {
      const active = cat.id === activeCatId;
      const tBtn = el('button', {
        className: active
          ? 'shrink-0 rounded-lg bg-nashi-700 text-white px-2 py-1 text-[11px] font-black flex items-center gap-1'
          : 'shrink-0 rounded-lg bg-beige-150 text-beige-800 hover:bg-beige-200 px-2 py-1 text-[11px] font-bold flex items-center gap-1',
        attrs: { type: 'button' },
        children: [
          el('span', { text: cat.icon }),
          el('span', { text: options?.compact ? '' : cat.label }),
        ],
      });
      tBtn.addEventListener('click', () => {
        activeCatId = cat.id;
        renderPanelContent();
      });
      tabRow.appendChild(tBtn);
    }

    clearChildren(grid);
    const activeCat =
      EMOJI_CATEGORIES.find((c) => c.id === activeCatId) ?? EMOJI_CATEGORIES[0];
    for (const em of activeCat.emojis) {
      const eBtn = el('button', {
        className:
          'w-7 h-7 rounded-lg hover:bg-beige-200 text-lg flex items-center justify-center transition active:scale-90',
        text: em,
        attrs: { type: 'button' },
      });
      eBtn.addEventListener('click', () => {
        insertTextAtCursor(targetInput, em);
      });
      grid.appendChild(eBtn);
    }
  };

  panel.appendChild(tabRow);
  panel.appendChild(grid);

  toggleBtn.addEventListener('click', () => {
    isOpen = !isOpen;
    toggleBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    if (isOpen) {
      renderPanelContent();
      panel.classList.remove('hidden');
      panel.classList.add('flex');
    } else {
      panel.classList.add('hidden');
      panel.classList.remove('flex');
    }
  });

  wrap.appendChild(barRow);
  wrap.appendChild(panel);
  return wrap;
}
