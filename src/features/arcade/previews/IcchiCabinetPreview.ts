// src/features/arcade/previews/IcchiCabinetPreview.ts
// 『一致するまで終われまテン』筐体CRTモニター用 2D Canvas 軽量デモ映像（上限24fps・省電力対応）

import type {
  CabinetPreviewController,
  CabinetPreviewOptions,
} from './SlopeCabinetPreview';

const W = 320;
const H = 200;
const FRAME_MS = 1000 / 24;

export function mountIcchiCabinetPreview(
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
  let simTime = 2.2;

  const draw = (dt: number) => {
    if (!ctx) return;
    simTime += dt;

    // ステージ背景
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#091426');
    bg.addColorStop(1, '#071710');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 上部お題フリップ
    ctx.fillStyle = '#143322';
    ctx.fillRect(20, 26, 280, 34);
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 2;
    ctx.strokeRect(20, 26, 280, 34);

    ctx.fillStyle = '#FEF9C3';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Q. おにぎりの定番の具といえば？', W / 2, 48);

    // 4秒周期でカード一斉オープン → 全員一致演出
    const phase = simTime % 4.0;
    const isRevealed = staticOnly || phase >= 1.4;

    const cards = ['しゃけ', '鮭', 'シャケ', 'イラスト鮭'];
    for (let i = 0; i < 4; i++) {
      const cx = 22 + i * 71;
      const cy = 74;
      const cw = 63;
      const ch = 68;

      const flipScale = isRevealed
        ? Math.min(1, (phase - 1.4) * 5 || 1)
        : 1;
      const drawW = Math.max(4, cw * (staticOnly ? 1 : flipScale));
      const drawX = cx + (cw - drawW) / 2;

      ctx.fillStyle = isRevealed ? '#102B1C' : '#1E293B';
      ctx.fillRect(drawX, cy, drawW, ch);
      ctx.strokeStyle = isRevealed ? '#4ADE80' : '#64748B';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(drawX, cy, drawW, ch);

      if (drawW > 38) {
        ctx.fillStyle = '#94A3B8';
        ctx.font = 'bold 9px monospace';
        ctx.fillText(`P${i + 1}`, cx + cw / 2, cy + 16);

        ctx.fillStyle = isRevealed ? '#ECFCCB' : '#CBD5E1';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText(isRevealed ? cards[i] : '回答済✓', cx + cw / 2, cy + 44);
      }
    }

    if (isRevealed) {
      ctx.fillStyle = 'rgba(22, 101, 52, 0.92)';
      ctx.fillRect(58, 152, 204, 24);
      ctx.strokeStyle = '#FACC15';
      ctx.strokeRect(58, 152, 204, 24);
      ctx.fillStyle = '#FEF08A';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText('⭕ 全員一致！ 8 / 10問 クリア！', W / 2, 168);
    } else {
      ctx.fillStyle = '#93C5FD';
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText('せーの……オープン！', W / 2, 166);
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = '#C7F99B';
    ctx.font = 'bold 10px monospace';
    ctx.fillText('2〜20 PLAYERS MULTI', 12, 17);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#F4C95D';
    ctx.fillText('LIVE SYNC', W - 12, 17);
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
