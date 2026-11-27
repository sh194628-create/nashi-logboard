import { fetchArchives } from '../../api/edgeApi';
import type { ArchiveItem } from '../../types/models';
import { clearChildren, el } from '../../utils/dom';
import { showToast } from '../layout/ToastAndConfetti';

export async function openArchiveModal(): Promise<void> {
  const overlay = el('div', {
    className:
      'fixed inset-0 z-50 bg-beige-900/55 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto',
  });

  let timerId: number | null = null;
  const stopPlay = () => {
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
  };
  const close = () => {
    stopPlay();
    overlay.remove();
  };

  const bodyArea = el('div', {
    className: 'py-8 text-center text-sm font-bold text-beige-700',
    text: 'アーカイブを読み込んでいます...',
  });

  const closeBtn = el('button', {
    className: 'rounded-xl bg-beige-200 hover:bg-beige-300 px-3 py-1.5 text-xs font-bold text-beige-900',
    text: '閉じる',
    attrs: { type: 'button' },
  });
  closeBtn.addEventListener('click', close);

  const modal = el('div', {
    className:
      'w-full max-w-2xl rounded-3xl bg-beige-50 border-2 border-beige-300 shadow-board p-5 sm:p-6 flex flex-col gap-4 my-auto',
    children: [
      el('div', {
        className: 'flex items-center justify-between gap-2',
        children: [
          el('h2', { className: 'text-lg font-black text-beige-900', text: '過去ボードのアーカイブ' }),
          closeBtn,
        ],
      }),
      bodyArea,
    ],
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  overlay.appendChild(modal);
  document.body.appendChild(overlay);

  try {
    const res = await fetchArchives();
    // タイムラプス再生のため古い順に並べる
    const list: ArchiveItem[] = [...res.archives].reverse();
    clearChildren(bodyArea);

    if (list.length === 0) {
      bodyArea.appendChild(
        el('p', {
          className: 'text-sm text-beige-700 py-8',
          text: '保存されたアーカイブはまだありません。定期投稿が実行されるとここに追加されます。',
        }),
      );
      return;
    }

    let index = list.length - 1;

    const previewImg = el('img', {
      className:
        'w-full max-w-[440px] aspect-square mx-auto rounded-2xl border-2 border-beige-300 bg-white object-contain shadow-soft',
      attrs: { alt: 'アーカイブボード画像' },
    });

    const dateLabel = el('p', { className: 'text-sm font-black text-beige-900 text-center' });

    const slider = el('input', {
      className: 'w-full accent-nashi-700',
      attrs: { type: 'range', min: '0', max: String(list.length - 1), value: String(index) },
    });

    const playBtn = el('button', {
      className:
        'rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-500 text-white font-black px-4 py-2 text-xs shadow-soft',
      text: '▶ タイムラプス再生',
      attrs: { type: 'button' },
    });

    const renderFrame = (idx: number) => {
      index = idx;
      const item = list[idx];
      if (item.signed_url) {
        previewImg.src = item.signed_url;
      }
      dateLabel.textContent = `${item.snapshot_date_jst}（投稿数: ${item.post_count}件）${item.caption ? ` — ${item.caption}` : ''}`;
      slider.value = String(idx);
    };

    slider.addEventListener('input', () => {
      stopPlay();
      playBtn.textContent = '▶ タイムラプス再生';
      renderFrame(Number(slider.value));
    });

    playBtn.addEventListener('click', () => {
      if (timerId !== null) {
        stopPlay();
        playBtn.textContent = '▶ タイムラプス再生';
        return;
      }
      if (index >= list.length - 1) renderFrame(0);
      playBtn.textContent = '⏸ 一時停止';
      timerId = window.setInterval(() => {
        if (index + 1 >= list.length) {
          stopPlay();
          playBtn.textContent = '▶ タイムラプス再生';
          return;
        }
        renderFrame(index + 1);
      }, 950);
    });

    const thumbs = el('div', { className: 'flex gap-2 overflow-x-auto pb-1' });
    list.forEach((item, i) => {
      const btn = el('button', {
        className:
          'shrink-0 rounded-xl border-2 border-beige-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-beige-800 hover:border-nashi-600 transition',
        text: item.snapshot_date_jst,
        attrs: { type: 'button' },
      });
      btn.addEventListener('click', () => {
        stopPlay();
        playBtn.textContent = '▶ タイムラプス再生';
        renderFrame(i);
      });
      thumbs.appendChild(btn);
    });

    bodyArea.className = 'flex flex-col gap-3';
    bodyArea.appendChild(previewImg);
    bodyArea.appendChild(dateLabel);
    bodyArea.appendChild(
      el('div', {
        className: 'flex items-center gap-3',
        children: [playBtn, slider],
      }),
    );
    bodyArea.appendChild(thumbs);

    renderFrame(index);
  } catch {
    showToast('アーカイブの読み込みに失敗しました。', 'error');
    close();
  }
}
