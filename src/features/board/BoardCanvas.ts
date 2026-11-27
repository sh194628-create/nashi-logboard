import { GAME_CONFIG } from '../../config/gameConfig';
import type { BoardPost, DraftPost } from '../../types/models';
import { clearChildren, el } from '../../utils/dom';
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
  const canvasEl = el('div', { className: 'board-canvas' });
  const committedLayer = el('div', { className: 'board-layer' });
  const draftLayer = el('div', { className: 'board-layer pointer-events-none' });

  canvasEl.appendChild(committedLayer);
  canvasEl.appendChild(draftLayer);
  wrapperEl.appendChild(canvasEl);
  stageEl.appendChild(wrapperEl);

  let currentScale = 1;
  // 投稿が何百枚に増えても再生成しないよう ID → DOM要素＆最新投稿データのマップを保持
  const nodeMap = new Map<string, { el: HTMLElement; post: BoardPost }>();
  let activeDraftEl: HTMLElement | null = null;
  let currentDraftState: DraftPost | null = null;
  let prevDraftSignature = '';

  // ピンチイン・ピンチアウト・Ctrl+Wheel ズームを完全禁止
  const blockZoomWheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.metaKey) e.preventDefault();
  };
  const blockGesture = (e: Event) => e.preventDefault();
  wrapperEl.addEventListener('wheel', blockZoomWheel, { passive: false });
  wrapperEl.addEventListener('gesturestart', blockGesture);
  wrapperEl.addEventListener('gesturechange', blockGesture);
  wrapperEl.addEventListener('contextmenu', blockGesture);

  canvasEl.addEventListener('click', () => {
    callbacks.onSelectPost(null);
  });

  // 1200x1200 固定座標系の均一スケーリング（PC/スマホ100%見た目一致）
  const syncScale = () => {
    const isDesktop = window.innerWidth >= 900;
    if (isDesktop) {
      const rect = stageEl.getBoundingClientRect();
      const side = Math.max(240, Math.floor(Math.min(rect.width - 12, rect.height - 12)));
      wrapperEl.style.width = `${side}px`;
      wrapperEl.style.height = `${side}px`;
    } else {
      wrapperEl.style.width = '100%';
      wrapperEl.style.height = '';
    }
    const wrapperWidth = wrapperEl.clientWidth;
    if (wrapperWidth > 0) {
      currentScale = wrapperWidth / GAME_CONFIG.limits.canvasSize;
      canvasEl.style.transform = `scale(${currentScale})`;
    }
  };

  const ro = new ResizeObserver(() => syncScale());
  ro.observe(stageEl);
  ro.observe(wrapperEl);
  window.addEventListener('resize', syncScale);
  requestAnimationFrame(syncScale);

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

    // スリム化などで対象外になった古い要素があれば除去
    for (const [id, entry] of nodeMap.entries()) {
      if (!incomingIds.has(id)) {
        entry.el.remove();
        nodeMap.delete(id);
      }
    }

    // 既存要素はそのまま再利用し、新規投稿のみ appendChild する（大量画像でも再デコードゼロ）
    for (const post of posts) {
      const existing = nodeMap.get(post.id);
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
        );
        committedLayer.appendChild(node);
        nodeMap.set(post.id, { el: node, post });
      } else {
        // 署名URL更新時のみ img.src を差し替え
        if (
          post.signed_image_url &&
          existing.post.signed_image_url !== post.signed_image_url
        ) {
          const img = existing.el.querySelector('img');
          if (img) {
            img.src = post.signed_image_url;
          } else {
            const replacement = renderCommittedPostElement(
              post,
              post.id === inspectedPostId,
              false,
              () => callbacks.onSelectPost(nodeMap.get(post.id)?.post ?? post),
              () => callbacks.onImageError(nodeMap.get(post.id)?.post ?? post),
            );
            existing.el.replaceWith(replacement);
            existing.el = replacement;
          }
        }
        existing.post = post;
        existing.el.classList.toggle('is-inspected', post.id === inspectedPostId);
      }
    }

    // 仮配置レイヤー
    currentDraftState = draft;
    if (!draft) {
      if (activeDraftEl) {
        clearChildren(draftLayer);
        activeDraftEl = null;
        prevDraftSignature = '';
      }
      draftLayer.classList.add('pointer-events-none');
      return;
    }

    draftLayer.classList.remove('pointer-events-none');
    const contentSig = `${draft.post_type}|${draft.size_tier}|${draft.deco_id}|${draft.body_text}|${draft.previewUrl ?? ''}`;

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
  };

  return {
    stageEl,
    update,
    destroy: () => {
      nodeMap.clear();
      ro.disconnect();
      window.removeEventListener('resize', syncScale);
      wrapperEl.removeEventListener('wheel', blockZoomWheel);
      wrapperEl.removeEventListener('gesturestart', blockGesture);
      wrapperEl.removeEventListener('gesturechange', blockGesture);
      wrapperEl.removeEventListener('contextmenu', blockGesture);
    },
  };
}
