import { fetchArchives } from '../../api/edgeApi';
import type { ArchiveItem } from '../../types/models';
import { clearChildren, el } from '../../utils/dom';
import { createNativeDialog, nextUiId, runViewTransition } from '../../utils/modernUi';
import { formatJstDateTime } from '../../utils/time';
import { showToast } from '../layout/ToastAndConfetti';

type ArchiveViewMode = 'detail' | 'grid';

export async function openArchiveModal(): Promise<void> {
  const titleId = nextUiId('archive-modal-title');

  let timerId: number | null = null;
  const stopPlay = () => {
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
  };

  const dlg = createNativeDialog({
    className: 'max-w-4xl',
    closedby: 'any',
    labelledBy: titleId,
    onClose: () => {
      stopPlay();
    },
  });

  const close = () => dlg.close('dismiss');

  const modeSwitchWrap = el('div', {
    className: 'inline-flex items-center gap-1 rounded-xl bg-beige-200/90 border border-beige-300 p-0.5',
    attrs: { role: 'tablist', 'aria-label': 'アーカイブ表示切替' },
  });

  const closeBtn = el('button', {
    className:
      'nashi-btn-transition nashi-touch-target inline-flex items-center justify-center rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 px-3 text-xs font-black text-beige-900 shrink-0',
    text: '✕ 閉じる',
    attrs: { type: 'button', 'aria-label': 'アーカイブを閉じる' },
  });
  closeBtn.addEventListener('click', close);

  const bodyArea = el('div', {
    className: 'nashi-modal-body py-12 text-center text-sm font-bold text-beige-700',
    text: 'アーカイブを読み込んでいます...',
  });

  const panel = el('div', {
    className: 'nashi-modal-panel',
    children: [
      el('div', {
        className: 'nashi-modal-header flex-wrap',
        children: [
          el('h2', {
            className: 'text-base sm:text-lg font-black text-beige-900',
            text: '過去ボードのアーカイブ',
            attrs: { id: titleId },
          }),
          el('div', {
            className: 'flex items-center gap-2 flex-wrap',
            children: [modeSwitchWrap, closeBtn],
          }),
        ],
      }),
      bodyArea,
    ],
  });

  dlg.dialog.appendChild(panel);
  dlg.show();

  try {
    const res = await fetchArchives();
    // 古い順（0=最古, length-1=最新）
    const chronological: ArchiveItem[] = [...res.archives].reverse();
    clearChildren(bodyArea);

    if (chronological.length === 0) {
      modeSwitchWrap.classList.add('hidden');
      bodyArea.appendChild(
        el('p', {
          className: 'text-sm text-beige-700 py-8 leading-relaxed',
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
      attrs: { type: 'button', role: 'tab', 'aria-selected': 'true' },
      text: '🔍 1枚ずつ',
    });
    const gridTabBtn = el('button', {
      attrs: { type: 'button', role: 'tab', 'aria-selected': 'false' },
      text: `🗂️ 一覧（${chronological.length}）`,
    });

    const syncModeButtons = () => {
      const isDetail = viewMode === 'detail';
      detailTabBtn.setAttribute('aria-selected', isDetail ? 'true' : 'false');
      gridTabBtn.setAttribute('aria-selected', !isDetail ? 'true' : 'false');
      detailTabBtn.className = isDetail
        ? 'nashi-btn-transition min-h-[36px] rounded-lg bg-nashi-700 text-white px-3 py-1 text-xs font-black shadow-sm'
        : 'nashi-btn-transition min-h-[36px] rounded-lg bg-transparent hover:bg-beige-50 text-beige-900 px-3 py-1 text-xs font-bold';
      gridTabBtn.className = !isDetail
        ? 'nashi-btn-transition min-h-[36px] rounded-lg bg-nashi-700 text-white px-3 py-1 text-xs font-black shadow-sm tabular-nums'
        : 'nashi-btn-transition min-h-[36px] rounded-lg bg-transparent hover:bg-beige-50 text-beige-900 px-3 py-1 text-xs font-bold tabular-nums';
    };

    modeSwitchWrap.appendChild(detailTabBtn);
    modeSwitchWrap.appendChild(gridTabBtn);

    // 詳細ビューア要素
    const detailContainer = el('div', {
      className: 'flex-1 min-h-0 flex flex-col gap-3 overflow-hidden',
    });

    const gridContainer = el('div', {
      className:
        'hidden flex-1 min-h-0 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 p-0.5',
    });

    const viewport = el('div', {
      className:
        'no-callout relative w-full h-[46dvh] sm:h-[52dvh] rounded-2xl border-2 border-beige-300 bg-beige-900/15 overflow-hidden flex items-center justify-center touch-none select-none',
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
      const maxOffset = (zoom - 1) * Math.max(viewport.clientWidth, viewport.clientHeight) * 0.65;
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
      className: 'text-xs font-black text-beige-900 w-12 text-center tabular-nums',
      text: '100%',
      attrs: { 'aria-live': 'polite' },
    });

    const zoomOutBtn = el('button', {
      className:
        'nashi-btn-transition nashi-touch-target inline-flex items-center justify-center rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 px-2.5 text-sm font-black text-beige-900',
      text: '−',
      attrs: { type: 'button', title: '縮小', 'aria-label': 'アーカイブ画像を縮小' },
    });
    zoomOutBtn.addEventListener('click', () => {
      zoom = Math.max(1, Math.round((zoom - 0.5) * 100) / 100);
      applyTransform();
    });

    const zoomInBtn = el('button', {
      className:
        'nashi-btn-transition nashi-touch-target inline-flex items-center justify-center rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 px-3 text-xs font-black text-beige-900',
      text: '＋ 拡大',
      attrs: { type: 'button', title: '拡大', 'aria-label': 'アーカイブ画像を拡大' },
    });
    zoomInBtn.addEventListener('click', () => {
      zoom = Math.min(3, Math.round((zoom + 0.5) * 100) / 100);
      applyTransform();
    });

    const resetZoomBtn = el('button', {
      className:
        'nashi-btn-transition min-h-[38px] rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-2.5 text-xs font-bold text-beige-900',
      text: '100%',
      attrs: { type: 'button', title: '倍率を全体表示に戻す', 'aria-label': '倍率を100%に戻す' },
    });
    resetZoomBtn.addEventListener('click', () => {
      zoom = 1;
      applyTransform();
    });

    // 前後1枚送り＆情報行
    const prevBtn = el('button', {
      className:
        'nashi-btn-transition min-h-[42px] rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 disabled:opacity-40 disabled:cursor-not-allowed px-3.5 py-1.5 text-xs font-black text-beige-900',
      text: '◀ 前の1枚',
      attrs: { type: 'button' },
    });

    const nextBtn = el('button', {
      className:
        'nashi-btn-transition min-h-[42px] rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 disabled:opacity-40 disabled:cursor-not-allowed px-3.5 py-1.5 text-xs font-black text-beige-900',
      text: '次の1枚 ▶',
      attrs: { type: 'button' },
    });

    const infoLabel = el('div', {
      className:
        'rounded-xl bg-beige-150 border border-beige-300 px-3.5 py-2 text-center leading-snug',
    });

    // タイムラプスコントロール
    const slider = el('input', {
      className: 'flex-1 accent-nashi-700 cursor-pointer',
      attrs: {
        type: 'range',
        'aria-label': 'アーカイブ日付スライダー',
        min: '0',
        max: String(chronological.length - 1),
        value: String(index),
      },
    });

    const playBtn = el('button', {
      className:
        'nashi-btn-transition shrink-0 min-h-[42px] rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-600 hover:from-nashi-800 hover:to-nashi-700 text-white font-black px-4 py-1.5 text-xs shadow-sm',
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
          className: 'text-xs sm:text-sm font-black text-beige-900 tabular-nums',
          text: `${index + 1} / ${chronological.length}枚目 — ${item.snapshot_date_jst}（投稿数: ${item.post_count}件）`,
        }),
      );
      infoLabel.appendChild(
        el('p', {
          className: 'mt-0.5 text-xs font-medium text-beige-700 tabular-nums',
          text: `保存日時: ${formatJstDateTime(item.created_at)} ｜ 画像タップ・ホイールで最大300%拡大＆ドラッグ移動`,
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
        attrs: { role: 'toolbar', 'aria-label': 'アーカイブ画像操作バー' },
        children: [
          prevBtn,
          el('div', {
            className: 'flex items-center gap-1.5',
            attrs: { role: 'group', 'aria-label': '拡大・縮小コントロール' },
            children: [zoomOutBtn, zoomLabel, zoomInBtn, resetZoomBtn],
          }),
          nextBtn,
        ],
      }),
    );
    detailContainer.appendChild(infoLabel);
    detailContainer.appendChild(
      el('div', {
        className: 'flex items-center gap-3',
        children: [playBtn, slider],
      }),
    );

    // 一覧グリッド構築（新しい順に表示し、クリックした1枚を詳細ビューで開く）
    const buildGrid = () => {
      clearChildren(gridContainer);
      for (let i = chronological.length - 1; i >= 0; i--) {
        const item = chronological[i];
        const cardBtn = el('button', {
          className: `nashi-btn-transition rounded-2xl border-2 p-2.5 flex flex-col gap-2 text-left hover:border-nashi-500 ${
            i === index
              ? 'border-nashi-600 bg-nashi-50'
              : 'border-beige-300 bg-beige-150 hover:bg-beige-50'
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
                  className: 'text-xs font-black text-beige-900 tabular-nums',
                  text: item.snapshot_date_jst,
                }),
                el('p', {
                  className: 'text-[11px] font-bold text-beige-700 tabular-nums',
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
      if (viewMode === nextMode) return;
      runViewTransition(() => {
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
      }, bodyArea);
    };

    detailTabBtn.addEventListener('click', () => switchMode('detail'));
    gridTabBtn.addEventListener('click', () => switchMode('grid'));

    bodyArea.className = 'nashi-modal-body flex flex-col overflow-hidden';
    bodyArea.appendChild(detailContainer);
    bodyArea.appendChild(gridContainer);

    syncModeButtons();
    renderFrame(index);
  } catch {
    showToast('アーカイブの読み込みに失敗しました。', 'error');
    close();
  }
}
