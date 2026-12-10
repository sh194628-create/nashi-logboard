// src/utils/avatar.ts
// Discord アイコン＋レベル報酬アイコンフレーム・ネーム装飾・称号バッジの安全な描画（textContent 厳守）

import { getRewardById, type EquippedCosmetics } from '../config/rewards';
import { el } from './dom';

export function renderUserAvatar(
  displayName: string,
  avatarUrl: string | null | undefined,
  sizeClass = 'w-7 h-7 text-xs',
  cosmetics?: EquippedCosmetics | null,
): HTMLElement {
  const initial = [...(displayName.trim() || '?')][0] ?? '?';
  const frameItem = getRewardById(cosmetics?.avatarFrameId);

  const outer = el('span', {
    className: `${sizeClass} relative shrink-0 rounded-full inline-flex items-center justify-center select-none`,
  });

  if (frameItem && frameItem.category === 'avatar_frame') {
    if (frameItem.ringCss) outer.style.border = frameItem.ringCss;
    if (frameItem.shadowCss) outer.style.boxShadow = frameItem.shadowCss;
    if (frameItem.animated) outer.classList.add('cosmetic-pulse-ring');
  }

  const fallbackInner = el('span', {
    className:
      'w-full h-full rounded-full bg-gradient-to-br from-nashi-700 to-nashi-500 text-white font-black inline-flex items-center justify-center overflow-hidden',
    text: initial,
  });

  if (!avatarUrl || !avatarUrl.startsWith('https://')) {
    outer.appendChild(fallbackInner);
  } else {
    const imgWrap = el('span', {
      className: 'w-full h-full rounded-full overflow-hidden bg-beige-200 inline-flex items-center justify-center',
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
        imgWrap.replaceWith(fallbackInner);
      },
      { once: true },
    );
    imgWrap.appendChild(img);
    outer.appendChild(imgWrap);
  }

  if (frameItem?.crown) {
    outer.appendChild(
      el('span', {
        className:
          'pointer-events-none absolute -top-2 -right-1 text-[10px] leading-none drop-shadow',
        text: '👑',
      }),
    );
  }

  return outer;
}

export function renderStyledDisplayName(
  displayName: string,
  cosmetics?: EquippedCosmetics | null,
  baseClass = 'text-xs font-black text-beige-900 truncate',
): HTMLElement {
  const span = el('span', {
    className: baseClass,
    text: displayName,
  });

  const styleItem = getRewardById(cosmetics?.nameStyleId);
  if (styleItem && styleItem.category === 'name_style') {
    if (styleItem.isGradient && styleItem.gradientCss) {
      span.classList.add('styled-user-name--grad');
      span.style.setProperty('--ns-grad-light', styleItem.gradientCss);
      span.style.setProperty(
        '--ns-grad-dark',
        styleItem.darkGradientCss || styleItem.gradientCss,
      );
    } else if (styleItem.colorCss) {
      span.classList.add('styled-user-name--solid');
      span.style.setProperty('--ns-color-light', styleItem.colorCss);
      span.style.setProperty(
        '--ns-color-dark',
        styleItem.darkColorCss || styleItem.colorCss,
      );
    }
  }

  return span;
}

export function renderUserTitleBadge(
  cosmetics?: EquippedCosmetics | null,
  compact = false,
): HTMLElement | null {
  const titleItem = getRewardById(cosmetics?.titleId);
  if (!titleItem || titleItem.category !== 'title') return null;

  const badge = el('span', {
    className: compact
      ? 'inline-flex items-center rounded-full px-1.5 py-0.2 text-[9px] font-black leading-tight shrink-0 max-w-full truncate'
      : 'inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-black leading-tight shrink-0 max-w-full truncate',
    text: titleItem.badgeText || titleItem.label.replace(/^(目玉|最高峰)?称号：/, ''),
  });

  if (titleItem.bg) {
    badge.style.background = titleItem.bg;
  }
  if (titleItem.border) {
    badge.style.border = `1px solid ${titleItem.border}`;
  }
  if (titleItem.text) {
    badge.style.color = titleItem.text;
  }
  if (titleItem.shiny) {
    badge.style.boxShadow = '0 0 8px rgba(250, 204, 21, 0.32)';
  }
  if (titleItem.animated) {
    badge.classList.add('cosmetic-pulse-badge');
  }

  return badge;
}
