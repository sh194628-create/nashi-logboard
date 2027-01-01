import { GAME_CONFIG, type PenDeco, type SizeTier } from '../../config/gameConfig';
import type { DraftPost } from '../../types/models';
import { el } from '../../utils/dom';
import { createNativeDialog, nextUiId } from '../../utils/modernUi';

interface Stroke {
  penId: string;
  isEraser: boolean;
  width: number;
  points: Array<{ x: number; y: number }>;
}

const CANVAS_PX = 480;

export function openDrawPostModal(
  userLevel: number,
  onStartDraft: (draft: DraftPost) => void,
): void {
  const titleId = nextUiId('draw-modal-title');
  const dlg = createNativeDialog({
    className: 'no-callout max-w-md',
    closedby: 'any',
    labelledBy: titleId,
  });

  let selectedPen: PenDeco = GAME_CONFIG.decorations.pen[0];
  let isEraser = false;
  let penWidth = 8;
  let selectedSize: SizeTier = 'md';
  let paperBg = false;
  const strokes: Stroke[] = [];
  let activeStroke: Stroke | null = null;

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_PX;
  canvas.height = CANVAS_PX;
  canvas.setAttribute('aria-label', '手書きお絵かきキャンバス');
  canvas.className =
    'w-full max-w-[320px] aspect-square mx-auto rounded-2xl border-2 border-beige-300 bg-white touch-none cursor-crosshair shadow-inner';
  const ctx = canvas.getContext('2d')!;

  const submitBtn = el('button', {
    className:
      'nashi-btn-transition min-h-[44px] rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-600 hover:from-nashi-800 hover:to-nashi-700 text-white font-black px-5 py-2.5 text-sm shadow-soft disabled:opacity-40 disabled:cursor-not-allowed',
    text: 'ボードに仮配置する',
    attrs: { type: 'button', disabled: 'true' },
  });

  const redraw = () => {
    ctx.clearRect(0, 0, CANVAS_PX, CANVAS_PX);
    for (const s of strokes) {
      if (s.points.length < 2) continue;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = s.width;
      if (s.isEraser) {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = 'rgba(0,0,0,1)';
      } else {
        ctx.globalCompositeOperation = 'source-over';
        const pen = GAME_CONFIG.decorations.pen.find((p) => p.id === s.penId);
        if (pen?.isGradient && pen.gradientStops) {
          const grad = ctx.createLinearGradient(0, 0, CANVAS_PX, CANVAS_PX);
          grad.addColorStop(0, pen.gradientStops[0]);
          grad.addColorStop(0.5, pen.gradientStops[1] ?? pen.gradientStops[0]);
          grad.addColorStop(1, pen.gradientStops[2] ?? pen.gradientStops[0]);
          ctx.strokeStyle = grad;
        } else {
          ctx.strokeStyle = pen?.color ?? '#1B4D2E';
        }
      }
      ctx.beginPath();
      ctx.moveTo(s.points[0].x, s.points[0].y);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i].x, s.points[i].y);
      }
      ctx.stroke();
      ctx.restore();
    }
    submitBtn.disabled = strokes.length === 0;
  };

  const toCanvasPoint = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * CANVAS_PX,
      y: ((e.clientY - rect.top) / rect.height) * CANVAS_PX,
    };
  };

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    const pt = toCanvasPoint(e);
    activeStroke = {
      penId: selectedPen.id,
      isEraser,
      width: isEraser ? penWidth * 2.2 : penWidth,
      points: [pt, { x: pt.x + 0.1, y: pt.y + 0.1 }],
    };
    strokes.push(activeStroke);
    redraw();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!activeStroke) return;
    e.preventDefault();
    activeStroke.points.push(toCanvasPoint(e));
    redraw();
  });

  const endStroke = (e: PointerEvent) => {
    if (!activeStroke) return;
    activeStroke = null;
    if (canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
  };
  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);

  // ペン色選択（レベル解放）
  const penWrap = el('div', {
    className: 'flex flex-wrap gap-1.5',
    attrs: { role: 'group', 'aria-label': 'ペン色・消しゴム選択' },
  });
  const penBtns = new Map<string, HTMLButtonElement>();

  for (const pen of GAME_CONFIG.decorations.pen) {
    const locked = userLevel < pen.requiredLevel;
    const dot = el('span', {
      className: 'w-4 h-4 rounded-full border border-black/15 shrink-0',
      attrs: { 'aria-hidden': 'true' },
    });
    if (pen.isGradient && pen.gradientStops) {
      dot.style.background = `linear-gradient(135deg, ${pen.gradientStops.join(', ')})`;
    } else {
      dot.style.backgroundColor = pen.color;
    }

    const btn = el('button', {
      className:
        'nashi-btn-transition min-h-[38px] rounded-full px-3 py-1.5 text-xs font-bold border-2 flex items-center gap-1.5',
      attrs: { type: 'button', 'aria-pressed': 'false' },
      children: [dot, el('span', { text: locked ? `🔒Lv.${pen.requiredLevel}` : pen.label })],
    });
    if (locked) {
      btn.disabled = true;
      btn.classList.add('opacity-45', 'cursor-not-allowed', 'border-beige-200', 'bg-beige-100');
    } else {
      btn.addEventListener('click', () => {
        isEraser = false;
        selectedPen = pen;
        refreshTools();
      });
    }
    penBtns.set(pen.id, btn);
    penWrap.appendChild(btn);
  }

  const eraserBtn = el('button', {
    className: 'nashi-btn-transition min-h-[38px] rounded-full px-3 py-1.5 text-xs font-bold border-2',
    text: '消しゴム',
    attrs: { type: 'button', 'aria-pressed': 'false' },
  });
  eraserBtn.addEventListener('click', () => {
    isEraser = true;
    refreshTools();
  });
  penWrap.appendChild(eraserBtn);

  const refreshTools = () => {
    for (const pen of GAME_CONFIG.decorations.pen) {
      const btn = penBtns.get(pen.id);
      if (!btn || btn.disabled) continue;
      const active = !isEraser && selectedPen.id === pen.id;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.className = active
        ? 'nashi-btn-transition min-h-[38px] rounded-full px-3 py-1.5 text-xs font-black border-2 border-nashi-700 bg-nashi-50 text-nashi-800 flex items-center gap-1.5'
        : 'nashi-btn-transition min-h-[38px] rounded-full px-3 py-1.5 text-xs font-bold border-2 border-beige-300 bg-white hover:bg-beige-150 text-beige-800 flex items-center gap-1.5';
    }
    eraserBtn.setAttribute('aria-pressed', isEraser ? 'true' : 'false');
    eraserBtn.className = isEraser
      ? 'nashi-btn-transition min-h-[38px] rounded-full px-3 py-1.5 text-xs font-black border-2 border-nashi-700 bg-nashi-50 text-nashi-800'
      : 'nashi-btn-transition min-h-[38px] rounded-full px-3 py-1.5 text-xs font-bold border-2 border-beige-300 bg-white hover:bg-beige-150 text-beige-800';
  };
  refreshTools();

  // 太さ・Undo・全消し・背景紙
  const widthWrap = el('div', {
    className: 'flex items-center gap-1.5 flex-wrap',
    attrs: { role: 'toolbar', 'aria-label': 'ペンの太さとキャンバス操作' },
  });
  const widthGroup = el('div', {
    className: 'inline-flex items-center gap-1 rounded-xl bg-beige-200/90 border border-beige-300 p-0.5',
    attrs: { role: 'group', 'aria-label': 'ペンの太さ' },
  });
  const widthBtns: Array<{ w: number; btn: HTMLButtonElement }> = [];
  const refreshWidthButtons = () => {
    for (const item of widthBtns) {
      const active = penWidth === item.w;
      item.btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      item.btn.className = active
        ? 'nashi-btn-transition min-h-[36px] min-w-[36px] rounded-lg bg-nashi-700 text-white px-2.5 py-1 text-xs font-black'
        : 'nashi-btn-transition min-h-[36px] min-w-[36px] rounded-lg bg-transparent hover:bg-beige-50 text-beige-900 px-2.5 py-1 text-xs font-bold';
    }
  };

  [
    { label: '細', w: 4 },
    { label: '中', w: 8 },
    { label: '太', w: 14 },
  ].forEach(({ label, w }) => {
    const b = el('button', {
      text: label,
      attrs: { type: 'button', 'aria-pressed': 'false' },
    });
    b.addEventListener('click', () => {
      penWidth = w;
      refreshWidthButtons();
    });
    widthBtns.push({ w, btn: b });
    widthGroup.appendChild(b);
  });
  refreshWidthButtons();

  const undoBtn = el('button', {
    className:
      'nashi-btn-transition min-h-[38px] rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 px-3 py-1 text-xs font-bold text-beige-900',
    text: '1つ戻す',
    attrs: { type: 'button' },
  });
  undoBtn.addEventListener('click', () => {
    strokes.pop();
    redraw();
  });

  const clearBtn = el('button', {
    className:
      'nashi-btn-transition min-h-[38px] rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 px-3 py-1 text-xs font-bold text-beige-900',
    text: '全消し',
    attrs: { type: 'button' },
  });
  clearBtn.addEventListener('click', () => {
    strokes.length = 0;
    redraw();
  });

  const paperToggle = el('button', {
    className:
      'nashi-btn-transition min-h-[38px] rounded-xl border-2 border-beige-300 bg-white hover:bg-beige-150 px-3 py-1 text-xs font-bold text-beige-900',
    text: '背景: 透過',
    attrs: { type: 'button', 'aria-pressed': 'false' },
  });
  paperToggle.addEventListener('click', () => {
    paperBg = !paperBg;
    paperToggle.setAttribute('aria-pressed', paperBg ? 'true' : 'false');
    paperToggle.textContent = paperBg ? '背景: 紙カード' : '背景: 透過';
    paperToggle.className = paperBg
      ? 'nashi-btn-transition min-h-[38px] rounded-xl border-2 border-nashi-700 bg-nashi-50 px-3 py-1 text-xs font-black text-nashi-800'
      : 'nashi-btn-transition min-h-[38px] rounded-xl border-2 border-beige-300 bg-white hover:bg-beige-150 px-3 py-1 text-xs font-bold text-beige-900';
  });

  widthWrap.appendChild(widthGroup);
  widthWrap.appendChild(undoBtn);
  widthWrap.appendChild(clearBtn);
  widthWrap.appendChild(paperToggle);

  // サイズ選択
  const sizeWrap = el('div', {
    className: 'grid grid-cols-3 gap-2',
    attrs: { role: 'group', 'aria-label': '配置サイズ選択' },
  });
  const sizeBtns: Record<SizeTier, HTMLButtonElement> = {} as Record<SizeTier, HTMLButtonElement>;
  (['sm', 'md', 'lg'] as SizeTier[]).forEach((tier) => {
    const btn = el('button', {
      className: 'nashi-btn-transition min-h-[44px] rounded-xl border-2 py-2 text-xs font-black',
      text: `${GAME_CONFIG.sizeSpecs.media[tier].label}（${GAME_CONFIG.sizeSpecs.media[tier].width}px）`,
      attrs: { type: 'button', 'aria-pressed': 'false' },
    });
    btn.addEventListener('click', () => {
      selectedSize = tier;
      refreshSizeButtons();
    });
    sizeBtns[tier] = btn;
    sizeWrap.appendChild(btn);
  });

  const refreshSizeButtons = () => {
    (['sm', 'md', 'lg'] as SizeTier[]).forEach((tier) => {
      const active = tier === selectedSize;
      sizeBtns[tier].setAttribute('aria-pressed', active ? 'true' : 'false');
      sizeBtns[tier].className = active
        ? 'nashi-btn-transition min-h-[44px] rounded-xl border-2 border-nashi-700 bg-nashi-50 text-nashi-800 py-2 text-xs font-black'
        : 'nashi-btn-transition min-h-[44px] rounded-xl border-2 border-beige-300 bg-white hover:bg-beige-150 text-beige-800 py-2 text-xs font-bold';
    });
  };
  refreshSizeButtons();

  const headerCloseBtn = el('button', {
    className:
      'nashi-btn-transition nashi-touch-target inline-flex items-center justify-center rounded-xl bg-beige-200 hover:bg-beige-300 text-beige-900 px-2.5 text-sm font-black',
    text: '✕',
    attrs: { type: 'button', 'aria-label': 'モーダルを閉じる' },
  });
  headerCloseBtn.addEventListener('click', () => dlg.close('dismiss'));

  const cancelBtn = el('button', {
    className:
      'nashi-btn-transition min-h-[44px] rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 text-beige-900 font-bold px-4 py-2.5 text-sm',
    text: 'キャンセル',
    attrs: { type: 'button' },
  });
  cancelBtn.addEventListener('click', () => dlg.close('dismiss'));

  submitBtn.addEventListener('click', () => {
    if (strokes.length === 0) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const file = new File([blob], 'drawing.png', { type: 'image/png' });
      const previewUrl = URL.createObjectURL(file);
      const usedPens = Array.from(
        new Set(strokes.filter((s) => !s.isEraser).map((s) => s.penId)),
      );
      dlg.close('submit');
      onStartDraft({
        post_type: 'draw',
        body_text: '',
        size_tier: selectedSize,
        pos_x: 600,
        pos_y: 600,
        rotation: 0,
        deco_id: paperBg ? 'paper' : 'transparent',
        file,
        previewUrl,
        usedPens,
      });
    }, 'image/png');
  });

  const panel = el('div', {
    className: 'nashi-modal-panel',
    children: [
      el('div', {
        className: 'nashi-modal-header',
        children: [
          el('div', {
            className: 'flex items-center gap-2 min-w-0',
            children: [
              el('h2', {
                className: 'text-base sm:text-lg font-black text-beige-900',
                text: '手書きを貼る（+25pt）',
                attrs: { id: titleId },
              }),
              el('span', {
                className:
                  'rounded-full bg-nashi-100 border border-nashi-300 px-2 py-0.5 text-xs font-black text-nashi-800 tabular-nums shrink-0',
                text: `Lv.${userLevel}`,
              }),
            ],
          }),
          headerCloseBtn,
        ],
      }),
      el('div', {
        className: 'nashi-modal-body flex flex-col gap-3.5',
        children: [canvas, penWrap, widthWrap, sizeWrap],
      }),
      el('div', {
        className: 'nashi-modal-footer',
        children: [cancelBtn, submitBtn],
      }),
    ],
  });

  dlg.dialog.appendChild(panel);
  dlg.show();
}
