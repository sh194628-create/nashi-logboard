import type { BoardPost } from '../../types/models';
import { renderUserAvatar } from '../../utils/avatar';
import { el } from '../../utils/dom';
import { createNativeDialog, nextUiId } from '../../utils/modernUi';
import { formatJstDateTime } from '../../utils/time';

export function openImageLightboxModal(post: BoardPost): void {
  if (!post.signed_image_url) return;

  const titleId = nextUiId('lightbox-title');
  const dlg = createNativeDialog({
    className: 'max-w-3xl',
    closedby: 'any',
    labelledBy: titleId,
  });

  const closeBtn = el('button', {
    className:
      'nashi-btn-transition nashi-touch-target inline-flex items-center justify-center rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 text-beige-900 px-3.5 text-xs font-black shrink-0',
    text: '✕ 閉じる',
    attrs: { type: 'button', 'aria-label': '拡大表示を閉じる' },
  });
  closeBtn.addEventListener('click', () => dlg.close('dismiss'));

  const isDraw = post.post_type === 'draw';
  const paperBg = isDraw && (post.deco_id === 'paper' || Boolean(post.meta?.paperBg));

  const imgStage = el('div', {
    className: `w-full rounded-2xl flex items-center justify-center p-3 sm:p-4 overflow-hidden ${
      isDraw
        ? paperBg
          ? 'bg-[#FFFDF5] border-2 border-[#E5D8BF]'
          : 'lightbox-draw-stage border border-beige-300'
        : 'bg-beige-900/15 border border-beige-300'
    }`,
  });

  const img = el('img', {
    className: 'max-h-[66dvh] max-w-full w-auto h-auto object-contain rounded-lg select-none',
    attrs: {
      src: post.signed_image_url,
      alt: post.body_text ? `投稿画像: ${post.body_text}` : '拡大画像',
    },
  });
  imgStage.appendChild(img);

  const captionText = post.body_text.trim();

  const panel = el('div', {
    className: 'nashi-modal-panel',
    children: [
      el('div', {
        className: 'nashi-modal-header flex-wrap',
        children: [
          el('div', {
            className: 'flex items-center gap-2 flex-wrap min-w-0',
            children: [
              el('span', {
                className:
                  'rounded-full bg-nashi-100 border border-nashi-300 text-nashi-800 px-2.5 py-0.5 text-xs font-black',
                text: isDraw ? '手書き' : '画像',
              }),
              renderUserAvatar(post.author_name, post.author_avatar_url, 'w-7 h-7 text-xs'),
              el('h2', {
                className: 'text-sm font-black text-beige-900 truncate',
                text: post.author_name,
                attrs: { id: titleId },
              }),
              el('span', {
                className: 'text-xs text-beige-700 font-bold tabular-nums',
                text: formatJstDateTime(post.created_at),
              }),
            ],
          }),
          closeBtn,
        ],
      }),
      el('div', {
        className: 'nashi-modal-body flex flex-col gap-3',
        children: [
          imgStage,
          captionText
            ? el('p', {
                className:
                  'rounded-xl bg-beige-150 border border-beige-300 px-4 py-3 text-sm font-bold text-beige-900 whitespace-pre-wrap break-words leading-relaxed',
                text: captionText,
              })
            : null,
        ],
      }),
    ],
  });

  dlg.dialog.appendChild(panel);
  dlg.show();
}
