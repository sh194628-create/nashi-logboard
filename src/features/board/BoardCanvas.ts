import { GAME_CONFIG } from '../../config/gameConfig';
import type { BoardPost, DraftPost } from '../../types/models';
import { clearChildren, el, svgEl } from '../../utils/dom';
import { ensureBoardFontReady } from '../../utils/fonts';
import {
  populateDraftInnerContent,
  renderCommittedPostElement,
  renderDraftPostElement,
} from './BoardItemRenderer';

export interface BoardCanvasController {
  stageEl: HTMLElement;
  update: (params: {
    posts: BoardPost[];
    draft: DraftPost | null;
    inspectedPostId: string | null;
    newlyStampedId: string | null;
  }) => void;
  destroy: () => void;
}

export function createBoardCanvas(callbacks: {
  onSelectPost: (post: BoardPost | null) => void;
  onDraftMove: (x: number, y: number) => void;
  onImageError: (post: BoardPost) => void;
}): BoardCanvasController {
  const stageEl = el('div', {
    className: 'flex-1 min-h-0 w-full flex items-center justify-center p-1 sm:p-2',
  });

  const wrapperEl = el('div', { className: 'board-wrapper' });
  // 閲覧時ズーム・パン用ビューポート（仮配置時は自動で scale(1) translate(0,0) に固定）
  // iOS WebKit の巨大GPUレイヤー先行確保を防ぐため will-change はズーム中のみ動的付与する
  const viewportEl = el('div', {
    className: 'absolute inset-0 origin-top-left',
  });
  const canvasEl = el('div', { className: 'board-canvas' });
  const committedLayer = el('div', { className: 'board-layer' });
  const guideLineEl = svgEl('line', {
    attrs: {
      x1: '0',
      y1: '0',
      x2: '0',
      y2: '0',
      stroke: '#F59E0B',
      'stroke-width': '5',
      'stroke-dasharray': '12 8',
      'stroke-linecap': 'round',
    },
  });
  const guideSvgEl = svgEl('svg', {
    className: 'board-layer pointer-events-none hidden',
    attrs: {
      viewBox: '0 0 1200 1200',
      width: '1200',
      height: '1200',
      'aria-hidden': 'true',
    },
    children: [guideLineEl],
  });
  guideSvgEl.style.zIndex = '999998';
  const draftLayer = el('div', { className: 'board-layer pointer-events-none' });

  canvasEl.appendChild(committedLayer);
  canvasEl.appendChild(guideSvgEl);
  canvasEl.appendChild(draftLayer);
  viewportEl.appendChild(canvasEl);
  wrapperEl.appendChild(viewportEl);

  // 右下の控えめな拡大・リセットUI（閲覧時のみ表示・座標計算ロジックには無干渉）
  const zoomOutBtn = el('button', {
    className:
      'nashi-btn-transition nashi-touch-target hidden inline-flex items-center justify-center rounded-xl bg-beige-50 hover:bg-beige-200 border border-beige-300 px-2.5 text-sm font-black text-beige-900 shadow-sm',
    text: '−',
    attrs: { type: 'button', title: '縮小', 'aria-label': 'ボードを縮小' },
  });
  const zoomPctLabel = el('span', {
    className:
      'hidden text-xs font-black text-beige-900 px-1.5 select-none tabular-nums',
    text: '100%',
    attrs: { 'aria-live': 'polite' },
  });
  const zoomInBtn = el('button', {
    className:
      'nashi-btn-transition nashi-touch-target inline-flex items-center justify-center gap-1 rounded-xl bg-beige-50/95 hover:bg-beige-200 border border-beige-300 px-3 text-xs font-black text-beige-900 shadow-sm',
    text: '🔍 拡大',
    attrs: { type: 'button', title: 'ボードを拡大して見る', 'aria-label': 'ボードを拡大' },
  });
  const zoomResetBtn = el('button', {
    className:
      'nashi-btn-transition nashi-touch-target hidden inline-flex items-center justify-center rounded-xl bg-nashi-700 hover:bg-nashi-600 text-white px-3 text-xs font-black shadow-sm',
    text: '100%に戻す',
    attrs: { type: 'button', 'aria-label': '表示倍率を100%に戻す' },
  });

  const zoomControlsEl = el('div', {
    className:
      'absolute bottom-2.5 right-2.5 z-20 flex items-center gap-1 rounded-2xl bg-beige-100/92 backdrop-blur-sm p-1 border border-beige-300 shadow-soft',
    attrs: {
      role: 'toolbar',
      'aria-label': 'キャンバス表示倍率コントロール',
    },
    children: [zoomOutBtn, zoomPctLabel, zoomInBtn, zoomResetBtn],
  });
  zoomControlsEl.addEventListener('pointerdown', (e) => e.stopPropagation());
  zoomControlsEl.addEventListener('click', (e) => e.stopPropagation());
  wrapperEl.appendChild(zoomControlsEl);

  stageEl.appendChild(wrapperEl);

  let currentScale = 1;
  let viewZoom = 1;
  let viewPanX = 0;
  let viewPanY = 0;

  const nodeMap = new Map<string, { el: HTMLElement; post: BoardPost }>();
  let activeDraftEl: HTMLElement | null = null;
  let currentDraftState: DraftPost | null = null;
  let prevDraftSignature = '';
  let activeReplyParentCoords: { x: number; y: number } | null = null;

  // iOS Safari 等で大量の画像・GIFが一斉デコードされメモリ上限クラッシュするのを防ぐ
  // 新しい投稿（z_index 大）から優先して同時読み込み本数を制御するキュー
  let destroyed = false;
  const pendingImageMap = new Map<
    string,
    { postId: string; img: HTMLImageElement; url: string; zIndex: number }
  >();
  let activeImageLoads = 0;

  const pumpImageQueue = () => {
    if (destroyed) return;
    const maxConcurrent = window.innerWidth < 900 ? 4 : 10;
    if (activeImageLoads >= maxConcurrent || pendingImageMap.size === 0) return;

    const sorted = Array.from(pendingImageMap.values()).sort((a, b) => b.zIndex - a.zIndex);
    for (const item of sorted) {
      if (activeImageLoads >= maxConcurrent) break;
      pendingImageMap.delete(item.postId);
      if (!item.img.isConnected) continue;

      activeImageLoads++;
      let settled = false;
      let timerId: number | null = null;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (timerId !== null) {
          window.clearTimeout(timerId);
          timerId = null;
        }
        activeImageLoads = Math.max(0, activeImageLoads - 1);
        if (!destroyed) {
          pumpImageQueue();
        }
      };

      item.img.addEventListener('load', finish, { once: true });
      item.img.addEventListener('error', finish, { once: true });
      timerId = window.setTimeout(finish, 6000);
      delete item.img.dataset.pendingSrc;
      item.img.src = item.url;
      if (item.img.complete) {
        finish();
      }
    }
  };

  const enqueueImageIfPending = (postId: string, node: HTMLElement, zIndex: number) => {
    const img = node.querySelector<HTMLImageElement>('img[data-pending-src]');
    const url = img?.dataset.pendingSrc;
    if (img && url) {
      pendingImageMap.set(postId, { postId, img, url, zIndex });
    }
  };

  const syncReplyGuideLine = () => {
    if (!currentDraftState || !activeReplyParentCoords) {
      guideSvgEl.classList.add('hidden');
      return;
    }
    guideLineEl.setAttribute('x1', String(activeReplyParentCoords.x));
    guideLineEl.setAttribute('y1', String(activeReplyParentCoords.y));
    guideLineEl.setAttribute('x2', String(currentDraftState.pos_x));
    guideLineEl.setAttribute('y2', String(currentDraftState.pos_y));
    guideSvgEl.classList.remove('hidden');
  };

  const clampAndApplyViewport = () => {
    const w = wrapperEl.clientWidth || 1;
    if (viewZoom <= 1.001) {
      viewZoom = 1;
      viewPanX = 0;
      viewPanY = 0;
    } else {
      const minPan = w * (1 - viewZoom);
      viewPanX = Math.min(0, Math.max(minPan, viewPanX));
      viewPanY = Math.min(0, Math.max(minPan, viewPanY));
    }

    viewportEl.style.transform = `translate(${viewPanX}px, ${viewPanY}px) scale(${viewZoom})`;
    viewportEl.style.willChange = viewZoom > 1 ? 'transform' : '';
    wrapperEl.style.cursor = !currentDraftState && viewZoom > 1 ? 'grab' : '';

    const zoomed = viewZoom > 1;
    zoomOutBtn.classList.toggle('hidden', !zoomed);
    zoomPctLabel.classList.toggle('hidden', !zoomed);
    zoomResetBtn.classList.toggle('hidden', !zoomed);
    zoomPctLabel.textContent = `${Math.round(viewZoom * 100)}%`;
    zoomInBtn.textContent = zoomed ? '＋' : '🔍 拡大';
  };

  const resetViewport = () => {
    viewZoom = 1;
    viewPanX = 0;
    viewPanY = 0;
    clampAndApplyViewport();
  };

  const setZoomAround = (nextZoomRaw: number, localX: number, localY: number) => {
    if (currentDraftState) return;
    const nextZoom = Math.min(3, Math.max(1, Math.round(nextZoomRaw * 100) / 100));
    if (nextZoom === viewZoom) return;
    const ratio = nextZoom / viewZoom;
    viewPanX = localX - (localX - viewPanX) * ratio;
    viewPanY = localY - (localY - viewPanY) * ratio;
    viewZoom = nextZoom;
    clampAndApplyViewport();
  };

  zoomInBtn.addEventListener('click', () => {
    const half = (wrapperEl.clientWidth || 300) / 2;
    setZoomAround(viewZoom + 0.5, half, half);
  });
  zoomOutBtn.addEventListener('click', () => {
    const half = (wrapperEl.clientWidth || 300) / 2;
    setZoomAround(viewZoom - 0.5, half, half);
  });
  zoomResetBtn.addEventListener('click', () => resetViewport());

  // 閲覧モードでのマウスホイール拡大縮小（仮配置中はロック）
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (currentDraftState) return;
    const rect = wrapperEl.getBoundingClientRect();
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;
    const step = e.deltaY < 0 ? 0.22 : -0.22;
    setZoomAround(viewZoom + step, lx, ly);
  };

  const blockGesture = (e: Event) => e.preventDefault();
  wrapperEl.addEventListener('wheel', onWheel, { passive: false });
  wrapperEl.addEventListener('gesturestart', blockGesture);
  wrapperEl.addEventListener('gesturechange', blockGesture);
  wrapperEl.addEventListener('contextmenu', blockGesture);

  // 閲覧モードでの2本指ピンチズーム＆拡大中1本指ドラッグ移動
  const activePointers = new Map<number, { x: number; y: number }>();
  let isPanning = false;
  let suppressNextClick = false;
  let panStartX = 0;
  let panStartY = 0;
  let panOriginX = 0;
  let panOriginY = 0;
  let prevPinchDist = 0;
  let prevPinchMidX = 0;
  let prevPinchMidY = 0;

  const getPinchMetrics = () => {
    const pts = Array.from(activePointers.values());
    const dx = pts[1].x - pts[0].x;
    const dy = pts[1].y - pts[0].y;
    const rect = wrapperEl.getBoundingClientRect();
    return {
      dist: Math.hypot(dx, dy) || 1,
      midX: (pts[0].x + pts[1].x) / 2 - rect.left,
      midY: (pts[0].y + pts[1].y) / 2 - rect.top,
    };
  };

  const onViewPointerDown = (e: PointerEvent) => {
    if (currentDraftState) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.size === 2) {
      isPanning = false;
      suppressNextClick = true;
      const m = getPinchMetrics();
      prevPinchDist = m.dist;
      prevPinchMidX = m.midX;
      prevPinchMidY = m.midY;
    } else if (activePointers.size === 1 && viewZoom > 1) {
      isPanning = false;
      panStartX = e.clientX;
      panStartY = e.clientY;
      panOriginX = viewPanX;
      panOriginY = viewPanY;
    }
  };

  const onViewPointerMove = (e: PointerEvent) => {
    if (currentDraftState || !activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.size === 2) {
      e.preventDefault();
      const m = getPinchMetrics();
      const scaleDelta = m.dist / (prevPinchDist || m.dist);
      // 中心移動＋ピンチ倍率を同時適用
      viewPanX += m.midX - prevPinchMidX;
      viewPanY += m.midY - prevPinchMidY;
      setZoomAround(viewZoom * scaleDelta, m.midX, m.midY);
      prevPinchDist = m.dist;
      prevPinchMidX = m.midX;
      prevPinchMidY = m.midY;
      return;
    }

    if (activePointers.size === 1 && viewZoom > 1) {
      const dx = e.clientX - panStartX;
      const dy = e.clientY - panStartY;
      if (!isPanning && Math.hypot(dx, dy) > 6) {
        isPanning = true;
        suppressNextClick = true;
        wrapperEl.style.cursor = 'grabbing';
      }
      if (isPanning) {
        e.preventDefault();
        viewPanX = panOriginX + dx;
        viewPanY = panOriginY + dy;
        clampAndApplyViewport();
      }
    }
  };

  const onViewPointerUp = (e: PointerEvent) => {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) {
      prevPinchDist = 0;
    }
    if (activePointers.size === 1 && viewZoom > 1) {
      const remaining = Array.from(activePointers.values())[0];
      panStartX = remaining.x;
      panStartY = remaining.y;
      panOriginX = viewPanX;
      panOriginY = viewPanY;
    }
    if (activePointers.size === 0) {
      isPanning = false;
      if (!currentDraftState && viewZoom > 1) {
        wrapperEl.style.cursor = 'grab';
      }
    }
  };

  // パン・ピンチ操作直後の指離しで誤って投稿がクリック選択されないよう1回だけ吸収
  const onCaptureClick = (e: MouseEvent) => {
    if (suppressNextClick) {
      suppressNextClick = false;
      e.stopPropagation();
      e.preventDefault();
    }
  };

  wrapperEl.addEventListener('pointerdown', onViewPointerDown);
  window.addEventListener('pointermove', onViewPointerMove, { passive: false });
  window.addEventListener('pointerup', onViewPointerUp);
  window.addEventListener('pointercancel', onViewPointerUp);
  wrapperEl.addEventListener('click', onCaptureClick, true);

  canvasEl.addEventListener('click', () => {
    callbacks.onSelectPost(null);
  });

  // 1200x1200 固定座標系の均一スケーリング（PC/スマホ100%見た目一致）
  let lastSyncedWidth = -1;
  let lastSyncedDesktop: boolean | null = null;
  const syncScale = () => {
    const isDesktop = window.innerWidth >= 900;
    if (isDesktop) {
      const rect = stageEl.getBoundingClientRect();
      const side = Math.max(240, Math.floor(Math.min(rect.width - 12, rect.height - 12)));
      const sidePx = `${side}px`;
      if (wrapperEl.style.width !== sidePx) wrapperEl.style.width = sidePx;
      if (wrapperEl.style.height !== sidePx) wrapperEl.style.height = sidePx;
    } else if (lastSyncedDesktop !== false) {
      wrapperEl.style.width = '100%';
      wrapperEl.style.height = '';
    }
    lastSyncedDesktop = isDesktop;
    const wrapperWidth = wrapperEl.clientWidth;
    if (wrapperWidth > 0 && wrapperWidth !== lastSyncedWidth) {
      lastSyncedWidth = wrapperWidth;
      currentScale = wrapperWidth / GAME_CONFIG.limits.canvasSize;
      canvasEl.style.transform = `scale(${currentScale})`;
      clampAndApplyViewport();
    }
  };

  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => syncScale()) : null;
  ro?.observe(stageEl);
  ro?.observe(wrapperEl);
  window.addEventListener('resize', syncScale);
  requestAnimationFrame(syncScale);
  void ensureBoardFontReady().then(() => {
    syncScale();
  });

  const attachDraftDrag = (draftEl: HTMLElement) => {
    let dragging = false;
    let startClientX = 0;
    let startClientY = 0;
    let originX = 600;
    let originY = 600;

    draftEl.addEventListener('pointerdown', (e) => {
      if ((e.button !== 0 && e.pointerType === 'mouse') || !currentDraftState) return;
      e.preventDefault();
      e.stopPropagation();
      dragging = true;
      startClientX = e.clientX;
      startClientY = e.clientY;
      originX = currentDraftState.pos_x;
      originY = currentDraftState.pos_y;
      draftEl.setPointerCapture(e.pointerId);
    });

    draftEl.addEventListener('pointermove', (e) => {
      if (!dragging || !currentDraftState) return;
      e.preventDefault();
      const dx = (e.clientX - startClientX) / (currentScale || 1);
      const dy = (e.clientY - startClientY) / (currentScale || 1);
      const margin = 48;
      const maxC = GAME_CONFIG.limits.canvasSize - margin;
      const nextX = Math.min(maxC, Math.max(margin, Math.round(originX + dx)));
      const nextY = Math.min(maxC, Math.max(margin, Math.round(originY + dy)));
      currentDraftState.pos_x = nextX;
      currentDraftState.pos_y = nextY;
      draftEl.style.left = `${nextX}px`;
      draftEl.style.top = `${nextY}px`;
      syncReplyGuideLine();
      callbacks.onDraftMove(nextX, nextY);
    });

    const endDrag = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      if (draftEl.hasPointerCapture(e.pointerId)) {
        draftEl.releasePointerCapture(e.pointerId);
      }
    };
    draftEl.addEventListener('pointerup', endDrag);
    draftEl.addEventListener('pointercancel', endDrag);
  };

  const update: BoardCanvasController['update'] = ({
    posts,
    draft,
    inspectedPostId,
    newlyStampedId,
  }) => {
    const incomingIds = new Set(posts.map((p) => p.id));

    for (const [id, entry] of nodeMap.entries()) {
      if (!incomingIds.has(id)) {
        pendingImageMap.delete(id);
        entry.el.remove();
        nodeMap.delete(id);
      }
    }

    const replyTargetId = draft?.replyToPostId ?? null;
    activeReplyParentCoords = null;

    for (const post of posts) {
      const existing = nodeMap.get(post.id);
      const isReplyTarget = Boolean(replyTargetId && post.id === replyTargetId);
      if (isReplyTarget) {
        activeReplyParentCoords = { x: post.pos_x, y: post.pos_y };
      }
      if (!existing) {
        const node = renderCommittedPostElement(
          post,
          post.id === inspectedPostId,
          post.id === newlyStampedId,
          () => {
            const latest = nodeMap.get(post.id)?.post ?? post;
            callbacks.onSelectPost(latest);
          },
          () => {
            const latest = nodeMap.get(post.id)?.post ?? post;
            callbacks.onImageError(latest);
          },
          true,
        );
        node.classList.toggle('is-reply-target', isReplyTarget);
        committedLayer.appendChild(node);
        nodeMap.set(post.id, { el: node, post });
        enqueueImageIfPending(post.id, node, post.z_index);
      } else {
        if (
          post.signed_image_url &&
          existing.post.signed_image_url !== post.signed_image_url
        ) {
          const img = existing.el.querySelector('img');
          if (img) {
            img.dataset.pendingSrc = post.signed_image_url;
            pendingImageMap.set(post.id, {
              postId: post.id,
              img,
              url: post.signed_image_url,
              zIndex: post.z_index,
            });
          } else {
            const replacement = renderCommittedPostElement(
              post,
              post.id === inspectedPostId,
              false,
              () => callbacks.onSelectPost(nodeMap.get(post.id)?.post ?? post),
              () => callbacks.onImageError(nodeMap.get(post.id)?.post ?? post),
              true,
            );
            existing.el.replaceWith(replacement);
            existing.el = replacement;
            enqueueImageIfPending(post.id, replacement, post.z_index);
          }
        }
        existing.post = post;
        existing.el.classList.toggle('is-inspected', post.id === inspectedPostId);
        existing.el.classList.toggle('is-reply-target', isReplyTarget);
      }
    }

    pumpImageQueue();

    // 仮配置モード突入時は自動で 100% 固定状態にリセット＆ズームUIを隠す
    currentDraftState = draft;
    if (!draft) {
      guideSvgEl.classList.add('hidden');
      zoomControlsEl.classList.remove('hidden');
      if (activeDraftEl) {
        clearChildren(draftLayer);
        activeDraftEl = null;
        prevDraftSignature = '';
      }
      draftLayer.classList.add('pointer-events-none');
      clampAndApplyViewport();
      return;
    }

    activePointers.clear();
    isPanning = false;
    resetViewport();
    zoomControlsEl.classList.add('hidden');

    draftLayer.classList.remove('pointer-events-none');
    const contentSig = `${draft.post_type}|${draft.size_tier}|${draft.deco_id}|${draft.body_text}|${draft.previewUrl ?? ''}|${draft.capturedTimeLabel ?? ''}|${draft.replyToAuthor ?? ''}`;

    if (!activeDraftEl) {
      activeDraftEl = renderDraftPostElement(draft);
      attachDraftDrag(activeDraftEl);
      clearChildren(draftLayer);
      draftLayer.appendChild(activeDraftEl);
      prevDraftSignature = contentSig;
    } else {
      activeDraftEl.style.left = `${draft.pos_x}px`;
      activeDraftEl.style.top = `${draft.pos_y}px`;
      activeDraftEl.style.setProperty('--post-rot', `${draft.rotation}deg`);
      if (prevDraftSignature !== contentSig) {
        populateDraftInnerContent(activeDraftEl, draft);
        prevDraftSignature = contentSig;
      }
    }
    syncReplyGuideLine();
  };

  return {
    stageEl,
    update,
    destroy: () => {
      destroyed = true;
      pendingImageMap.clear();
      nodeMap.clear();
      ro?.disconnect();
      window.removeEventListener('resize', syncScale);
      wrapperEl.removeEventListener('wheel', onWheel);
      wrapperEl.removeEventListener('gesturestart', blockGesture);
      wrapperEl.removeEventListener('gesturechange', blockGesture);
      wrapperEl.removeEventListener('contextmenu', blockGesture);
      wrapperEl.removeEventListener('pointerdown', onViewPointerDown);
      window.removeEventListener('pointermove', onViewPointerMove);
      window.removeEventListener('pointerup', onViewPointerUp);
      window.removeEventListener('pointercancel', onViewPointerUp);
      wrapperEl.removeEventListener('click', onCaptureClick, true);
    },
  };
}
