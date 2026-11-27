import { fetchArchives } from '../../api/edgeApi';
import type { ArchiveItem } from '../../types/models';
import { clearChildren, el } from '../../utils/dom';
import { formatJstDateTime } from '../../utils/time';
import { showToast } from '../layout/ToastAndConfetti';

type ArchiveViewMode = 'detail' | 'grid';

export async function openArchiveModal(): Promise<void> {
  const overlay = el('div', {
    className:
      'fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto',
  });

  let timerId: number | null = null;
  const stopPlay = () => {
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };

  const close = () => {
    stopPlay();
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  };
  window.addEventListener('keydown', onKeyDown);

  const modeSwitchWrap = el('div', { className: 'flex items-center gap-1.5' });

  const closeBtn = el('button', {
    className:
      'rounded-xl bg-beige-200 hover:bg-beige-300 px-3 py-1.5 text-xs font-bold text-beige-900',
    text: '✕ 閉じる',
    attrs: { type: 'button' },
  });
  closeBtn.addEventListener('click', close);

  const bodyArea = el('div', {
    className: 'py-10 text-center text-sm font-bold text-beige-700',
    text: 'アーカイブを読み込んでいます...',
  });

  const modal = el('div', {
    className:
      'w-full max-w-4xl max-h-[92dvh] rounded-3xl bg-beige-50 border-2 border-beige-300 shadow-board p-4 sm:p-6 flex flex-col gap-3 my-auto',
    children: [
      el('div', {
        className: 'flex items-center justify-between gap-2 flex-wrap shrink-0',
        children: [
          el('h2', {
            className: 'text-base sm:text-lg font-black text-beige-900',
            text: '過去ボードのアーカイブ',
          }),
          el('div', {
            className: 'flex items-center gap-2',
            children: [modeSwitchWrap, closeBtn],
          }),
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
    // 古い順（0=最古, length-1=最新）
    const chronological: ArchiveItem[] = [...res.archives].reverse();
    clearChildren(bodyArea);

    if (chronological.length === 0) {
      bodyArea.appendChild(
        el('p', {
          className: 'text-sm text-beige-700 py-8',
          text: '保存されたアーカイブはまだありません。毎日20時の定期保存が実行されるとここに追加されます。',
        }),
      );
      return;
    }

    let viewMode: ArchiveViewMode = 'detail';
    let index = chronological.length - 1;
    let zoom = 1;
    let panX = 0;
    let panY = 0;

    const detailTabBtn = el('button', {
      attrs: { type: 'button' },
      text: '🔍 1枚ずつ細かく見る',
    });
    const gridTabBtn = el('button', {
      attrs: { type: 'button' },
      text: `🗂️ 一覧から選ぶ（${chronological.length}枚）`,
    });

    const syncModeButtons = () => {
      detailTabBtn.className =
        viewMode === 'detail'
          ? 'rounded-xl bg-nashi-700 text-white px-3 py-1.5 text-xs font-black'
          : 'rounded-xl bg-beige-200 text-beige-800 px-3 py-1.5 text-xs font-bold';
      gridTabBtn.className =
        viewMode === 'grid'
          ? 'rounded-xl bg-nashi-700 text-white px-3 py-1.5 text-xs font-black'
          : 'rounded-xl bg-beige-200 text-beige-800 px-3 py-1.5 text-xs font-bold';
    };

    modeSwitchWrap.appendChild(detailTabBtn);
    modeSwitchWrap.appendChild(gridTabBtn);

    // 詳細ビューア要素
    const detailContainer = el('div', {
      className: 'flex-1 min-h-0 flex flex-col gap-2.5 overflow-hidden',
    });

    const gridContainer = el('div', {
      className:
        'hidden flex-1 min-h-0 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 p-1',
    });

    const viewport = el('div', {
      className:
        'no-callout relative w-full h-[50dvh] sm:h-[56dvh] rounded-2xl border-2 border-beige-300 bg-black/25 overflow-hidden flex items-center justify-center touch-none select-none',
    });

    const previewImg = el('img', {
      className:
        'max-w-full max-h-full object-contain rounded-lg shadow-soft transition-transform duration-75 will-change-transform pointer-events-none',
      attrs: { alt: 'アーカイブボード画像', decoding: 'async' },
    });
    viewport.appendChild(previewImg);

    const applyTransform = () => {
      if (zoom <= 1) {
        panX = 0;
        panY = 0;
        viewport.style.cursor = 'zoom-in';
      } else {
        viewport.style.cursor = 'grab';
      }
      previewImg.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
      zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    };

    // ズーム中ドラッグ移動（細かい文字や隅の投稿まで自由に見られる）
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let originPanX = 0;
    let originPanY = 0;

    viewport.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      originPanX = panX;
      originPanY = panY;
      viewport.setPointerCapture(e.pointerId);
      if (zoom > 1) viewport.style.cursor = 'grabbing';
    });

    viewport.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
      if (zoom <= 1) return;
      const maxOffset = ((zoom - 1) * Math.max(viewport.clientWidth, viewport.clientHeight)) * 0.65;
      panX = Math.max(-maxOffset, Math.min(maxOffset, originPanX + dx));
      panY = Math.max(-maxOffset, Math.min(maxOffset, originPanY + dy));
      previewImg.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
    });

    const endDrag = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      if (viewport.hasPointerCapture(e.pointerId)) {
        viewport.releasePointerCapture(e.pointerId);
      }
      // クリックのみ（ドラッグなし）で 100% ⇔ 200% クイック拡大切替
      if (!moved) {
        zoom = zoom === 1 ? 2 : 1;
      }
      applyTransform();
    };
    viewport.addEventListener('pointerup', endDrag);
    viewport.addEventListener('pointercancel', endDrag);

    // マウスホイールでのズーム対応
    viewport.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.25 : -0.25;
        zoom = Math.min(3, Math.max(1, Math.round((zoom + delta) * 100) / 100));
        applyTransform();
      },
      { passive: false },
    );

    // ズーム操作バー
    const zoomLabel = el('span', {
      className: 'text-xs font-black text-beige-900 w-12 text-center',
      text: '100%',
    });

    const zoomOutBtn = el('button', {
      className: 'rounded-lg bg-beige-200 hover:bg-beige-300 px-2.5 py-1 text-xs font-black text-beige-900',
      text: '−',
      attrs: { type: 'button', title: '縮小' },
    });
    zoomOutBtn.addEventListener('click', () => {
      zoom = Math.max(1, Math.round((zoom - 0.5) * 100) / 100);
      applyTransform();
    });

    const zoomInBtn = el('button', {
      className: 'rounded-lg bg-beige-200 hover:bg-beige-300 px-2.5 py-1 text-xs font-black text-beige-900',
      text: '＋ 拡大',
      attrs: { type: 'button', title: '拡大' },
    });
    zoomInBtn.addEventListener('click', () => {
      zoom = Math.min(3, Math.round((zoom + 0.5) * 100) / 100);
      applyTransform();
    });

    const resetZoomBtn = el('button', {
      className: 'rounded-lg bg-beige-150 border border-beige-300 px-2.5 py-1 text-[11px] font-bold text-beige-800',
      text: '全体に戻す',
      attrs: { type: 'button' },
    });
    resetZoomBtn.addEventListener('click', () => {
      zoom = 1;
      applyTransform();
    });

    // 前後1枚送り＆情報行
    const prevBtn = el('button', {
      className:
        'rounded-xl bg-beige-200 hover:bg-beige-300 disabled:opacity-40 px-3 py-1.5 text-xs font-black text-beige-900 transition',
      text: '◀ 前の1枚',
      attrs: { type: 'button' },
    });

    const nextBtn = el('button', {
      className:
        'rounded-xl bg-beige-200 hover:bg-beige-300 disabled:opacity-40 px-3 py-1.5 text-xs font-black text-beige-900 transition',
      text: '次の1枚 ▶',
      attrs: { type: 'button' },
    });

    const infoLabel = el('div', { className: 'text-center leading-tight' });

    // タイムラプスコントロール
    const slider = el('input', {
      className: 'flex-1 accent-nashi-700',
      attrs: {
        type: 'range',
        min: '0',
        max: String(chronological.length - 1),
        value: String(index),
      },
    });

    const playBtn = el('button', {
      className:
        'shrink-0 rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-500 text-white font-black px-3.5 py-1.5 text-xs shadow-sm',
      text: '▶ タイムラプス',
      attrs: { type: 'button' },
    });

    const renderFrame = (idx: number, keepZoom = false) => {
      index = Math.max(0, Math.min(chronological.length - 1, idx));
      const item = chronological[index];
      if (item.signed_url) {
        previewImg.src = item.signed_url;
      }
      if (!keepZoom) {
        zoom = 1;
        applyTransform();
      }
      clearChildren(infoLabel);
      infoLabel.appendChild(
        el('p', {
          className: 'text-xs sm:text-sm font-black text-beige-900',
          text: `${index + 1} / ${chronological.length}枚目 — ${item.snapshot_date_jst}（投稿数: ${item.post_count}件）`,
        }),
      );
      infoLabel.appendChild(
        el('p', {
          className: 'text-[11px] font-bold text-beige-700',
          text: `保存日時: ${formatJstDateTime(item.created_at)} ｜ 画像タップまたは「＋拡大」で最大300%まで拡大・ドラッグ移動できます`,
        }),
      );

      prevBtn.disabled = index <= 0;
      nextBtn.disabled = index >= chronological.length - 1;
      slider.value = String(index);
    };

    prevBtn.addEventListener('click', () => {
      stopPlay();
      playBtn.textContent = '▶ タイムラプス';
      renderFrame(index - 1);
    });

    nextBtn.addEventListener('click', () => {
      stopPlay();
      playBtn.textContent = '▶ タイムラプス';
      renderFrame(index + 1);
    });

    slider.addEventListener('input', () => {
      stopPlay();
      playBtn.textContent = '▶ タイムラプス';
      renderFrame(Number(slider.value));
    });

    playBtn.addEventListener('click', () => {
      if (timerId !== null) {
        stopPlay();
        playBtn.textContent = '▶ タイムラプス';
        return;
      }
      if (index >= chronological.length - 1) renderFrame(0);
      playBtn.textContent = '⏸ 停止';
      timerId = window.setInterval(() => {
        if (index + 1 >= chronological.length) {
          stopPlay();
          playBtn.textContent = '▶ タイムラプス';
          return;
        }
        renderFrame(index + 1);
      }, 950);
    });

    detailContainer.appendChild(viewport);
    detailContainer.appendChild(
      el('div', {
        className: 'flex items-center justify-between gap-2 flex-wrap',
        children: [
          prevBtn,
          el('div', {
            className: 'flex items-center gap-1.5',
            children: [zoomOutBtn, zoomLabel, zoomInBtn, resetZoomBtn],
          }),
          nextBtn,
        ],
      }),
    );
    detailContainer.appendChild(infoLabel);
    detailContainer.appendChild(
      el('div', {
        className: 'flex items-center gap-3 pt-1',
        children: [playBtn, slider],
      }),
    );

    // 一覧グリッド構築（新しい順に表示し、クリックした1枚を詳細ビューで開く）
    const buildGrid = () => {
      clearChildren(gridContainer);
      for (let i = chronological.length - 1; i >= 0; i--) {
        const item = chronological[i];
        const cardBtn = el('button', {
          className: `rounded-2xl border-2 p-2 flex flex-col gap-1.5 text-left transition hover:border-nashi-500 ${
            i === index
              ? 'border-nashi-600 bg-nashi-50'
              : 'border-beige-300 bg-beige-150'
          }`,
          attrs: { type: 'button' },
          children: [
            item.signed_url
              ? el('img', {
                  className: 'w-full aspect-square object-cover rounded-xl bg-beige-200',
                  attrs: {
                    src: item.signed_url,
                    alt: `${item.snapshot_date_jst} のボード`,
                    loading: 'lazy',
                    decoding: 'async',
                  },
                })
              : el('div', {
                  className: 'w-full aspect-square rounded-xl bg-beige-200',
                }),
            el('div', {
              className: 'px-0.5',
              children: [
                el('p', {
                  className: 'text-xs font-black text-beige-900',
                  text: item.snapshot_date_jst,
                }),
                el('p', {
                  className: 'text-[10px] font-bold text-beige-700',
                  text: `${formatJstDateTime(item.created_at).slice(11)} / ${item.post_count}件`,
                }),
              ],
            }),
          ],
        });
        cardBtn.addEventListener('click', () => {
          stopPlay();
          playBtn.textContent = '▶ タイムラプス';
          renderFrame(i);
          switchMode('detail');
        });
        gridContainer.appendChild(cardBtn);
      }
    };

    const switchMode = (nextMode: ArchiveViewMode) => {
      viewMode = nextMode;
      syncModeButtons();
      if (viewMode === 'detail') {
        gridContainer.classList.add('hidden');
        detailContainer.classList.remove('hidden');
      } else {
        stopPlay();
        playBtn.textContent = '▶ タイムラプス';
        buildGrid();
        detailContainer.classList.add('hidden');
        gridContainer.classList.remove('hidden');
      }
    };

    detailTabBtn.addEventListener('click', () => switchMode('detail'));
    gridTabBtn.addEventListener('click', () => switchMode('grid'));

    bodyArea.className = 'flex-1 min-h-0 flex flex-col overflow-hidden';
    bodyArea.appendChild(detailContainer);
    bodyArea.appendChild(gridContainer);

    syncModeButtons();
    renderFrame(index);
  } catch {
    showToast('アーカイブの読み込みに失敗しました。', 'error');
    close();
  }
}
