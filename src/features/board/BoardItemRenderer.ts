import { GAME_CONFIG } from '../../config/gameConfig';
import type { BoardPost, DraftPost } from '../../types/models';
import { clearChildren, el } from '../../utils/dom';

function buildTextNode(
  bodyText: string,
  sizeTier: 'sm' | 'md' | 'lg',
  decoId: string,
): HTMLElement {
  const spec = GAME_CONFIG.sizeSpecs.text[sizeTier] ?? GAME_CONFIG.sizeSpecs.text.md;
  const deco =
    GAME_CONFIG.decorations.sticky.find((d) => d.id === decoId) ??
    GAME_CONFIG.decorations.sticky[0];

  const card = el('div', {
    className: `sticky-card ${deco.styleClass}`,
    text: bodyText,
  });
  card.style.fontSize = `${spec.fontSize}px`;
  card.style.maxWidth = `${spec.maxWidth}px`;
  card.style.minWidth = `${Math.round(spec.maxWidth * 0.55)}px`;
  card.style.padding = `${spec.padding}px`;
  return card;
}

function buildImageNode(
  imageUrl: string | null,
  caption: string,
  sizeTier: 'sm' | 'md' | 'lg',
  decoId: string,
  onImageError?: () => void,
): HTMLElement {
  const spec = GAME_CONFIG.sizeSpecs.media[sizeTier] ?? GAME_CONFIG.sizeSpecs.media.md;
  const frame =
    GAME_CONFIG.decorations.frame.find((f) => f.id === decoId) ??
    GAME_CONFIG.decorations.frame[0];

  const wrapper = el('div', {
    className: `photo-card ${frame.styleClass}`,
  });
  wrapper.style.width = `${spec.width}px`;

  if (imageUrl) {
    const img = el('img', {
      attrs: {
        src: imageUrl,
        alt: caption ? `投稿画像: ${caption}` : '投稿画像',
        draggable: 'false',
        loading: 'lazy',
        decoding: 'async',
      },
    });
    if (onImageError) {
      img.addEventListener('error', onImageError, { once: true });
    }
    wrapper.appendChild(img);
  } else {
    const placeholder = el('div', {
      className:
        'w-full aspect-square bg-beige-200 rounded flex items-center justify-center text-beige-700 text-sm font-bold',
      text: '画像読み込み中',
    });
    wrapper.appendChild(placeholder);
  }

  const trimmed = caption.trim();
  if (trimmed) {
    const captionEl = el('p', {
      className: frame.captionMode === 'inside' ? 'caption-inside' : 'caption-attached',
      text: trimmed,
    });
    wrapper.appendChild(captionEl);
  }

  return wrapper;
}

function buildDrawNode(
  imageUrl: string | null,
  sizeTier: 'sm' | 'md' | 'lg',
  paperBg: boolean,
  onImageError?: () => void,
): HTMLElement {
  const spec = GAME_CONFIG.sizeSpecs.media[sizeTier] ?? GAME_CONFIG.sizeSpecs.media.md;
  const wrapper = el('div', {
    className: paperBg ? 'draw-card draw-paper' : 'draw-card',
  });
  wrapper.style.width = `${spec.width}px`;

  if (imageUrl) {
    const img = el('img', {
      attrs: {
        src: imageUrl,
        alt: '手書き投稿',
        draggable: 'false',
        loading: 'lazy',
        decoding: 'async',
      },
    });
    if (onImageError) {
      img.addEventListener('error', onImageError, { once: true });
    }
    wrapper.appendChild(img);
  }
  return wrapper;
}

export function populateDraftInnerContent(container: HTMLElement, draft: DraftPost): void {
  clearChildren(container);
  if (draft.post_type === 'text') {
    container.appendChild(buildTextNode(draft.body_text, draft.size_tier, draft.deco_id));
  } else if (draft.post_type === 'image') {
    container.appendChild(
      buildImageNode(draft.previewUrl ?? null, draft.body_text, draft.size_tier, draft.deco_id),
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

  if (post.post_type === 'text') {
    item.appendChild(buildTextNode(post.body_text, post.size_tier, post.deco_id));
  } else if (post.post_type === 'image') {
    item.appendChild(
      buildImageNode(
        post.signed_image_url,
        post.body_text,
        post.size_tier,
        post.deco_id,
        () => onImageError(post),
      ),
    );
  } else {
    const paperBg = post.deco_id === 'paper' || Boolean(post.meta?.paperBg);
    item.appendChild(
      buildDrawNode(post.signed_image_url, post.size_tier, paperBg, () => onImageError(post)),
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
