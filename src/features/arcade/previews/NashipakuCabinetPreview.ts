// src/features/arcade/previews/NashipakuCabinetPreview.ts
// 『ナシパク』筐体CRTモニター用 2D Canvas 実プレイ準拠デモ映像（上限24fps・省電力対応）
// ・実プレイと同じ 19×21 迷路（クラシック梨農園）・4体ライバル敵・ワープトンネル・パワー黄金梨いじけ＆撃破スコアポップアップを忠実再現

import type {
  CabinetPreviewController,
  CabinetPreviewOptions,
} from './SlopeCabinetPreview';

type Dir = 'left' | 'right' | 'up' | 'down';

interface DemoGhost {
  color: string;
  x: number;
  y: number;
  dir: Dir;
  homeX: number;
  homeY: number;
  frightenedSec: number;
  eaten: boolean;
  releaseDelay: number;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

const W = 384;
const H = 240;
const FRAME_MS = 1000 / 24;

// 実プレイ（NashipakuGame.ts）の Map 1「クラシック梨農園」と完全一致する 19×21 迷路
const MAZE_TEMPLATE: readonly string[] = [
  '###################',
  '#o.......#.......o#',
  '#.##.###.#.###.##.#',
  '#.................#',
  '#.##.#.#####.#.##.#',
  '#....#...#...#....#',
  '####.### # ###.####',
  '   #.#       #.#   ',
  '####.# ##-## #.####',
  '    .  #HHH#  .    ',
  '####.# ##### #.####',
  '   #.#       #.#   ',
  '####.# ##### #.####',
  '#........#........#',
  '#.##.###.#.###.##.#',
  '#o.#.....P.....#.o#',
  '##.#.#.#####.#.#.##',
  '#....#...#...#....#',
  '#.######.#.######.#',
  '#.................#',
  '###################',
];

const COLS = 19;
const ROWS = 21;
const TILE = 10.5;
const MAZE_H = ROWS * TILE; // 220.5
const MAZE_OX = 166; // 左に実プレイ風ステータスHUD、右に本物19×21迷路を鮮明配置
const MAZE_OY = Math.floor((H - MAZE_H) * 0.5);

const DIRS: readonly Dir[] = ['left', 'right', 'up', 'down'];
const DIR_VEC: Record<Dir, { x: number; y: number }> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
};
const OPPOSITE: Record<Dir, Dir> = {
  left: 'right',
  right: 'left',
  up: 'down',
  down: 'up',
};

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

  let simTime = 0;
  let score = 0;
  let stageNum = 1;
  let dotsRemaining = 0;
  let ghostChain = 0;
  let grid: string[][] = [];
  let playerX = 9;
  let playerY = 15;
  let playerDir: Dir = 'left';
  let bonusPearActive = false;
  let bonusPearTimer = 0;

  const ghosts: DemoGhost[] = [];
  const floaters: FloatingText[] = [];

  const isWallForPlayer = (tx: number, ty: number): boolean => {
    if (ty < 0 || ty >= ROWS) return true;
    const wx = ((tx % COLS) + COLS) % COLS;
    const ch = grid[ty]?.[wx] ?? '#';
    return ch === '#' || ch === '-' || ch === 'H';
  };

  const isWallForGhost = (tx: number, ty: number, allowDoor: boolean): boolean => {
    if (ty < 0 || ty >= ROWS) return true;
    const wx = ((tx % COLS) + COLS) % COLS;
    const ch = grid[ty]?.[wx] ?? '#';
    if (ch === '#') return true;
    if (ch === '-' && !allowDoor) return true;
    return false;
  };

  const resetStage = (keepScore: boolean) => {
    grid = MAZE_TEMPLATE.map((row) => row.split(''));
    dotsRemaining = 0;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const ch = grid[y]![x];
        if (ch === '.' || ch === 'o') dotsRemaining++;
        if (ch === 'P') {
          playerX = x;
          playerY = y;
          grid[y]![x] = ' ';
        }
      }
    }
    playerDir = 'left';
    ghostChain = 0;
    bonusPearActive = false;
    bonusPearTimer = 0;
    floaters.length = 0;
    if (!keepScore) {
      score = 0;
      stageNum = 1;
    }

    ghosts.length = 0;
    ghosts.push(
      { color: '#FF4D5E', x: 9, y: 7, dir: 'left', homeX: 9, homeY: 9, frightenedSec: 0, eaten: false, releaseDelay: 0 },
      { color: '#FF85C0', x: 8, y: 9, dir: 'up', homeX: 8, homeY: 9, frightenedSec: 0, eaten: false, releaseDelay: 1.4 },
      { color: '#38BDF8', x: 9, y: 9, dir: 'up', homeX: 9, homeY: 9, frightenedSec: 0, eaten: false, releaseDelay: 3.0 },
      { color: '#FB923C', x: 10, y: 9, dir: 'up', homeX: 10, homeY: 9, frightenedSec: 0, eaten: false, releaseDelay: 4.8 },
    );
  };

  resetStage(false);

  const choosePlayerDirAtTile = (tx: number, ty: number): Dir => {
    const valid = DIRS.filter((d) => {
      const v = DIR_VEC[d];
      return !isWallForPlayer(tx + v.x, ty + v.y);
    });
    if (valid.length === 0) return playerDir;

    // 進行可能方向を評価（ドット回収＋通常敵回避＋いじけ敵追跡）
    let bestDir = valid[0]!;
    let bestWeight = -Infinity;

    for (const d of valid) {
      const v = DIR_VEC[d];
      const nx = ((tx + v.x) % COLS + COLS) % COLS;
      const ny = ty + v.y;
      let w = d === OPPOSITE[playerDir] ? -18 : 0;

      // 直近1〜3マスのドット・パワー梨を優先
      const ch1 = grid[ny]?.[nx] ?? ' ';
      if (ch1 === 'o') w += 42;
      else if (ch1 === '.') w += 18;
      else {
        const nx2 = ((nx + v.x) % COLS + COLS) % COLS;
        const ny2 = ny + v.y;
        const ch2 = grid[ny2]?.[nx2] ?? '#';
        if (ch2 === 'o') w += 20;
        else if (ch2 === '.') w += 9;
      }

      if (bonusPearActive && Math.hypot(nx - 9, ny - 11) < Math.hypot(tx - 9, ty - 11)) {
        w += 14;
      }

      // 敵キャラとの距離評価
      for (const g of ghosts) {
        if (g.eaten || g.releaseDelay > 0) continue;
        const dist = Math.hypot(nx - g.x, ny - g.y);
        if (g.frightenedSec > 0.6) {
          // パワー状態なら近くのいじけ敵を積極的に追う！
          if (dist < 6) w += (6 - dist) * 11;
        } else {
          // 通常敵からは逃げる
          if (dist < 4.5) w -= (4.8 - dist) * 28;
        }
      }

      // 同じ評価なら微妙な揺らぎでループ回避
      w += Math.sin(simTime * 3.7 + nx * 1.9 + ny * 2.3) * 1.5;
      if (w > bestWeight) {
        bestWeight = w;
        bestDir = d;
      }
    }
    return bestDir;
  };

  const stepSim = (dt: number) => {
    if (dt <= 0) return;
    simTime += dt;

    // 1. ナシパク移動（タイル中心通過時にAI方向選択）
    const pSpeed = 6.2;
    const prevPx = Math.round(playerX);
    const prevPy = Math.round(playerY);
    const pv = DIR_VEC[playerDir];
    const nextPx = playerX + pv.x * pSpeed * dt;
    const nextPy = playerY + pv.y * pSpeed * dt;

    const crossedCenter =
      (pv.x > 0 && playerX <= prevPx && nextPx >= prevPx) ||
      (pv.x < 0 && playerX >= prevPx && nextPx <= prevPx) ||
      (pv.y > 0 && playerY <= prevPy && nextPy >= prevPy) ||
      (pv.y < 0 && playerY >= prevPy && nextPy <= prevPy) ||
      isWallForPlayer(prevPx + pv.x, prevPy + pv.y);

    if (crossedCenter) {
      playerX = prevPx;
      playerY = prevPy;
      playerDir = choosePlayerDirAtTile(prevPx, prevPy);
      const nv = DIR_VEC[playerDir];
      if (!isWallForPlayer(prevPx + nv.x, prevPy + nv.y)) {
        playerX += nv.x * pSpeed * dt * 0.5;
        playerY += nv.y * pSpeed * dt * 0.5;
      }
    } else {
      playerX = nextPx;
      playerY = nextPy;
    }

    if (playerX < -0.45) playerX += COLS;
    if (playerX >= COLS - 0.55) playerX -= COLS;

    // 2. ドット・パワー梨・ボーナス梨回収
    const cx = ((Math.round(playerX) % COLS) + COLS) % COLS;
    const cy = Math.round(playerY);
    const cell = grid[cy]?.[cx];
    if (cell === '.' || cell === 'o') {
      grid[cy]![cx] = ' ';
      dotsRemaining--;
      if (cell === '.') {
        score += 10;
      } else {
        score += 50;
        ghostChain = 0;
        for (const g of ghosts) {
          if (!g.eaten) {
            g.frightenedSec = 6.2;
            g.dir = OPPOSITE[g.dir];
          }
        }
        floaters.push({ x: cx, y: cy, text: 'POWER!', color: '#FACC15', life: 0.9 });
      }
      if (dotsRemaining === 95 || dotsRemaining === 40) {
        bonusPearActive = true;
        bonusPearTimer = 9;
      }
      if (dotsRemaining <= 0) {
        score += 1000;
        stageNum++;
        resetStage(true);
        return;
      }
    }

    if (bonusPearActive) {
      bonusPearTimer -= dt;
      if (bonusPearTimer <= 0) bonusPearActive = false;
      else if (Math.hypot(playerX - 9, playerY - 11) < 0.7) {
        bonusPearActive = false;
        score += 500;
        floaters.push({ x: 9, y: 11, text: '+500', color: '#FDE047', life: 1.0 });
      }
    }

    // 3. 敵キャラ4体の迷路AI移動
    for (const g of ghosts) {
      if (g.releaseDelay > 0) {
        g.releaseDelay = Math.max(0, g.releaseDelay - dt);
        continue;
      }
      if (g.frightenedSec > 0) {
        g.frightenedSec = Math.max(0, g.frightenedSec - dt);
      }

      const inHouse = g.y >= 8 && g.y <= 10 && g.x >= 7 && g.x <= 11;
      const gSpeed = g.eaten ? 9.5 : g.frightenedSec > 0 ? 3.8 : 5.0;

      if (g.eaten && Math.hypot(g.x - g.homeX, g.y - g.homeY) < 0.55) {
        g.eaten = false;
        g.x = g.homeX;
        g.y = g.homeY;
        g.dir = 'up';
      }

      const gxTile = Math.round(g.x);
      const gyTile = Math.round(g.y);
      const gv = DIR_VEC[g.dir];
      const ngX = g.x + gv.x * gSpeed * dt;
      const ngY = g.y + gv.y * gSpeed * dt;

      const allowDoor = inHouse || g.eaten;
      const gCrossed =
        (gv.x > 0 && g.x <= gxTile && ngX >= gxTile) ||
        (gv.x < 0 && g.x >= gxTile && ngX <= gxTile) ||
        (gv.y > 0 && g.y <= gyTile && ngY >= gyTile) ||
        (gv.y < 0 && g.y >= gyTile && ngY <= gyTile) ||
        isWallForGhost(gxTile + gv.x, gyTile + gv.y, allowDoor);

      if (gCrossed) {
        g.x = gxTile;
        g.y = gyTile;
        const cands = DIRS.filter((d) => {
          if (d === OPPOSITE[g.dir]) return false;
          const v = DIR_VEC[d];
          return !isWallForGhost(gxTile + v.x, gyTile + v.y, allowDoor);
        });
        const choices = cands.length > 0 ? cands : DIRS.filter((d) => !isWallForGhost(gxTile + DIR_VEC[d].x, gyTile + DIR_VEC[d].y, allowDoor));
        if (choices.length > 0) {
          const targetX = g.eaten ? g.homeX : inHouse ? 9 : playerX;
          const targetY = g.eaten ? g.homeY : inHouse ? 7 : playerY;
          let picked = choices[0]!;
          let bestMetric = g.frightenedSec > 0 && !g.eaten ? -Infinity : Infinity;
          for (const d of choices) {
            const v = DIR_VEC[d];
            const dist = Math.hypot(gxTile + v.x - targetX, gyTile + v.y - targetY);
            if (g.frightenedSec > 0 && !g.eaten) {
              if (dist > bestMetric) {
                bestMetric = dist;
                picked = d;
              }
            } else if (dist < bestMetric) {
              bestMetric = dist;
              picked = d;
            }
          }
          g.dir = picked;
        }
      } else {
        g.x = ngX;
        g.y = ngY;
      }

      if (g.x < -0.45) g.x += COLS;
      if (g.x >= COLS - 0.55) g.x -= COLS;

      // 接触判定
      if (!g.eaten && Math.hypot(g.x - playerX, g.y - playerY) < 0.65) {
        if (g.frightenedSec > 0) {
          g.eaten = true;
          g.frightenedSec = 0;
          ghostChain = Math.min(4, ghostChain + 1);
          const pts = 200 * 2 ** (ghostChain - 1);
          score += pts;
          floaters.push({ x: g.x, y: g.y, text: `+${pts}`, color: '#67E8F9', life: 0.95 });
        } else {
          // デモで捕まったら即座にスムーズリセット
          resetStage(false);
          return;
        }
      }
    }

    // フローティングテキスト更新
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i]!;
      f.y -= dt * 1.1;
      f.life -= dt;
      if (f.life <= 0) floaters.splice(i, 1);
    }
  };

  // エコ静止プレビューでも迷路内でキャラクターが生き生きと展開している状態まで初期送り
  for (let i = 0; i < 65; i++) {
    stepSim(1 / 24);
  }

  const draw = (dt: number) => {
    if (!ctx) return;
    stepSim(dt);

    // 1. 背景（実プレイ同一 #050C08）
    ctx.fillStyle = '#050C08';
    ctx.fillRect(0, 0, W, H);

    // 左側ステータスHUDエリア背景
    ctx.fillStyle = '#08150E';
    ctx.fillRect(0, 0, MAZE_OX - 8, H);
    ctx.strokeStyle = 'rgba(133, 200, 80, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(MAZE_OX - 8, 8);
    ctx.lineTo(MAZE_OX - 8, H - 8);
    ctx.stroke();

    // 2. 実プレイ準拠の 19×21 迷路描画
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const ch = grid[y]?.[x] ?? ' ';
        const px = MAZE_OX + x * TILE;
        const py = MAZE_OY + y * TILE;

        if (ch === '#') {
          ctx.fillStyle = '#0F2E1C';
          ctx.fillRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
          ctx.strokeStyle = '#85C850';
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 1, py + 1, TILE - 2, TILE - 2);
        } else if (ch === '-') {
          ctx.fillStyle = '#F472B6';
          ctx.fillRect(px + 1, py + TILE * 0.4, TILE - 2, 2.2);
        } else if (ch === '.') {
          ctx.fillStyle = '#ECFCCB';
          ctx.beginPath();
          ctx.arc(px + TILE * 0.5, py + TILE * 0.5, 1.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (ch === 'o') {
          const r = 3.1 + Math.sin(simTime * 7) * 0.7;
          ctx.fillStyle = '#FACC15';
          ctx.beginPath();
          ctx.arc(px + TILE * 0.5, py + TILE * 0.5, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 3. ボーナス黄金梨
    if (bonusPearActive) {
      const bx = MAZE_OX + (9 + 0.5) * TILE;
      const by = MAZE_OY + (11 + 0.5) * TILE;
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(bx, by + 0.5, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#22C55E';
      ctx.beginPath();
      ctx.ellipse(bx + 1, by - 4, 2.2, 1.1, -0.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. ナシパク本体（向き回転＋パクパク＋葉っぱ）
    const pcx = MAZE_OX + (playerX + 0.5) * TILE;
    const pcy = MAZE_OY + (playerY + 0.5) * TILE;
    let rot = 0;
    if (playerDir === 'left') rot = Math.PI;
    else if (playerDir === 'up') rot = -Math.PI * 0.5;
    else if (playerDir === 'down') rot = Math.PI * 0.5;

    const chomp = 0.1 + Math.abs(Math.sin(simTime * 15)) * 0.52;
    ctx.save();
    ctx.translate(pcx, pcy);
    ctx.save();
    ctx.rotate(rot);
    ctx.fillStyle = '#A3E635';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 5.1, chomp, Math.PI * 2 - chomp);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#22C55E';
    ctx.beginPath();
    ctx.ellipse(1, -5.4, 2.3, 1.2, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 5. 敵キャラ4体（通常／いじけ青・白点滅／目玉のみ帰還＋進行方向視線）
    for (const g of ghosts) {
      const ex = MAZE_OX + (g.x + 0.5) * TILE;
      const ey = MAZE_OY + (g.y + 0.5) * TILE;

      if (!g.eaten) {
        let col = g.color;
        if (g.frightenedSec > 0) {
          const blinking = g.frightenedSec < 1.8 && Math.floor(simTime * 8) % 2 === 0;
          col = blinking ? '#F8FAFC' : '#2563EB';
        }
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(ex, ey - 1, 4.7, Math.PI, 0);
        ctx.lineTo(ex + 4.7, ey + 4.4);
        ctx.lineTo(ex + 2.2, ey + 2.7);
        ctx.lineTo(ex, ey + 4.4);
        ctx.lineTo(ex - 2.2, ey + 2.7);
        ctx.lineTo(ex - 4.7, ey + 4.4);
        ctx.closePath();
        ctx.fill();
      }

      const look = DIR_VEC[g.dir];
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(ex - 1.7, ey - 1, 1.4, 0, Math.PI * 2);
      ctx.arc(ex + 1.7, ey - 1, 1.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.arc(ex - 1.7 + look.x * 0.6, ey - 1 + look.y * 0.6, 0.7, 0, Math.PI * 2);
      ctx.arc(ex + 1.7 + look.x * 0.6, ey - 1 + look.y * 0.6, 0.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. フローティングスコア
    for (const f of floaters) {
      ctx.fillStyle = f.color;
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(f.text, MAZE_OX + (f.x + 0.5) * TILE, MAZE_OY + (f.y + 0.5) * TILE);
    }

    // 7. 左サイド実プレイ準拠HUDパネル
    ctx.textAlign = 'left';
    ctx.fillStyle = '#C7F99B';
    ctx.font = 'bold 9px monospace';
    ctx.fillText(staticOnly ? 'ECO PREVIEW' : 'LIVE DEMO', 12, 20);

    // SCOREボックス
    ctx.fillStyle = '#0D2116';
    ctx.strokeStyle = 'rgba(133, 200, 80, 0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(10, 28, 138, 42, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#8EC29B';
    ctx.font = 'bold 8px monospace';
    ctx.fillText('SCORE', 18, 41);
    ctx.fillStyle = '#F4C95D';
    ctx.font = '900 16px monospace';
    ctx.fillText(`${score} pt`, 18, 61);

    // STAGE & 残ドット
    ctx.fillStyle = '#0D2116';
    ctx.beginPath();
    ctx.roundRect(10, 78, 138, 46, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#E8FFAE';
    ctx.font = 'bold 10px monospace';
    ctx.fillText(`STAGE ${stageNum}`, 18, 94);
    ctx.fillStyle = '#B9DEC2';
    ctx.font = 'bold 9px sans-serif';
    ctx.fillText(`残りドット: ${dotsRemaining}個`, 18, 112);

    // パワー状態または残機表示
    const maxFright = Math.max(...ghosts.map((g) => g.frightenedSec));
    ctx.fillStyle = maxFright > 0 ? '#172554' : '#0D2116';
    ctx.strokeStyle = maxFright > 0 ? '#60A5FA' : 'rgba(133, 200, 80, 0.45)';
    ctx.beginPath();
    ctx.roundRect(10, 132, 138, 36, 8);
    ctx.fill();
    ctx.stroke();
    if (maxFright > 0) {
      ctx.fillStyle = '#93C5FD';
      ctx.font = 'bold 9px sans-serif';
      ctx.fillText('⚡ パワー梨 発動中！', 18, 148);
      ctx.fillStyle = '#FDE047';
      ctx.font = 'bold 9px monospace';
      ctx.fillText(`残り ${maxFright.toFixed(1)}s`, 18, 161);
    } else {
      ctx.fillStyle = '#8EC29B';
      ctx.font = 'bold 8px sans-serif';
      ctx.fillText('LIVES', 18, 145);
      ctx.fillStyle = '#FB7185';
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText('♥ ♥ ♥', 18, 160);
    }

    // 4体のライバルミニ凡例
    ctx.fillStyle = '#8EC29B';
    ctx.font = 'bold 8px sans-serif';
    ctx.fillText('RIVALS (4体)', 12, 188);
    const legendCols = ['#FF4D5E', '#FF85C0', '#38BDF8', '#FB923C'];
    legendCols.forEach((col, i) => {
      const lx = 20 + i * 32;
      const ly = 204;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(lx, ly, 5.5, Math.PI, 0);
      ctx.lineTo(lx + 5.5, ly + 5);
      ctx.lineTo(lx - 5.5, ly + 5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(lx - 2, ly - 0.5, 1.5, 0, Math.PI * 2);
      ctx.arc(lx + 2, ly - 0.5, 1.5, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.fillStyle = '#6FA07D';
    ctx.font = 'bold 8px monospace';
    ctx.fillText('SCORE / TIME ATTACK', 12, 228);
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
