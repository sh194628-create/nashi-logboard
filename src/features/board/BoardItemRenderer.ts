import { GAME_CONFIG } from '../../config/gameConfig';
import type { BoardPost, DraftPost } from '../../types/models';
import { clearChildren, el } from '../../utils/dom';

function applyStickyPattern(card: HTMLElement, pattern: string | undefined): void {
  switch (pattern) {
    case 'grid':
      card.style.backgroundImage =
        'linear-gradient(to right, rgba(60,100,150,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(60,100,150,0.12) 1px, transparent 1px)';
      card.style.backgroundSize = '18px 18px';
      break;
    case 'lined':
      card.style.backgroundImage =
        'repeating-linear-gradient(to bottom, transparent 0px, transparent 27px, rgba(120,100,80,0.22) 28px)';
      break;
    case 'dots':
      card.style.backgroundImage =
        'radial-gradient(rgba(140,80,110,0.20) 1.5px, transparent 1.5px)';
      card.style.backgroundSize = '14px 14px';
      break;
    case 'kraft':
      card.style.backgroundImage =
        'radial-gradient(rgba(90,60,30,0.10) 1px, transparent 1px), linear-gradient(135deg, rgba(255,255,255,0.12), rgba(0,0,0,0.04))';
      card.style.backgroundSize = '12px 12px, 100% 100%';
      break;
    case 'chalk':
      card.style.boxShadow = 'inset 0 0 0 3px #8B693E, 0 8px 20px rgba(0,0,0,0.25)';
      break;
    case 'stars':
      card.style.backgroundImage =
        'radial-gradient(rgba(255,255,220,0.55) 1.2px, transparent 1.2px), radial-gradient(rgba(180,210,255,0.35) 1px, transparent 1px)';
      card.style.backgroundSize = '26px 26px, 17px 17px';
      card.style.backgroundPosition = '0 0, 9px 11px';
      break;
    case 'holo':
      card.style.backgroundImage =
        'linear-gradient(135deg, rgba(255,210,245,0.65) 0%, rgba(210,240,255,0.65) 50%, rgba(230,255,210,0.65) 100%)';
      break;
    case 'goldleaf':
      card.style.backgroundImage =
        'radial-gradient(rgba(218,165,32,0.32) 1.5px, transparent 1.5px), linear-gradient(135deg, rgba(255,250,220,0.8), rgba(250,235,175,0.85))';
      card.style.backgroundSize = '20px 20px, 100% 100%';
      break;
    default:
      break;
  }
}

interface CardModeBadgeOptions {
  capturedTimeLabel?: string | null;
  replyToAuthor?: string | null;
}

function createReplyBadgeEl(replyToAuthor?: string | null): HTMLElement | null {
  const clean = (replyToAuthor ?? '').trim();
  if (!clean) return null;
  const shortName = [...clean].slice(0, 12).join('');
  return el('span', {
    className: 'twitter-reply-badge',
    text: `↩ ${shortName}`,
  });
}

function buildTextNode(
  bodyText: string,
  sizeTier: 'sm' | 'md' | 'lg',
  decoId: string,
  badgeOpts?: CardModeBadgeOptions,
): HTMLElement {
  const spec = GAME_CONFIG.sizeSpecs.text[sizeTier] ?? GAME_CONFIG.sizeSpecs.text.md;
  const deco =
    GAME_CONFIG.decorations.sticky.find((d) => d.id === decoId) ??
    GAME_CONFIG.decorations.sticky[0];

  const card = el('div', {
    className: `sticky-card relative ${deco.styleClass}`,
    text: bodyText,
  });
  card.style.backgroundColor = deco.bg;
  card.style.borderColor = deco.border;
  card.style.color = deco.text;
  applyStickyPattern(card, deco.pattern);

  card.style.fontSize = `${spec.fontSize}px`;
  card.style.maxWidth = `${spec.maxWidth}px`;
  card.style.minWidth = `${Math.round(spec.maxWidth * 0.55)}px`;
  card.style.padding = `${spec.padding}px`;

  const replyBadge = createReplyBadgeEl(badgeOpts?.replyToAuthor);
  if (replyBadge) {
    card.appendChild(replyBadge);
  }
  return card;
}

function buildImageNode(
  imageUrl: string | null,
  caption: string,
  sizeTier: 'sm' | 'md' | 'lg',
  decoId: string,
  onImageError?: () => void,
  badgeOpts?: CardModeBadgeOptions,
  deferImageSrc = false,
): HTMLElement {
  const spec = GAME_CONFIG.sizeSpecs.media[sizeTier] ?? GAME_CONFIG.sizeSpecs.media.md;
  const frame =
    GAME_CONFIG.decorations.frame.find((f) => f.id === decoId) ??
    GAME_CONFIG.decorations.frame[0];

  const wrapper = el('div', {
    className: `photo-card ${frame.styleClass}`,
  });
  wrapper.style.width = `${spec.width}px`;

  if (frame.frameBg) {
    wrapper.style.backgroundColor = frame.frameBg;
    wrapper.style.padding = frame.captionMode === 'inside' ? '10px 10px 14px' : '8px';
    wrapper.style.borderRadius = '10px';
  }
  if (frame.frameBorder) {
    wrapper.style.border = `3px solid ${frame.frameBorder}`;
  }
  if (frame.tapeColor) {
    const tape = el('span', {
      className: 'pointer-events-none block mx-auto -mt-4 mb-1.5 w-16 h-4 rounded-sm opacity-85',
    });
    tape.style.backgroundColor = frame.tapeColor;
    wrapper.appendChild(tape);
  }

  const replyBadge = createReplyBadgeEl(badgeOpts?.replyToAuthor);
  if (replyBadge) {
    wrapper.appendChild(replyBadge);
  }

  const photoBox = el('div', { className: 'relative w-full' });

  if (imageUrl) {
    const attrs: Record<string, string> = {
      alt: caption ? `投稿画像: ${caption}` : '投稿画像',
      draggable: 'false',
      decoding: 'async',
    };
    if (deferImageSrc) {
      attrs['data-pending-src'] = imageUrl;
    } else {
      attrs.src = imageUrl;
      attrs.loading = 'lazy';
    }
    const img = el('img', { attrs });
    if (onImageError) {
      img.addEventListener('error', onImageError, { once: true });
    }
    photoBox.appendChild(img);
  } else {
    const placeholder = el('div', {
      className:
        'w-full aspect-square bg-beige-200 rounded flex items-center justify-center text-beige-700 text-sm font-bold',
      text: '画像読み込み中',
    });
    photoBox.appendChild(placeholder);
  }

  if (badgeOpts?.capturedTimeLabel) {
    photoBox.appendChild(
      el('span', {
        className: 'setlog-time-badge',
        text: badgeOpts.capturedTimeLabel,
      }),
    );
  }

  wrapper.appendChild(photoBox);

  const trimmed = caption.trim();
  if (trimmed) {
    const captionEl = el('p', {
      className: frame.captionMode === 'inside' ? 'caption-inside' : 'caption-attached',
      text: trimmed,
    });
    if (frame.frameBg && (frame.frameBg.startsWith('#1') || frame.frameBg.startsWith('#0'))) {
      captionEl.style.color = '#F3F4F6';
    }
    wrapper.appendChild(captionEl);
  }

  return wrapper;
}

function buildDrawNode(
  imageUrl: string | null,
  sizeTier: 'sm' | 'md' | 'lg',
  paperBg: boolean,
  onImageError?: () => void,
  deferImageSrc = false,
): HTMLElement {
  const spec = GAME_CONFIG.sizeSpecs.media[sizeTier] ?? GAME_CONFIG.sizeSpecs.media.md;
  const wrapper = el('div', {
    className: paperBg ? 'draw-card draw-paper' : 'draw-card',
  });
  wrapper.style.width = `${spec.width}px`;

  if (imageUrl) {
    const attrs: Record<string, string> = {
      alt: '手書き投稿',
      draggable: 'false',
      decoding: 'async',
    };
    if (deferImageSrc) {
      attrs['data-pending-src'] = imageUrl;
    } else {
      attrs.src = imageUrl;
      attrs.loading = 'lazy';
    }
    const img = el('img', { attrs });
    if (onImageError) {
      img.addEventListener('error', onImageError, { once: true });
    }
    wrapper.appendChild(img);
  }
  return wrapper;
}

export function populateDraftInnerContent(container: HTMLElement, draft: DraftPost): void {
  clearChildren(container);
  const badgeOpts: CardModeBadgeOptions = {
    capturedTimeLabel: draft.boardMode === 'setlog' ? draft.capturedTimeLabel ?? null : null,
    replyToAuthor: draft.replyToAuthor ?? null,
  };
  if (draft.post_type === 'text') {
    container.appendChild(buildTextNode(draft.body_text, draft.size_tier, draft.deco_id, badgeOpts));
  } else if (draft.post_type === 'image') {
    container.appendChild(
      buildImageNode(
        draft.previewUrl ?? null,
        draft.body_text,
        draft.size_tier,
        draft.deco_id,
        undefined,
        badgeOpts,
      ),
    );
  } else {
    container.appendChild(
      buildDrawNode(draft.previewUrl ?? null, draft.size_tier, draft.deco_id === 'paper'),
    );
  }
}

export function renderCommittedPostElement(
  post: BoardPost,
  isInspected: boolean,
  isNewlyStamped: boolean,
  onSelect: (post: BoardPost) => void,
  onImageError: (post: BoardPost) => void,
  deferImageSrc = false,
): HTMLElement {
  const item = el('div', {
    className: `board-item board-item-fixed${isInspected ? ' is-inspected' : ''}${isNewlyStamped ? ' animate-stamp' : ''}`,
    attrs: {
      'data-post-id': post.id,
      role: 'button',
      tabindex: '0',
      'aria-label': `${post.author_name}の投稿を確認`,
    },
  });

  item.style.left = `${post.pos_x}px`;
  item.style.top = `${post.pos_y}px`;
  item.style.zIndex = String(post.z_index);
  item.style.setProperty('--post-rot', `${post.rotation}deg`);

  const badgeOpts: CardModeBadgeOptions = {
    capturedTimeLabel:
      post.meta?.board_mode === 'setlog' && typeof post.meta?.captured_time_label === 'string'
        ? post.meta.captured_time_label
        : null,
    replyToAuthor:
      typeof post.meta?.reply_to_author === 'string' ? post.meta.reply_to_author : null,
  };

  if (post.post_type === 'text') {
    item.appendChild(buildTextNode(post.body_text, post.size_tier, post.deco_id, badgeOpts));
  } else if (post.post_type === 'image') {
    item.appendChild(
      buildImageNode(
        post.signed_image_url,
        post.body_text,
        post.size_tier,
        post.deco_id,
        () => onImageError(post),
        badgeOpts,
        deferImageSrc,
      ),
    );
  } else {
    const paperBg = post.deco_id === 'paper' || Boolean(post.meta?.paperBg);
    item.appendChild(
      buildDrawNode(
        post.signed_image_url,
        post.size_tier,
        paperBg,
        () => onImageError(post),
        deferImageSrc,
      ),
    );
  }

  item.addEventListener('click', (e) => {
    e.stopPropagation();
    onSelect(post);
  });
  item.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect(post);
    }
  });

  return item;
}

export function renderDraftPostElement(draft: DraftPost): HTMLElement {
  const item = el('div', {
    className: 'board-item board-item-draft',
    attrs: { 'data-draft': 'true' },
  });

  item.style.left = `${draft.pos_x}px`;
  item.style.top = `${draft.pos_y}px`;
  item.style.zIndex = '999999';
  item.style.setProperty('--post-rot', `${draft.rotation}deg`);
  populateDraftInnerContent(item, draft);

  return item;
}
