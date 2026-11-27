// src/utils/avatar.ts
// Discord アイコンの安全な丸型描画（未設定・リンク切れ時は名前の頭文字バッジへ自動フォールバック）

import { el } from './dom';

export function renderUserAvatar(
  displayName: string,
  avatarUrl: string | null | undefined,
  sizeClass = 'w-7 h-7 text-xs',
): HTMLElement {
  const initial = [...(displayName.trim() || '?')][0] ?? '?';

  const fallback = el('span', {
    className: `${sizeClass} shrink-0 rounded-full bg-gradient-to-br from-nashi-700 to-nashi-500 text-white font-black inline-flex items-center justify-center select-none`,
    text: initial,
  });

  if (!avatarUrl || !avatarUrl.startsWith('https://')) {
    return fallback;
  }

  const wrap = el('span', {
    className: `${sizeClass} shrink-0 rounded-full overflow-hidden bg-beige-200 inline-flex items-center justify-center select-none`,
  });

  const img = el('img', {
    className: 'w-full h-full object-cover',
    attrs: {
      src: avatarUrl,
      alt: `${displayName}のアイコン`,
      loading: 'lazy',
      decoding: 'async',
      referrerpolicy: 'no-referrer',
    },
  });

  img.addEventListener(
    'error',
    () => {
      wrap.replaceWith(fallback);
    },
    { once: true },
  );

  wrap.appendChild(img);
  return wrap;
}
