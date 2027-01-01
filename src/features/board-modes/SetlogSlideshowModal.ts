// src/features/board-modes/SetlogSlideshowModal.ts
// 1日分のセットログ写真を時系列（4:00〜翌3:59）で自動再生するミニスライドショー

import { formatSetlogSlotLabel } from '../../api/setlogApi';
import type { BoardPost, SetlogInteractionItem } from '../../types/models';
import { renderStyledDisplayName, renderUserAvatar } from '../../utils/avatar';
import { clearChildren, el } from '../../utils/dom';
import { createNativeDialog, nextUiId } from '../../utils/modernUi';

const STAMP_SYMBOLS: Record<string, string> = {
  clap: '👏',
  pear: '🍐',
  sparkle: '✨',
  coffee: '☕',
  zzz_moon: '🌙',
  fire: '🔥',
};

export function openSetlogSlideshowModal(params: {
  dayJst: string;
  posts: BoardPost[];
  interactions: SetlogInteractionItem[];
}): void {
  const sorted = [...params.posts]
    .filter((p) => Boolean(p.signed_image_url))
    .sort((a, b) => {
      const sa = Number(a.meta?.setlog_slot_hour ?? 0);
      const sb = Number(b.meta?.setlog_slot_hour ?? 0);
      if (sa !== sb) return sa - sb;
      return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    });

  if (sorted.length === 0) return;

  const titleId = nextUiId('setlog-slideshow-title');
  let currentIdx = 0;
  let playing = true;
  let timerId: number | null = null;

  const stopTimer = () => {
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
  };

  const dlg = createNativeDialog({
    className: 'max-w-lg',
    closedby: 'any',
    labelledBy: titleId,
    onClose: () => {
      stopTimer();
    },
  });
  const close = () => dlg.close('dismiss');

  const stageHost = el('div', { className: 'flex flex-col gap-3' });
  const progressBar = el('div', {
    className: 'h-1.5 rounded-full bg-gradient-to-r from-nashi-700 to-nashi-400 transition-all',
  });

  const playPauseBtn = el('button', {
    className:
      'nashi-btn-transition min-h-[44px] rounded-xl bg-nashi-700 hover:bg-nashi-600 text-white px-4 py-2 text-xs font-black shadow-sm',
    text: '⏸ 一時停止',
    attrs: { type: 'button' },
  });

  const renderSlide = () => {
    clearChildren(stageHost);
    const post = sorted[currentIdx];
    const slotHour = Number(post.meta?.setlog_slot_hour ?? 4);
    const timeLabel =
      typeof post.meta?.captured_time_label === 'string'
        ? post.meta.captured_time_label
        : formatSetlogSlotLabel(slotHour);

    progressBar.style.width = `${Math.round(((currentIdx + 1) / sorted.length) * 100)}%`;

    const slotInteractions = params.interactions.filter(
      (it) => it.target_user_id === post.user_id && it.slot_hour === slotHour,
    );
    const stampCounts = new Map<string, number>();
    for (const it of slotInteractions) {
      if (it.kind === 'stamp' && it.stamp_id) {
        stampCounts.set(it.stamp_id, (stampCounts.get(it.stamp_id) ?? 0) + 1);
      }
    }

    const stampsRow = el('div', { className: 'flex items-center gap-1.5 flex-wrap' });
    for (const [sid, count] of stampCounts.entries()) {
      stampsRow.appendChild(
        el('span', {
          className:
            'rounded-full bg-nashi-100 border border-nashi-300 px-2 py-0.5 text-xs font-black text-nashi-800',
          text: `${STAMP_SYMBOLS[sid] ?? '🍐'} ${count}`,
        }),
      );
    }

    stageHost.appendChild(
      el('div', {
        className: 'flex items-center justify-between gap-2',
        children: [
          el('div', {
            className: 'flex items-center gap-2 min-w-0',
            children: [
              el('span', {
                className:
                  'rounded-full bg-nashi-700 text-white px-2.5 py-0.5 text-xs font-black tabular-nums',
                text: `📷 ${timeLabel}`,
              }),
              renderUserAvatar(
                post.author_name,
                post.author_avatar_url,
                'w-7 h-7 text-xs',
                post.author_cosmetics,
              ),
              renderStyledDisplayName(
                post.author_name,
                post.author_cosmetics,
                'text-sm font-black text-beige-900 truncate',
              ),
            ],
          }),
          el('span', {
            className: 'text-xs font-black text-beige-700 tabular-nums shrink-0',
            text: `${currentIdx + 1} / ${sorted.length}`,
          }),
        ],
      }),
    );

    stageHost.appendChild(
      el('div', {
        className:
          'relative w-full aspect-square max-h-[54dvh] rounded-2xl bg-[#181512] border-2 border-beige-300 overflow-hidden flex items-center justify-center',
        children: [
          post.signed_image_url
            ? el('img', {
                className: 'max-w-full max-h-full object-contain',
                attrs: { src: post.signed_image_url, alt: `${post.author_name}のセットログ` },
              })
            : null,
        ],
      }),
    );

    if (post.body_text.trim()) {
      stageHost.appendChild(
        el('p', {
          className:
            'rounded-xl bg-white border border-beige-300 px-3 py-2 text-sm font-bold text-beige-900',
          text: post.body_text.trim(),
        }),
      );
    }

    if (stampCounts.size > 0) {
      stageHost.appendChild(stampsRow);
    }
  };

  const restartAutoTimer = () => {
    stopTimer();
    if (!playing) return;
    timerId = window.setInterval(() => {
      currentIdx = (currentIdx + 1) % sorted.length;
      renderSlide();
    }, 2800);
  };

  playPauseBtn.addEventListener('click', () => {
    playing = !playing;
    playPauseBtn.textContent = playing ? '⏸ 一時停止' : '▶ 自動再生';
    restartAutoTimer();
  });

  const prevBtn = el('button', {
    className:
      'nashi-btn-transition min-h-[44px] rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 text-beige-900 px-3.5 py-2 text-xs font-black',
    text: '◀ 前へ',
    attrs: { type: 'button' },
  });
  prevBtn.addEventListener('click', () => {
    currentIdx = (currentIdx - 1 + sorted.length) % sorted.length;
    renderSlide();
    restartAutoTimer();
  });

  const nextBtn = el('button', {
    className:
      'nashi-btn-transition min-h-[44px] rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 text-beige-900 px-3.5 py-2 text-xs font-black',
    text: '次へ ▶',
    attrs: { type: 'button' },
  });
  nextBtn.addEventListener('click', () => {
    currentIdx = (currentIdx + 1) % sorted.length;
    renderSlide();
    restartAutoTimer();
  });

  const closeBtn = el('button', {
    className:
      'nashi-btn-transition nashi-touch-target inline-flex items-center justify-center rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 text-beige-900 px-3 text-xs font-black shrink-0',
    text: '✕ 閉じる',
    attrs: { type: 'button', 'aria-label': 'スライドショーを閉じる' },
  });
  closeBtn.addEventListener('click', close);

  const panel = el('div', {
    className: 'nashi-modal-panel',
    children: [
      el('div', {
        className: 'nashi-modal-header',
        children: [
          el('h2', {
            className: 'text-sm sm:text-base font-black text-beige-900',
            text: `🎞️ ${params.dayJst} セットログ振り返りスライドショー`,
            attrs: { id: titleId },
          }),
          closeBtn,
        ],
      }),
      el('div', {
        className: 'nashi-modal-body flex flex-col gap-3',
        children: [
          el('div', {
            className: 'w-full h-1.5 rounded-full bg-beige-200 overflow-hidden',
            children: [progressBar],
          }),
          stageHost,
        ],
      }),
      el('div', {
        className: 'nashi-modal-footer justify-between',
        attrs: { role: 'toolbar', 'aria-label': 'スライドショー操作' },
        children: [prevBtn, playPauseBtn, nextBtn],
      }),
    ],
  });

  dlg.dialog.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') prevBtn.click();
    else if (e.key === 'ArrowRight') nextBtn.click();
  });

  dlg.dialog.appendChild(panel);
  dlg.show();

  renderSlide();
  restartAutoTimer();
}
