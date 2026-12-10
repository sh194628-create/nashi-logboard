// src/features/arcade/previews/SlopeCabinetPreview.ts
// 『タマコロ』筐体CRTモニター用 2D Canvas 実プレイ準拠デモ映像（Three.js 不使用・上限24fps・省電力対応）
// ・実プレイと同じ下り坂3D透視・ジャンプ台/ギャップ・加速パッド・❄️アイスブレーキ・🛡️梨シールドオーブ・障害物粉砕を軽量2D投影で忠実再現

export interface CabinetPreviewOptions {
  staticOnly: boolean;
}

export interface CabinetPreviewController {
  setPaused: (paused: boolean) => void;
  setStaticOnly: (staticOnly: boolean) => void;
  unmount: () => void;
}

type DemoPadKind = 'jump' | 'boost' | 'ice_slow';

interface DemoSegment {
  zStart: number; // 手前 (大きいZ、前進は -Z)
  zEnd: number;   // 奥 (小さいZ)
  yStart: number;
  yEnd: number;
  centerX: number;
  width: number;
}

interface DemoObstacle {
  z: number;
  x: number;
  ySurface: number;
  width: number;
  height: number;
  depth: number;
  moveAmp: number;
  movePhase: number;
  shattered: boolean;
}

interface DemoPad {
  kind: DemoPadKind;
  z: number;
  x: number;
  ySurface: number;
  width: number;
  depth: number;
  triggered: boolean;
}

interface DemoShieldOrb {
  z: number;
  x: number;
  ySurface: number;
  collected: boolean;
  phase: number;
}

interface ShatterShard {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

interface TrailDot {
  x: number;
  y: number;
  z: number;
  life: number;
}

const INTERNAL_W = 384;
const INTERNAL_H = 240;
const FRAME_INTERVAL_MS = 1000 / 24;
const SLOPE_DROP = 0.21;
const BALL_R = 0.55;
const GRAVITY = 34.0;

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

  // シミュレーション状態（実プレイの固定勾配・速度・ギミック挙動を忠実再現）
  let simTime = 0;
  let ballX = 0;
  let ballY = BALL_R;
  let ballZ = 0;
  let vx = 0;
  let vy = 0;
  let vz = 26;
  let grounded = true;
  let hasShield = false;
  let shieldFlash = 0;
  let iceSlowTimer = 0;
  let boostBonus = 0;
  let bannerText = '';
  let bannerColor = '#6EE7B7';
  let bannerTimer = 0;

  let nextSegZ = 10;
  let segCounter = 0;

  const segments: DemoSegment[] = [];
  const obstacles: DemoObstacle[] = [];
  const pads: DemoPad[] = [];
  const orbs: DemoShieldOrb[] = [];
  const shards: ShatterShard[] = [];
  const trails: TrailDot[] = [];
  let trailSpawn = 0;

  const surfaceYAt = (z: number): number => z * SLOPE_DROP;

  const spawnNextSegment = () => {
    segCounter++;
    const hasGap = segCounter > 3 && segCounter % 5 === 0;
    const gapLen = hasGap ? 7.2 : 0;
    const zStart = nextSegZ - gapLen;
    const yStart = surfaceYAt(zStart);
    const len = 22;
    const zEnd = zStart - len;
    const yEnd = surfaceYAt(zEnd);
    const width = 9.4;

    const seg: DemoSegment = {
      zStart,
      zEnd,
      yStart,
      yEnd,
      centerX: 0,
      width,
    };
    segments.push(seg);

    // 次のセグメントがギャップなら手前終端に必ず JUMP パッドを配置（実プレイ準拠）
    const nextWillHaveGap = (segCounter + 1) % 5 === 0;
    if (nextWillHaveGap) {
      const pz = zEnd + 3.0;
      pads.push({
        kind: 'jump',
        z: pz,
        x: 0,
        ySurface: surfaceYAt(pz),
        width: 3.4,
        depth: 4.0,
        triggered: false,
      });
    } else if (segCounter >= 2) {
      const zMid = (zStart + zEnd) * 0.5;
      const pattern = segCounter % 4;
      if (pattern === 1) {
        // 🛡️ 梨シールドオーブ＋障害物
        orbs.push({
          z: zStart - 6,
          x: -2.2,
          ySurface: surfaceYAt(zStart - 6),
          collected: false,
          phase: segCounter * 1.1,
        });
        obstacles.push({
          z: zMid - 2,
          x: 1.8,
          ySurface: surfaceYAt(zMid - 2),
          width: 2.3,
          height: 1.75,
          depth: 1.6,
          moveAmp: 0,
          movePhase: 0,
          shattered: false,
        });
      } else if (pattern === 2) {
        // ❄️ SLOW アイスブレーキマット＋可動障害物
        pads.push({
          kind: 'ice_slow',
          z: zStart - 6,
          x: 2.0,
          ySurface: surfaceYAt(zStart - 6),
          width: 3.0,
          depth: 4.2,
          triggered: false,
        });
        obstacles.push({
          z: zMid - 3,
          x: -1.6,
          ySurface: surfaceYAt(zMid - 3),
          width: 2.2,
          height: 1.75,
          depth: 1.6,
          moveAmp: 1.8,
          movePhase: segCounter * 0.9,
          shattered: false,
        });
      } else if (pattern === 3) {
        // 🟢 SPEED パッド＋両サイド障害物
        pads.push({
          kind: 'boost',
          z: zStart - 5.5,
          x: 0,
          ySurface: surfaceYAt(zStart - 5.5),
          width: 2.8,
          depth: 4.0,
          triggered: false,
        });
        obstacles.push(
          {
            z: zMid - 3,
            x: -2.8,
            ySurface: surfaceYAt(zMid - 3),
            width: 2.2,
            height: 1.75,
            depth: 1.6,
            moveAmp: 0,
            movePhase: 0,
            shattered: false,
          },
          {
            z: zMid - 3,
            x: 2.8,
            ySurface: surfaceYAt(zMid - 3),
            width: 2.2,
            height: 1.75,
            depth: 1.6,
            moveAmp: 0,
            movePhase: 0,
            shattered: false,
          },
        );
      } else {
        // 中央障害物（シールドがあれば豪快に粉砕、なければ回避）
        obstacles.push({
          z: zMid,
          x: 0,
          ySurface: surfaceYAt(zMid),
          width: 2.6,
          height: 1.8,
          depth: 1.6,
          moveAmp: 0,
          movePhase: 0,
          shattered: false,
        });
      }
    }

    nextSegZ = zEnd;
  };

  const resetDemo = () => {
    segments.length = 0;
    obstacles.length = 0;
    pads.length = 0;
    orbs.length = 0;
    shards.length = 0;
    trails.length = 0;
    simTime = 0;
    ballX = 0;
    ballZ = 0;
    ballY = surfaceYAt(0) + BALL_R;
    vx = 0;
    vy = 0;
    vz = 26;
    grounded = true;
    hasShield = false;
    shieldFlash = 0;
    iceSlowTimer = 0;
    boostBonus = 0;
    bannerText = '';
    bannerTimer = 0;
    nextSegZ = 10;
    segCounter = 0;
    for (let i = 0; i < 8; i++) {
      spawnNextSegment();
    }
  };

  resetDemo();

  // カメラ座標からの透視投影（実プレイと同じ固定視線角・平行追従）
  let camX = 0;
  let camY = ballY + 3.8;

  const project = (wx: number, wy: number, wz: number): { sx: number; sy: number; scale: number; relZ: number } | null => {
    const camZ = ballZ + 7.2;
    const dx = wx - camX;
    const dy = wy - camY;
    const dz = camZ - wz; // 前方が正（+depth）
    if (dz <= 0.35) return null;

    // 固定ピッチ角（約12.5°下向き）で回転して実プレイと一致させる
    const pitch = 0.215;
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);
    const viewY = dy * cosP + dz * sinP;
    const viewZ = -dy * sinP + dz * cosP;
    if (viewZ <= 0.35) return null;

    const focal = 195;
    const scale = focal / viewZ;
    const sx = INTERNAL_W * 0.5 + dx * scale;
    const sy = INTERNAL_H * 0.44 - viewY * scale;
    return { sx, sy, scale, relZ: viewZ };
  };

  const stepSim = (dt: number) => {
    if (dt <= 0) return;
    simTime += dt;

    if (iceSlowTimer > 0) iceSlowTimer = Math.max(0, iceSlowTimer - dt);
    if (shieldFlash > 0) shieldFlash = Math.max(0, shieldFlash - dt);
    if (bannerTimer > 0) bannerTimer = Math.max(0, bannerTimer - dt);
    boostBonus = Math.max(0, boostBonus - dt * 5.0);

    const baseSpeed = Math.min(39.5, 24 + (-ballZ) * 0.012);
    const slowMul = iceSlowTimer > 0 ? 0.74 : 1.0;
    vz = Math.min(45.5, baseSpeed * slowMul + boostBonus);

    // AI操舵：ジャンプ台・シールド・アイス・スピードを積極的に狙い、障害物をかわす
    let targetX = Math.sin(simTime * 0.7) * 0.8;

    // 1. 目の前の JUMP パッドを最優先で狙う
    let priorityLock = false;
    for (const p of pads) {
      if (p.triggered) continue;
      const distAhead = ballZ - p.z;
      if (distAhead > 0.5 && distAhead < 22 && p.kind === 'jump') {
        targetX = p.x;
        priorityLock = true;
        break;
      }
    }

    // 2. シールド未所持ならオーブ、高速ならアイスマットも積極的に狙う
    if (!priorityLock) {
      for (const orb of orbs) {
        if (orb.collected) continue;
        const distAhead = ballZ - orb.z;
        if (distAhead > 0.5 && distAhead < 18 && !hasShield) {
          targetX = orb.x;
          priorityLock = true;
          break;
        }
      }
    }
    if (!priorityLock) {
      for (const p of pads) {
        if (p.triggered) continue;
        const distAhead = ballZ - p.z;
        if (distAhead > 0.5 && distAhead < 16 && (p.kind === 'boost' || (p.kind === 'ice_slow' && iceSlowTimer <= 0))) {
          targetX = p.x;
          priorityLock = true;
          break;
        }
      }
    }

    // 3. 障害物回避（シールド装備中はたまにわざと突っ込んで粉砕演出を見せる！）
    for (const obs of obstacles) {
      if (obs.shattered) continue;
      const curObsX = obs.x + Math.sin(simTime * 2.1 + obs.movePhase) * obs.moveAmp;
      const distAhead = ballZ - obs.z;
      if (distAhead > 0.2 && distAhead < 15 && Math.abs(targetX - curObsX) < obs.width * 0.5 + 1.0) {
        if (hasShield && obs.x === 0 && distAhead < 11) {
          // シールド粉砕デモ！
          targetX = curObsX;
        } else {
          targetX = curObsX >= 0 ? -2.8 : 2.8;
        }
        break;
      }
    }

    const desiredVx = Math.max(-14, Math.min(14, (targetX - ballX) * 6.5));
    vx += (desiredVx - vx) * Math.min(1, dt * 11);

    ballZ -= vz * dt;
    ballX = Math.max(-3.8, Math.min(3.8, ballX + vx * dt));
    vy -= GRAVITY * dt;
    ballY += vy * dt;

    // 接地判定（セグメント上のみ接地、ギャップ上は空中）
    grounded = false;
    for (const seg of segments) {
      if (ballZ <= seg.zStart + 0.3 && ballZ >= seg.zEnd - 0.3) {
        const surfY = surfaceYAt(ballZ);
        if (ballY - BALL_R <= surfY + 0.18 && vy <= 2.5) {
          ballY = surfY + BALL_R;
          vy = -vz * SLOPE_DROP;
          grounded = true;
        }
        break;
      }
    }
    // 万一落ちすぎたら安全復帰
    if (ballY < surfaceYAt(ballZ) - 5) {
      ballY = surfaceYAt(ballZ) + BALL_R;
      vy = 0;
      grounded = true;
    }

    // パッド判定
    for (const p of pads) {
      if (p.triggered) continue;
      if (Math.abs(ballZ - p.z) < p.depth * 0.5 + 0.5 && Math.abs(ballX - p.x) < p.width * 0.5 + 0.6 && grounded) {
        p.triggered = true;
        if (p.kind === 'jump') {
          vy = 13.4;
          grounded = false;
        } else if (p.kind === 'boost') {
          boostBonus = 6.0;
        } else {
          iceSlowTimer = 3.2;
          boostBonus = 0;
          bannerText = '❄️ アイスブレーキ！減速中';
          bannerColor = '#7DD3FC';
          bannerTimer = 2.0;
        }
      }
    }

    // シールドオーブ取得判定
    for (const orb of orbs) {
      if (orb.collected) continue;
      const dist = Math.hypot(ballX - orb.x, ballZ - orb.z);
      if (dist < 1.65) {
        orb.collected = true;
        hasShield = true;
        bannerText = '🛡️ 梨シールド装備！';
        bannerColor = '#6EE7B7';
        bannerTimer = 2.0;
      }
    }

    // 障害物衝突（デモはシールド粉砕で見せ場を作り、未所持時は安全回避）
    for (const obs of obstacles) {
      if (obs.shattered) continue;
      const curObsX = obs.x + Math.sin(simTime * 2.1 + obs.movePhase) * obs.moveAmp;
      if (
        Math.abs(ballZ - obs.z) < obs.depth * 0.5 + BALL_R &&
        Math.abs(ballX - curObsX) < obs.width * 0.5 + BALL_R * 0.8 &&
        ballY < obs.ySurface + obs.height + 0.2
      ) {
        obs.shattered = true;
        if (hasShield) {
          hasShield = false;
          shieldFlash = 0.5;
          bannerText = '💥 シールド防御！障害物粉砕！';
          bannerColor = '#FDE68A';
          bannerTimer = 2.0;
        }
        for (let k = 0; k < 8; k++) {
          shards.push({
            x: curObsX + (Math.random() - 0.5) * 1.2,
            y: obs.ySurface + 0.9,
            z: obs.z,
            vx: (Math.random() - 0.5) * 10,
            vy: 3 + Math.random() * 6,
            vz: -vz * 0.5 - Math.random() * 6,
            life: 0.75,
          });
        }
      }
    }

    // 破片＆トレイル更新
    for (let i = shards.length - 1; i >= 0; i--) {
      const sh = shards[i]!;
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.z += sh.vz * dt;
      sh.vy -= 22 * dt;
      sh.life -= dt;
      if (sh.life <= 0) shards.splice(i, 1);
    }

    trailSpawn += dt;
    if (trailSpawn >= 0.04) {
      trailSpawn = 0;
      trails.push({ x: ballX, y: ballY - 0.12, z: ballZ + 0.5, life: 1.0 });
    }
    for (let i = trails.length - 1; i >= 0; i--) {
      trails[i]!.life -= dt * 3.0;
      if (trails[i]!.life <= 0) trails.splice(i, 1);
    }

    // カメラ追従（実プレイと同一ロジック）
    camX += (ballX - camX) * (1 - Math.exp(-14 * dt));
    const targetCamY = ballY + 3.8;
    camY += (targetCamY - camY) * (1 - Math.exp(-7 * dt));

    // コース無限生成＆後方掃除
    while (nextSegZ > ballZ - 125) {
      spawnNextSegment();
    }
    while (segments.length > 0 && segments[0]!.zEnd > ballZ + 18) {
      segments.shift();
    }
    while (obstacles.length > 0 && obstacles[0]!.z > ballZ + 14) {
      obstacles.shift();
    }
    while (pads.length > 0 && pads[0]!.z > ballZ + 14) {
      pads.shift();
    }
    while (orbs.length > 0 && orbs[0]!.z > ballZ + 14) {
      orbs.shift();
    }

    // 一定距離進んだら浮動小数点精度維持のためシームレスリセット
    if (-ballZ > 3600) {
      resetDemo();
    }
  };

  // 静止画エコプレビューでも見栄えする瞬間（シールド＆ギミック表示）まで初期送り
  for (let i = 0; i < 36; i++) {
    stepSim(1 / 24);
  }

  const drawQuad3D = (
    p0: { x: number; y: number; z: number },
    p1: { x: number; y: number; z: number },
    p2: { x: number; y: number; z: number },
    p3: { x: number; y: number; z: number },
    fill: string,
    stroke?: string,
    lineWidth = 1,
  ) => {
    if (!ctx) return;
    const s0 = project(p0.x, p0.y, p0.z);
    const s1 = project(p1.x, p1.y, p1.z);
    const s2 = project(p2.x, p2.y, p2.z);
    const s3 = project(p3.x, p3.y, p3.z);
    if (!s0 || !s1 || !s2 || !s3) return;
    ctx.beginPath();
    ctx.moveTo(s0.sx, s0.sy);
    ctx.lineTo(s1.sx, s1.sy);
    ctx.lineTo(s2.sx, s2.sy);
    ctx.lineTo(s3.sx, s3.sy);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  };

  const drawFrame = (dtSec: number) => {
    if (!ctx) return;
    stepSim(dtSec);

    // 1. 背景（実プレイ同様：通常 #040906 / ❄️アイス減速中 #04121B）
    const isIceBg = iceSlowTimer > 0;
    const bgGrad = ctx.createLinearGradient(0, 0, 0, INTERNAL_H);
    bgGrad.addColorStop(0, isIceBg ? '#031320' : '#030805');
    bgGrad.addColorStop(0.55, isIceBg ? '#08263A' : '#091B11');
    bgGrad.addColorStop(1, isIceBg ? '#04121B' : '#040906');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, INTERNAL_W, INTERNAL_H);

    // 2. スロープ床セグメントを奥から手前へ描画
    const visibleSegs = [...segments].sort((a, b) => a.zEnd - b.zEnd);
    for (const seg of visibleSegs) {
      const hw = seg.width * 0.5;
      const z0 = Math.min(seg.zStart, ballZ + 5.5);
      const z1 = seg.zEnd;
      if (z0 <= z1) continue;

      const y0 = surfaceYAt(z0);
      const y1 = surfaceYAt(z1);

      // 床本体
      drawQuad3D(
        { x: -hw, y: y1, z: z1 },
        { x: hw, y: y1, z: z1 },
        { x: hw, y: y0, z: z0 },
        { x: -hw, y: y0, z: z0 },
        '#0D2316',
        '#85C850',
        1.4,
      );

      // レーン内グリッド線（横＆縦）
      ctx.strokeStyle = 'rgba(133, 200, 80, 0.25)';
      ctx.lineWidth = 0.85;
      for (const ratio of [-0.333, 0.333]) {
        const a = project(hw * ratio, y1, z1);
        const b = project(hw * ratio, y0, z0);
        if (a && b) {
          ctx.beginPath();
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
          ctx.stroke();
        }
      }
      for (let gz = Math.ceil(z1 / 4) * 4; gz < z0; gz += 4) {
        const gy = surfaceYAt(gz);
        const l = project(-hw, gy, gz);
        const r = project(hw, gy, gz);
        if (l && r) {
          ctx.beginPath();
          ctx.moveTo(l.sx, l.sy);
          ctx.lineTo(r.sx, r.sy);
          ctx.stroke();
        }
      }
    }

    // 3. パッド描画（JUMP / SPEED / ❄️ SLOW）
    for (const p of pads) {
      if (p.z > ballZ + 4 || p.z < ballZ - 95) continue;
      const hw = p.width * 0.5;
      const hd = p.depth * 0.5;
      const zNear = p.z + hd;
      const zFar = p.z - hd;
      const fill =
        p.kind === 'jump'
          ? '#E5B230'
          : p.kind === 'boost'
            ? '#24C78F'
            : '#38BDF8';
      const stroke =
        p.kind === 'jump'
          ? '#FFF5C0'
          : p.kind === 'boost'
            ? '#D5FFF0'
            : '#F0F9FF';

      drawQuad3D(
        { x: p.x - hw, y: surfaceYAt(zFar) + 0.04, z: zFar },
        { x: p.x + hw, y: surfaceYAt(zFar) + 0.04, z: zFar },
        { x: p.x + hw, y: surfaceYAt(zNear) + 0.04, z: zNear },
        { x: p.x - hw, y: surfaceYAt(zNear) + 0.04, z: zNear },
        fill,
        stroke,
        1.2,
      );

      // パッド中央のシェブロン/ラベル
      const centerP = project(p.x, surfaceYAt(p.z) + 0.08, p.z);
      if (centerP && centerP.scale > 4.5) {
        ctx.fillStyle = p.kind === 'jump' ? '#3B2500' : p.kind === 'boost' ? '#043825' : '#082F49';
        ctx.font = `900 ${Math.max(6, Math.min(11, Math.round(centerP.scale * 0.65)))}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.kind === 'jump' ? '▲JUMP' : p.kind === 'boost' ? '▲SPD' : '▼SLOW', centerP.sx, centerP.sy);
      }
    }

    // 4. 立体オブジェクト（障害物＆🛡️シールドオーブ）をZソートして奥から描画
    type DrawItem = { z: number; draw: () => void };
    const drawQueue: DrawItem[] = [];

    for (const obs of obstacles) {
      if (obs.shattered || obs.z > ballZ + 4 || obs.z < ballZ - 95) continue;
      const curX = obs.x + Math.sin(simTime * 2.1 + obs.movePhase) * obs.moveAmp;
      drawQueue.push({
        z: obs.z,
        draw: () => {
          const hw = obs.width * 0.5;
          const hd = obs.depth * 0.5;
          const yBotNear = surfaceYAt(obs.z + hd);
          const yBotFar = surfaceYAt(obs.z - hd);
          const h = obs.height;
          // 上面
          drawQuad3D(
            { x: curX - hw, y: yBotFar + h, z: obs.z - hd },
            { x: curX + hw, y: yBotFar + h, z: obs.z - hd },
            { x: curX + hw, y: yBotNear + h, z: obs.z + hd },
            { x: curX - hw, y: yBotNear + h, z: obs.z + hd },
            '#EF4444',
            '#FCA5A5',
            0.9,
          );
          // 正面
          drawQuad3D(
            { x: curX - hw, y: yBotNear + h, z: obs.z + hd },
            { x: curX + hw, y: yBotNear + h, z: obs.z + hd },
            { x: curX + hw, y: yBotNear, z: obs.z + hd },
            { x: curX - hw, y: yBotNear, z: obs.z + hd },
            '#B91C1C',
            '#FF8A95',
            1.1,
          );
        },
      });
    }

    for (const orb of orbs) {
      if (orb.collected || orb.z > ballZ + 4 || orb.z < ballZ - 95) continue;
      drawQueue.push({
        z: orb.z,
        draw: () => {
          const bob = 1.05 + Math.sin(simTime * 4.5 + orb.phase) * 0.25;
          const p = project(orb.x, orb.ySurface + bob, orb.z);
          if (!p) return;
          const r = Math.max(2.5, p.scale * 0.52);
          // 黄金ハローリング
          ctx.strokeStyle = '#FEF08A';
          ctx.lineWidth = Math.max(1, r * 0.2);
          ctx.beginPath();
          ctx.ellipse(p.sx, p.sy, r * 1.45, r * 0.58, Math.sin(simTime * 3) * 0.4, 0, Math.PI * 2);
          ctx.stroke();
          // エメラルドコア
          const g = ctx.createRadialGradient(p.sx - r * 0.25, p.sy - r * 0.25, 1, p.sx, p.sy, r);
          g.addColorStop(0, '#D1FAE5');
          g.addColorStop(0.55, '#34D399');
          g.addColorStop(1, '#047857');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
          ctx.fill();
        },
      });
    }

    drawQueue.sort((a, b) => a.z - b.z);
    for (const item of drawQueue) item.draw();

    // 粉砕パーティクル
    for (const sh of shards) {
      const p = project(sh.x, sh.y, sh.z);
      if (!p) continue;
      const s = Math.max(2, p.scale * 0.28 * sh.life);
      ctx.fillStyle = '#FCA5A5';
      ctx.fillRect(p.sx - s * 0.5, p.sy - s * 0.5, s, s);
    }

    // 5. 走行トレイル球
    for (const tr of trails) {
      const p = project(tr.x, tr.y, tr.z);
      if (!p) continue;
      const r = Math.max(1.5, p.scale * 0.26 * tr.life);
      ctx.fillStyle = `rgba(133, 200, 80, ${(tr.life * 0.48).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. プレイヤーボール（実プレイの二十面体ワイヤーフレーム＋接地影＋🛡️バリアドーム）
    const groundShadowP = project(ballX, surfaceYAt(ballZ) + 0.03, ballZ);
    const ballP = project(ballX, ballY, ballZ);
    if (groundShadowP) {
      const airGap = Math.max(0, ballY - BALL_R - surfaceYAt(ballZ));
      const shadowScale = Math.max(0.45, 1 - airGap * 0.08);
      const sr = groundShadowP.scale * BALL_R * shadowScale;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.beginPath();
      ctx.ellipse(groundShadowP.sx, groundShadowP.sy, sr * 1.1, sr * 0.36, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    if (ballP) {
      const r = ballP.scale * BALL_R;
      const bGrad = ctx.createRadialGradient(
        ballP.sx - r * 0.3,
        ballP.sy - r * 0.32,
        1.5,
        ballP.sx,
        ballP.sy,
        r,
      );
      bGrad.addColorStop(0, '#E8FFAE');
      bGrad.addColorStop(0.55, '#8FD14F');
      bGrad.addColorStop(1, '#1D4D26');
      ctx.fillStyle = bGrad;
      ctx.beginPath();
      ctx.arc(ballP.sx, ballP.sy, r, 0, Math.PI * 2);
      ctx.fill();

      // 回転ワイヤーフレーム演出（実プレイの二重構造を再現）
      ctx.save();
      ctx.beginPath();
      ctx.arc(ballP.sx, ballP.sy, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.strokeStyle = 'rgba(230, 255, 173, 0.68)';
      ctx.lineWidth = 1;
      const rollPhase = (-ballZ / BALL_R) % Math.PI;
      for (let i = -1; i <= 1; i++) {
        const yOff = Math.sin(rollPhase + i * 1.05) * r * 0.88;
        ctx.beginPath();
        ctx.ellipse(ballP.sx, ballP.sy + yOff, r * 0.96, r * 0.24, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.ellipse(ballP.sx, ballP.sy, r * 0.42, r, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      ctx.strokeStyle = '#E6FFAD';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(ballP.sx, ballP.sy, r, 0, Math.PI * 2);
      ctx.stroke();

      // 🛡️ シールド装備中の保護バリアドーム＆黄金リング
      if (hasShield || (shieldFlash > 0 && Math.floor(simTime * 20) % 2 === 0)) {
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.78)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(ballP.sx, ballP.sy, r * 1.42, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(254, 240, 138, 0.88)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(ballP.sx, ballP.sy, r * 1.54, r * 0.45, Math.sin(simTime * 2.4) * 0.22, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // 7. 実プレイ準拠ミニHUD（左上ピル＋発動バナー）
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(6, 14, 10, 0.80)';
    ctx.strokeStyle = 'rgba(133, 200, 80, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(8, 8, 156, hasShield || iceSlowTimer > 0 ? 48 : 34, 8);
    ctx.fill();
    ctx.stroke();

    const distMeters = Math.floor(-ballZ);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#E8FFAE';
    ctx.font = '900 13px monospace';
    ctx.fillText(`${distMeters}m`, 15, 23);

    // モードバッジ
    ctx.fillStyle = '#0A2F42';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
    ctx.beginPath();
    ctx.roundRect(74, 11, 48, 14, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#BAE6FD';
    ctx.font = 'bold 8px sans-serif';
    ctx.fillText('🛡️ 修行', 80, 21);

    // 試合時間＆速度
    const mins = Math.floor(simTime / 60);
    const secs = (simTime % 60).toFixed(1).padStart(4, '0');
    ctx.fillStyle = '#BAE6FD';
    ctx.font = 'bold 9px monospace';
    ctx.fillText(`⏱ ${String(mins).padStart(2, '0')}:${secs}`, 15, 36);
    ctx.fillStyle = '#9BD9A8';
    ctx.fillText(`SPD ${Math.round(vz)}`, 92, 36);

    if (hasShield || iceSlowTimer > 0) {
      ctx.font = 'bold 8px sans-serif';
      let bx = 15;
      if (hasShield) {
        ctx.fillStyle = '#6EE7B7';
        ctx.fillText('🛡️ シールド中', bx, 50);
        bx += 66;
      }
      if (iceSlowTimer > 0) {
        ctx.fillStyle = '#7DD3FC';
        ctx.fillText(`❄️ 減速 ${iceSlowTimer.toFixed(1)}s`, bx, 50);
      }
    }

    // 右上 DEMO / ECO バッジ
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(199, 249, 155, 0.82)';
    ctx.font = 'bold 9px monospace';
    ctx.fillText(staticOnly ? 'ECO PREVIEW' : 'LIVE DEMO', INTERNAL_W - 10, 19);

    // ギミック発動バナー
    if (bannerTimer > 0 && bannerText) {
      ctx.fillStyle = 'rgba(6, 28, 22, 0.88)';
      ctx.strokeStyle = bannerColor;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(INTERNAL_W * 0.5 - 86, 44, 172, 18, 9);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = bannerColor;
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(bannerText, INTERNAL_W * 0.5, 56);
    }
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
    if (lastFrameTime === 0) lastFrameTime = now;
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
