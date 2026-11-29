// src/features/arcade/previews/NashipakuCabinetPreview.ts
// 『ナシパク』筐体CRTモニター用 2D Canvas 軽量デモ映像（上限24fps・省電力対応）

import type {
  CabinetPreviewController,
  CabinetPreviewOptions,
} from './SlopeCabinetPreview';

const W = 320;
const H = 200;
const FRAME_MS = 1000 / 24;

export function mountNashipakuCabinetPreview(
  canvas: HTMLCanvasElement,
  options: CabinetPreviewOptions,
): CabinetPreviewController {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  let staticOnly = options.staticOnly;
  let paused = false;
  let destroyed = false;
  let rafId: number | null = null;
  let lastMs = 0;
  let simTime = 0.8;

  const draw = (dt: number) => {
    if (!ctx) return;
    simTime += dt;

    ctx.fillStyle = '#050C08';
    ctx.fillRect(0, 0, W, H);

    // ミニ迷路壁ブロック描画
    ctx.fillStyle = '#0F2E1C';
    ctx.strokeStyle = '#85C850';
    ctx.lineWidth = 2;

    const walls = [
      [18, 28, 284, 10],
      [18, 174, 284, 10],
      [44, 58, 76, 22],
      [200, 58, 76, 22],
      [142, 54, 36, 56],
      [44, 124, 84, 22],
      [192, 124, 84, 22],
    ];
    for (const [wx, wy, ww, wh] of walls) {
      ctx.fillRect(wx, wy, ww, wh);
      ctx.strokeRect(wx, wy, ww, wh);
    }

    // ループ軌道を走るナシパクと敵キャラ
    const loopT = (simTime * 0.38) % 1;
    const trackY = loopT < 0.5 ? 102 : 158;
    const pacX = loopT < 0.5 ? 30 + (loopT * 2) * 260 : 290 - ((loopT - 0.5) * 2) * 260;
    const dir = loopT < 0.5 ? 0 : Math.PI;
    const frightened = loopT >= 0.5;

    // 梨の種ドット
    for (let i = 0; i < 11; i++) {
      const dx = 36 + i * 25;
      if (!frightened && dx < pacX) continue;
      ctx.fillStyle = '#ECFCCB';
      ctx.beginPath();
      ctx.arc(dx, 102, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // パワー黄金梨（四隅風）
    const pulse = 5.5 + Math.sin(simTime * 6) * 1.2;
    ctx.fillStyle = '#FACC15';
    ctx.beginPath();
    ctx.arc(286, 48, pulse, 0, Math.PI * 2);
    ctx.arc(34, 160, pulse, 0, Math.PI * 2);
    ctx.fill();

    // ナシパク本体（パクパク開閉）
    const mouth = 0.12 + Math.abs(Math.sin(simTime * 11)) * 0.52;
    ctx.fillStyle = '#A3E635';
    ctx.beginPath();
    ctx.moveTo(pacX, trackY);
    ctx.arc(pacX, trackY, 11, dir + mouth, dir + Math.PI * 2 - mouth);
    ctx.closePath();
    ctx.fill();

    // 頭の小さな葉っぱ
    ctx.fillStyle = '#22C55E';
    ctx.beginPath();
    ctx.ellipse(pacX, trackY - 12, 4.5, 2.5, -0.4, 0, Math.PI * 2);
    ctx.fill();

    // 敵キャラ2体（通常時は追跡、後半はいじけ青モード）
    const enemyColors = frightened ? ['#3B82F6', '#3B82F6'] : ['#FF4D5E', '#FF85C0'];
    enemyColors.forEach((col, idx) => {
      const offset = (idx + 1) * 34;
      const gx = loopT < 0.5 ? Math.max(24, pacX - offset) : Math.min(296, pacX - offset);
      const gy = trackY;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(gx, gy - 2, 9.5, Math.PI, 0);
      ctx.lineTo(gx + 9.5, gy + 8);
      ctx.lineTo(gx + 4, gy + 5);
      ctx.lineTo(gx, gy + 8);
      ctx.lineTo(gx - 4, gy + 5);
      ctx.lineTo(gx - 9.5, gy + 8);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(gx - 3.2, gy - 2, 2.3, 0, Math.PI * 2);
      ctx.arc(gx + 3.2, gy - 2, 2.3, 0, Math.PI * 2);
      ctx.fill();
    });

    // HUD
    ctx.fillStyle = '#C7F99B';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(staticOnly ? 'ECO PREVIEW' : 'SCORE / TIME ATTACK', 12, 18);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#F4C95D';
    ctx.fillText(`${2400 + Math.floor(simTime * 120)}pt`, W - 12, 18);
  };

  const stop = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const tick = (now: number) => {
    if (destroyed || paused || staticOnly) {
      rafId = null;
      return;
    }
    if (!lastMs) lastMs = now;
    const elapsed = now - lastMs;
    if (elapsed >= FRAME_MS) {
      lastMs = now - (elapsed % FRAME_MS);
      draw(Math.min(0.1, elapsed / 1000));
    }
    rafId = window.requestAnimationFrame(tick);
  };

  const sync = () => {
    stop();
    if (destroyed) return;
    draw(0);
    if (!paused && !staticOnly) {
      lastMs = 0;
      rafId = window.requestAnimationFrame(tick);
    }
  };

  sync();

  return {
    setPaused: (p) => {
      if (paused === p) return;
      paused = p;
      sync();
    },
    setStaticOnly: (s) => {
      if (staticOnly === s) return;
      staticOnly = s;
      sync();
    },
    unmount: () => {
      destroyed = true;
      stop();
    },
  };
}
