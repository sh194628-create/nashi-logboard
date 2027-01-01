import type { BoardPost } from '../../types/models';
import {
  renderStyledDisplayName,
  renderUserAvatar,
  renderUserTitleBadge,
} from '../../utils/avatar';
import { el } from '../../utils/dom';
import { formatJstDateTime } from '../../utils/time';
import { buildLinkedTextFragment, buildUrlPreviewCards } from '../../utils/urlLinks';

const TYPE_LABELS: Record<BoardPost['post_type'], string> = {
  text: '付箋',
  image: '画像',
  draw: '手書き',
};

export function renderInspectBar(
  post: BoardPost | null,
  onClose: () => void,
  onOpenZoom?: (post: BoardPost) => void,
): HTMLElement {
  const wrap = el('div', { className: 'w-full max-w-2xl mx-auto px-2 pb-1' });
  if (!post) {
    wrap.classList.add('hidden');
    return wrap;
  }

  const canZoom =
    (post.post_type === 'image' || post.post_type === 'draw') && Boolean(post.signed_image_url);

  const zoomBtn = canZoom
    ? el('button', {
        className:
          'nashi-btn-transition nashi-touch-target shrink-0 inline-flex items-center justify-center rounded-xl px-3.5 text-xs font-black bg-gradient-to-r from-nashi-700 to-nashi-600 hover:from-nashi-800 hover:to-nashi-700 text-white shadow-sm',
        text: '🔍 拡大して見る',
        attrs: { type: 'button' },
      })
    : null;

  if (zoomBtn && onOpenZoom) {
    zoomBtn.addEventListener('click', () => onOpenZoom(post));
  }

  const closeBtn = el('button', {
    className:
      'nashi-btn-transition nashi-touch-target shrink-0 inline-flex items-center justify-center rounded-xl px-3 text-xs font-bold bg-beige-200 hover:bg-beige-300 border border-beige-300 text-beige-900',
    text: '✕ 閉じる',
    attrs: { type: 'button', 'aria-label': '投稿詳細バーを閉じる' },
  });
  closeBtn.addEventListener('click', onClose);

  const authorBadge = renderUserTitleBadge(post.author_cosmetics, true);
  const boardMode = typeof post.meta?.board_mode === 'string' ? post.meta.board_mode : 'normal';
  const modeTagText =
    boardMode === 'setlog'
      ? `📷 セットログ${typeof post.meta?.captured_time_label === 'string' ? ` (${post.meta.captured_time_label})` : ''}`
      : boardMode === 'twitter'
        ? typeof post.meta?.reply_to_author === 'string'
          ? `💬 Twitter返信 (↩ ${post.meta.reply_to_author})`
          : '💬 Twitterモード'
        : TYPE_LABELS[post.post_type];

  const metaRow = el('div', {
    className: 'flex items-center justify-between gap-2 flex-wrap',
    children: [
      el('div', {
        className: 'flex items-center gap-2 flex-wrap',
        children: [
          el('span', {
            className: 'rounded-full bg-nashi-100 text-nashi-800 px-2.5 py-0.5 text-xs font-black',
            text: modeTagText,
          }),
          renderUserAvatar(
            post.author_name,
            post.author_avatar_url,
            'w-6 h-6 text-[11px]',
            post.author_cosmetics,
          ),
          renderStyledDisplayName(
            post.author_name,
            post.author_cosmetics,
            'text-sm font-black text-beige-900',
          ),
          authorBadge,
          el('span', {
            className: 'text-xs text-beige-700',
            text: formatJstDateTime(post.created_at),
          }),
        ],
      }),
      el('div', {
        className: 'flex items-center gap-1.5',
        children: [zoomBtn, closeBtn],
      }),
    ],
  });

  const trimmedBody = post.body_text.trim();
  const bodyEl = el('p', {
    className:
      'text-sm text-beige-900 font-medium whitespace-pre-wrap break-words leading-relaxed',
  });
  if (trimmedBody) {
    bodyEl.appendChild(buildLinkedTextFragment(trimmedBody));
  } else {
    bodyEl.textContent = post.post_type === 'image' ? '（キャプションなし）' : '（手書き投稿）';
  }
  const urlCardsEl = trimmedBody
    ? buildUrlPreviewCards(trimmedBody, { compact: true, maxCards: 1 })
    : null;

  const card = el('div', {
    className:
      'rounded-2xl bg-beige-50 border-2 border-nashi-500 shadow-soft px-4 py-3 flex flex-col gap-1.5',
    children: [metaRow, bodyEl, urlCardsEl],
  });

  wrap.appendChild(card);
  return wrap;
}
