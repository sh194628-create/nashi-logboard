// src/features/arcade/previews/SlopeCabinetPreview.ts
// Slope:梨 Edition の筐体CRTモニター用 2D Canvas 軽量デモ映像（Three.js 不使用・上限24fps・省電力対応）

export interface CabinetPreviewOptions {
  staticOnly: boolean;
}

export interface CabinetPreviewController {
  setPaused: (paused: boolean) => void;
  setStaticOnly: (staticOnly: boolean) => void;
  unmount: () => void;
}

interface DemoObstacle {
  lane: -1 | 0 | 1;
  z: number; // 1.0 (奥) -> 0.05 (手前)
}

const INTERNAL_W = 320;
const INTERNAL_H = 200;
const FRAME_INTERVAL_MS = 1000 / 24; // 最大24fps制限

export function mountSlopeCabinetPreview(
  canvas: HTMLCanvasElement,
  options: CabinetPreviewOptions,
): CabinetPreviewController {
  canvas.width = INTERNAL_W;
  canvas.height = INTERNAL_H;

  const ctx = canvas.getContext('2d');
  let staticOnly = options.staticOnly;
  let paused = false;
  let destroyed = false;
  let rafId: number | null = null;
  let lastFrameTime = 0;
  let simTime = 1.6;

  const obstacles: DemoObstacle[] = [
    { lane: 0, z: 0.34 },
    { lane: -1, z: 0.66 },
    { lane: 1, z: 0.96 },
  ];

  let ballLanePos = 0.7;

  const drawFrame = (dtSec: number) => {
    if (!ctx) return;

    simTime += dtSec;

    // 障害物の前進＆リサイクル
    if (dtSec > 0) {
      for (const obs of obstacles) {
        obs.z -= dtSec * 0.42;
        if (obs.z < 0.06) {
          obs.z += 0.96;
          const lanes: Array<-1 | 0 | 1> = [-1, 0, 1];
          obs.lane = lanes[Math.floor((simTime * 3.7 + obs.z * 11) % 3)] ?? 0;
        }
      }

      // 一番手前の障害物を自動でかわすAIデモ移動
      let nearest: DemoObstacle | null = null;
      for (const obs of obstacles) {
        if (obs.z > 0.10 && (!nearest || obs.z < nearest.z)) {
          nearest = obs;
        }
      }
      let targetLane = 0;
      if (nearest && nearest.z < 0.58) {
        if (nearest.lane === 0) {
          targetLane = Math.sin(simTime * 0.9) >= 0 ? 0.85 : -0.85;
        } else {
          targetLane = -nearest.lane * 0.65;
        }
      }
      ballLanePos += (targetLane - ballLanePos) * Math.min(1, dtSec * 6.5);
    }

    // 1. 背景グラデーション（サイバー深夜空）
    const skyGrad = ctx.createLinearGradient(0, 0, 0, INTERNAL_H);
    skyGrad.addColorStop(0, '#040B07');
    skyGrad.addColorStop(0.42, '#0A1F14');
    skyGrad.addColorStop(1, '#040906');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, INTERNAL_W, INTERNAL_H);

    const horizonY = 58;
    const centerX = INTERNAL_W * 0.5;

    // 地平線のネオングロー
    const glowGrad = ctx.createRadialGradient(centerX, horizonY, 4, centerX, horizonY, 130);
    glowGrad.addColorStop(0, 'rgba(133, 200, 80, 0.34)');
    glowGrad.addColorStop(1, 'rgba(133, 200, 80, 0)');
    ctx.fillStyle = glowGrad;
    ctx.fillRect(0, 0, INTERNAL_W, INTERNAL_H);

    // 2. 遠近法スロープロード（台形）
    const topHalfW = 18;
    const botHalfW = 136;

    ctx.beginPath();
    ctx.moveTo(centerX - topHalfW, horizonY);
    ctx.lineTo(centerX + topHalfW, horizonY);
    ctx.lineTo(centerX + botHalfW, INTERNAL_H);
    ctx.lineTo(centerX - botHalfW, INTERNAL_H);
    ctx.closePath();

    const roadGrad = ctx.createLinearGradient(0, horizonY, 0, INTERNAL_H);
    roadGrad.addColorStop(0, '#0B1D13');
    roadGrad.addColorStop(1, '#0F2A1B');
    ctx.fillStyle = roadGrad;
    ctx.fill();

    // レーン縦線
    ctx.strokeStyle = 'rgba(133, 200, 80, 0.42)';
    ctx.lineWidth = 1.2;
    for (const ratio of [-1, -0.333, 0.333, 1]) {
      ctx.beginPath();
      ctx.moveTo(centerX + topHalfW * ratio, horizonY);
      ctx.lineTo(centerX + botHalfW * ratio, INTERNAL_H);
      ctx.stroke();
    }

    // 外枠エッジ強調
    ctx.strokeStyle = '#85C850';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(centerX - topHalfW, horizonY);
    ctx.lineTo(centerX - botHalfW, INTERNAL_H);
    ctx.moveTo(centerX + topHalfW, horizonY);
    ctx.lineTo(centerX + botHalfW, INTERNAL_H);
    ctx.stroke();

    // 横スクロールグリッド線（奥から手前へ流れる遠近感）
    const scrollOffset = (simTime * 1.4) % 1;
    ctx.strokeStyle = 'rgba(133, 200, 80, 0.30)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 9; i++) {
      const linearT = ((i + scrollOffset) / 9);
      const perspT = linearT * linearT; // 手前ほど間隔が広がる
      const y = horizonY + (INTERNAL_H - horizonY) * perspT;
      const hw = topHalfW + (botHalfW - topHalfW) * perspT;
      ctx.beginPath();
      ctx.moveTo(centerX - hw, y);
      ctx.lineTo(centerX + hw, y);
      ctx.stroke();
    }

    // 3. 赤い障害物ブロック（奥から順にソートして描画）
    const sortedObs = [...obstacles].sort((a, b) => b.z - a.z);
    for (const obs of sortedObs) {
      const closeness = 1 - Math.min(0.98, Math.max(0.02, obs.z));
      const persp = closeness * closeness;
      const y = horizonY + (INTERNAL_H - horizonY) * persp;
      const roadHalfW = topHalfW + (botHalfW - topHalfW) * persp;
      const x = centerX + obs.lane * roadHalfW * 0.62;
      const size = 6 + 34 * persp;

      ctx.fillStyle = '#D92638';
      ctx.fillRect(x - size * 0.5, y - size, size, size);

      ctx.strokeStyle = '#FF8A95';
      ctx.lineWidth = Math.max(1, 1.6 * persp);
      ctx.strokeRect(x - size * 0.5, y - size, size, size);
    }

    // 4. 梨カラーボール（手前中央付近）
    const ballY = INTERNAL_H - 28;
    const ballX = centerX + ballLanePos * 68;
    const ballR = 13;

    // 接地シャドウ
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath();
    ctx.ellipse(ballX, ballY + ballR * 0.85, ballR * 1.05, ballR * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();

    // ボール本体グラデーション
    const ballGrad = ctx.createRadialGradient(
      ballX - ballR * 0.32,
      ballY - ballR * 0.35,
      2,
      ballX,
      ballY,
      ballR,
    );
    ballGrad.addColorStop(0, '#E8FFAE');
    ballGrad.addColorStop(0.55, '#9BD94E');
    ballGrad.addColorStop(1, '#2E723C');
    ctx.fillStyle = ballGrad;
    ctx.beginPath();
    ctx.arc(ballX, ballY, ballR, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#D7FFA2';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 5. CRTミニHUD表示
    ctx.fillStyle = 'rgba(199, 249, 155, 0.88)';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(staticOnly ? 'ECO PREVIEW' : 'DEMO PLAY', 10, 16);

    const demoScore = 120 + Math.floor(simTime * 18);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#F4C95D';
    ctx.fillText(`${demoScore}m`, INTERNAL_W - 10, 16);
  };

  const stopLoop = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const loop = (now: number) => {
    if (destroyed || paused || staticOnly) {
      rafId = null;
      return;
    }
    if (lastFrameTime === 0) {
      lastFrameTime = now;
    }
    const elapsed = now - lastFrameTime;
    if (elapsed >= FRAME_INTERVAL_MS) {
      const dtSec = Math.min(0.1, elapsed / 1000);
      lastFrameTime = now - (elapsed % FRAME_INTERVAL_MS);
      drawFrame(dtSec);
    }
    rafId = window.requestAnimationFrame(loop);
  };

  const syncRunState = () => {
    stopLoop();
    if (destroyed) return;
    if (staticOnly || paused) {
      drawFrame(0);
      return;
    }
    lastFrameTime = 0;
    drawFrame(0);
    rafId = window.requestAnimationFrame(loop);
  };

  syncRunState();

  return {
    setPaused: (nextPaused: boolean) => {
      if (paused === nextPaused) return;
      paused = nextPaused;
      syncRunState();
    },
    setStaticOnly: (nextStatic: boolean) => {
      if (staticOnly === nextStatic) return;
      staticOnly = nextStatic;
      syncRunState();
    },
    unmount: () => {
      destroyed = true;
      stopLoop();
    },
  };
}
