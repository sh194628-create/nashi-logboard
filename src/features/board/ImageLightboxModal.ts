import type { BoardPost } from '../../types/models';
import { renderUserAvatar } from '../../utils/avatar';
import { el } from '../../utils/dom';
import { formatJstDateTime } from '../../utils/time';

export function openImageLightboxModal(post: BoardPost): void {
  if (!post.signed_image_url) return;

  const overlay = el('div', {
    className:
      'fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6',
  });

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };

  const close = () => {
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  };
  window.addEventListener('keydown', onKeyDown);

  const closeBtn = el('button', {
    className:
      'rounded-xl bg-beige-200 hover:bg-beige-300 text-beige-900 px-3.5 py-1.5 text-xs font-black transition shrink-0',
    text: '✕ 閉じる',
    attrs: { type: 'button' },
  });
  closeBtn.addEventListener('click', close);

  const isDraw = post.post_type === 'draw';
  const paperBg = isDraw && (post.deco_id === 'paper' || Boolean(post.meta?.paperBg));

  const imgStage = el('div', {
    className: `w-full rounded-2xl flex items-center justify-center p-3 sm:p-4 overflow-hidden ${
      isDraw
        ? paperBg
          ? 'bg-[#FFFDF5] border-2 border-[#E5D8BF]'
          : 'lightbox-draw-stage border border-beige-300'
        : 'bg-black/40'
    }`,
  });

  const img = el('img', {
    className: 'max-h-[68dvh] max-w-full w-auto h-auto object-contain rounded-lg select-none',
    attrs: {
      src: post.signed_image_url,
      alt: post.body_text ? `投稿画像: ${post.body_text}` : '拡大画像',
    },
  });
  imgStage.appendChild(img);

  const captionText = post.body_text.trim();

  const card = el('div', {
    className:
      'w-full max-w-3xl rounded-3xl bg-beige-50 border-2 border-beige-300 shadow-board p-4 sm:p-5 flex flex-col gap-3 max-h-[92dvh]',
    children: [
      el('div', {
        className: 'flex items-center justify-between gap-2 flex-wrap',
        children: [
          el('div', {
            className: 'flex items-center gap-2 flex-wrap',
            children: [
              el('span', {
                className:
                  'rounded-full bg-nashi-100 text-nashi-800 px-2.5 py-0.5 text-xs font-black',
                text: isDraw ? '手書き' : '画像',
              }),
              renderUserAvatar(post.author_name, post.author_avatar_url, 'w-6 h-6 text-[11px]'),
              el('span', {
                className: 'text-sm font-black text-beige-900',
                text: post.author_name,
              }),
              el('span', {
                className: 'text-xs text-beige-700 font-bold',
                text: formatJstDateTime(post.created_at),
              }),
            ],
          }),
          closeBtn,
        ],
      }),
      imgStage,
      captionText
        ? el('p', {
            className:
              'rounded-xl bg-beige-150 border border-beige-300 px-3.5 py-2.5 text-sm font-bold text-beige-900 whitespace-pre-wrap break-words',
            text: captionText,
          })
        : null,
    ],
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  overlay.appendChild(card);
  document.body.appendChild(overlay);
}
