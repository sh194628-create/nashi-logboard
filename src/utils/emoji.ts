// src/utils/emoji.ts
// 複合絵文字を1文字として正確に数える書記素カウンタ＆絵文字パレット定義

export interface EmojiCategory {
  id: string;
  label: string;
  icon: string;
  emojis: string[];
}

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'nashi',
    label: '梨・人気',
    icon: '🍐',
    emojis: [
      '🍐', '🍏', '✨', '🎉', '😂', '🥰', '👍', '🙏', '🔥', '😭',
      '👏', '💚', '🌟', '☕', '🍰', '🎮', '📝', '📷', '💯', '🙌',
    ],
  },
  {
    id: 'faces',
    label: '顔文字',
    icon: '😊',
    emojis: [
      '😀', '😆', '😅', '🤣', '😊', '😇', '🙂', '😉', '😍', '😘',
      '😜', '🤔', '😴', '🥳', '🥺', '😱', '🤯', '🫡', '👀', '💤',
    ],
  },
  {
    id: 'hearts',
    label: 'ハート・記号',
    icon: '💚',
    emojis: [
      '❤️', '🧡', '💛', '💚', '💙', '💜', '🤍', '💖', '✨', '⭐',
      '🌈', '🎵', '🎶', '💡', '📌', '💬', '🤝', '💪', '✌️', '🫶',
    ],
  },
  {
    id: 'food',
    label: 'ごはん・おやつ',
    icon: '🍰',
    emojis: [
      '🍐', '🍎', '🍊', '🍓', '🍑', '🍰', '🍮', '🍩', '🍪', '🍫',
      '☕', '🍵', '🧋', '🍺', '🍜', '🍛', '🍣', '🍙', '🍔', '🍕',
    ],
  },
  {
    id: 'life',
    label: '天気・動物・趣味',
    icon: '🌸',
    emojis: [
      '☀️', '🌤️', '☔', '🌙', '🌸', '🌻', '🍁', '❄️', '🐱', '🐶',
      '🐰', '🐻', '🐣', '🎮', '📚', '🎧', '🎬', '✈️', '🚃', '🏠',
    ],
  },
];

const segmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter('ja', { granularity: 'grapheme' })
    : null;

export function countChars(text: string): number {
  if (!text) return 0;
  if (segmenter) {
    let count = 0;
    for (const _ of segmenter.segment(text)) {
      count++;
    }
    return count;
  }
  return [...text].length;
}

export function insertTextAtCursor(
  input: HTMLTextAreaElement | HTMLInputElement,
  emoji: string,
): void {
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  const before = input.value.slice(0, start);
  const after = input.value.slice(end);
  input.value = `${before}${emoji}${after}`;
  const nextPos = start + emoji.length;
  input.focus();
  try {
    input.setSelectionRange(nextPos, nextPos);
  } catch {
    // ignore if unsupported
  }
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
