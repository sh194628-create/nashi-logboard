// src/features/arcade/games/nashipaku/NashipakuGame.ts
// オリジナル2Dドットイート・アクション『ナシパク』本体（Three.js 不使用・固定タイムステップ 1/120秒）
// ・4体の個性別AI敵キャラ（アカムシ:追跡 / マチブセ:先回り / キマグレ:挟撃巡回 / ミハリ:番人）
// ・先行入力バッファによる気持ちよい曲がり角吸い付き操作、PCキー＆スマホ（スワイプ＋仮想十字キー）完全対応
// ・2競技モード独立ランキング対応：『スコアアタック (nashipaku_score)』＆『タイムアタック (nashipaku_time)』
// ・Lv.1〜100 報酬のナシパクスキン＆迷路カラーテーマをリアルタイム描画

import { ApiError } from '../../../../api/edgeApi';
import {
  fetchArcadeDashboard,
  startArcadeSession,
  submitArcadeScore,
} from '../../../../api/portalArcadeApi';
import { ARCADE_CONFIG } from '../../../../config/arcadeConfig';
import { getCachedCosmetics, getRewardById } from '../../../../config/rewards';
import type { ArcadeSessionPayload, ArcadeSubmitResult } from '../../../../types/models';
import { clearChildren, el } from '../../../../utils/dom';
import { launchConfetti, showToast } from '../../../layout/ToastAndConfetti';
import { openLevelUpRewardsModal } from '../../../rewards/RewardsModal';
import type { ArcadeGameInstance, ArcadeGameMountContext } from '../../games';
import { NashipakuAudio } from './NashipakuAudio';
import { createPlayerWatchBroadcaster } from '../../../../api/arcadeSpectateApi';
import {
  notifyUnlockedAchievements,
  renderInlineUnlockedAchievements,
} from '../../ArcadeAchievementsModal';
import { createPlayerReactionBar } from '../../spectate/PlayerReactionBar';

type GameMode = 'score' | 'time';
type Dir = 'none' | 'left' | 'right' | 'up' | 'down';
type PlayState = 'ready' | 'playing' | 'paused' | 'stage_clear' | 'gameover';

interface Vec2 {
  x: number;
  y: number;
}

interface EnemyActor {
  id: 'akamushi' | 'machibuse' | 'kimagure' | 'mihari';
  name: string;
  color: string;
  x: number;
  y: number;
  dir: Dir;
  homeX: number;
  homeY: number;
  scatterX: number;
  scatterY: number;
  frightenedSec: number;
  eaten: boolean;
  releaseDelaySec: number;
}

interface FloatingScore {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

const COLS = 19;
const ROWS = 21;
const TILE = 24;
const CANVAS_W = COLS * TILE; // 456
const CANVAS_H = ROWS * TILE; // 504

const FIXED_DT = 1 / 120;
const MAX_FRAME_DT = 0.1;

// 記号: '#' 壁, '.' 梨の種ドット, 'o' 黄金のパワー梨, ' ' 通路, '-' 敵ハウス扉, 'H' ハウス内部, 'P' 開始地点
const MAZE_TEMPLATES: readonly string[][] = [
  // Map 1: クラシック梨農園
  [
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
  ],
  // Map 2: サイバー回廊
  [
    '###################',
    '#o...#.......#...o#',
    '#.##.#.#####.#.##.#',
    '#.#.............#.#',
    '#.#.###.###.###.#.#',
    '#.................#',
    '###.###.#.#.###.###',
    '  #.....#.#.....#  ',
    '###.## ##-## ##.###',
    '    .  #HHH#  .    ',
    '###.## ##### ##.###',
    '  #.............#  ',
    '###.###.###.###.###',
    '#...#....#....#...#',
    '#.##.###.#.###.##.#',
    '#o.......P.......o#',
    '#.##.#.#####.#.##.#',
    '#....#...#...#....#',
    '#.##.###.#.###.##.#',
    '#.................#',
    '###################',
  ],
  // Map 3: ロイヤル庭園
  [
    '###################',
    '#o...............o#',
    '#.###.#######.###.#',
    '#.#.............#.#',
    '#.#.##.#####.##.#.#',
    '#......#...#......#',
    '####.#.# # #.#.####',
    '   #.#       #.#   ',
    '####.# ##-## #.####',
    '    .  #HHH#  .    ',
    '####.# ##### #.####',
    '   #.#       #.#   ',
    '####.#.#####.#.####',
    '#....#...#...#....#',
    '#.##.###.#.###.##.#',
    '#o.#.....P.....#.o#',
    '#.#..###.#.###..#.#',
    '#.##.....#.....##.#',
    '#....#########....#',
    '#.................#',
    '###################',
  ],
];

const DIR_VEC: Record<Dir, Vec2> = {
  none: { x: 0, y: 0 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
};

const OPPOSITE_DIR: Record<Dir, Dir> = {
  none: 'none',
  left: 'right',
  right: 'left',
  up: 'down',
  down: 'up',
};

function formatTimeMs(ms: number): string {
  const sec = ms / 1000;
  return `${sec.toFixed(2)}秒`;
}

export function mountGame(ctx: ArcadeGameMountContext): ArcadeGameInstance {
  let destroyed = false;
  let mode: GameMode = 'score';
  let playState: PlayState = 'ready';
  let showDpad = true;

  let bestScoreAttack = ctx.allBests?.nashipaku_score?.best_score ?? ctx.initialBestScore ?? 0;
  let bestTimeAttack = ctx.allBests?.nashipaku_time?.best_score ?? 0;
  let arcadeLevel = ctx.initialArcadeLevel;
  let arcadeXp = ctx.initialArcadeXp;
  let dailyXpEarned = ctx.dailyXpEarned;
  const dailyXpLimit = ctx.dailyXpLimit;

  // ゲームIDごとの未消費セッションキャッシュ
  const cachedSessions = new Map<string, { sessionId: string; issuedAtMs: number }>();
  const sessionInFlight = new Map<string, Promise<ArcadeSessionPayload | null>>();
  let lastSubmitMs = 0;

  const audio = new NashipakuAudio();

  // DOM 構築（すべて el / textContent のみ）
  const stageEl = el('div', {
    className:
      'slope-stage flex flex-col items-center justify-between py-2 px-2 sm:px-4 select-none',
  });

  const primaryStatEl = el('span', {
    className: 'text-xl sm:text-2xl font-black text-[#E8FFAE] tabular-nums leading-none',
    text: '0 pt',
  });
  const subStatEl = el('span', {
    className: 'text-[11px] font-bold text-[#F4C95D] tabular-nums',
    text: 'STAGE 1 ｜ 残機 ♥♥♥',
  });

  const dpadToggleBtn = el('button', {
    className: 'arcade-nav-btn',
    text: '🎮 十字パッド: ON',
    attrs: { type: 'button' },
  });

  const muteBtn = el('button', {
    className: 'arcade-nav-btn',
    text: audio.isMuted() ? '🔇 消音' : '🔊 効果音',
    attrs: { type: 'button' },
  });
  muteBtn.addEventListener('click', () => {
    const m = audio.toggleMute();
    muteBtn.textContent = m ? '🔇 消音' : '🔊 効果音';
  });

  const pauseBtn = el('button', {
    className: 'arcade-nav-btn',
    text: '⏸ 一時停止',
    attrs: { type: 'button' },
  });

  const exitBtn = el('button', {
    className: 'arcade-nav-btn',
    text: '← ロビー',
    attrs: { type: 'button' },
  });
  exitBtn.addEventListener('click', () => ctx.onExitToLobby());

  const reactionBar = createPlayerReactionBar();
  let watchBroadcaster: { publishState: (...args: Parameters<ReturnType<typeof createPlayerWatchBroadcaster>['publishState']>) => void; stop: () => void } = {
    publishState: () => {},
    stop: () => {},
  };
  try {
    watchBroadcaster = createPlayerWatchBroadcaster({
      myUserId: ctx.myUserId ?? '',
      onReaction: (ev) => reactionBar.pushReaction(ev),
      onSpectatorCountChange: (cnt) => reactionBar.setSpectatorCount(cnt),
    });
  } catch {
    // 観戦配信未接続時でもゲーム本体を安全に起動
  }

  const topBar = el('div', {
    className: 'w-full max-w-2xl flex items-center justify-between gap-2 flex-wrap z-10 shrink-0',
    children: [
      el('div', {
        className: 'slope-pill flex flex-col gap-0.5',
        children: [primaryStatEl, subStatEl],
      }),
      el('div', {
        className: 'flex items-center gap-1.5 flex-wrap justify-end',
        attrs: { role: 'toolbar', 'aria-label': 'ナシパク操作コントロール' },
        children: [reactionBar.toggleBtnEl, dpadToggleBtn, muteBtn, pauseBtn, exitBtn],
      }),
    ],
  });

  const canvas = el('canvas', {
    className:
      'max-w-full max-h-[64dvh] sm:max-h-[76dvh] w-auto h-auto rounded-2xl border-2 border-[#3A7D4C] shadow-2xl touch-none',
    attrs: { width: String(CANVAS_W), height: String(CANVAS_H) },
  });
  const c2d = canvas.getContext('2d')!;

  // スマホ用 仮想十字パッド（ボタンタップ＆指を離さずスライド切替＆押しっぱなし追従に対応）
  const dpadBtns: Record<Exclude<Dir, 'none'>, HTMLButtonElement> = {} as Record<
    Exclude<Dir, 'none'>,
    HTMLButtonElement
  >;
  let heldPadDir: Dir = 'none';
  let activeDpadPointerId: number | null = null;

  const refreshDpadHighlight = () => {
    const activeDir = heldPadDir !== 'none' ? heldPadDir : queuedDir !== 'none' ? queuedDir : playerDir;
    (['up', 'down', 'left', 'right'] as Array<Exclude<Dir, 'none'>>).forEach((dirKey) => {
      const btn = dpadBtns[dirKey];
      if (!btn) return;
      const isLit = activeDir === dirKey;
      btn.style.backgroundColor = isLit ? '#2E723C' : '#13291C';
      btn.style.borderColor = isLit ? '#B8FF6B' : '#58A869';
    });
  };

  const DIR_ARIA: Record<Exclude<Dir, 'none'>, string> = {
    up: '上へ移動',
    down: '下へ移動',
    left: '左へ移動',
    right: '右へ移動',
  };
  const makeDirPadBtn = (label: string, d: Exclude<Dir, 'none'>, gridPos: string) => {
    const b = el('button', {
      className: `${gridPos} w-16 h-14 rounded-xl bg-[#13291C] border-2 border-[#58A869] text-lg font-black text-[#E8FFAE] flex items-center justify-center shadow-md touch-none select-none transition-colors`,
      text: label,
      attrs: { type: 'button', 'data-dir': d, 'aria-label': DIR_ARIA[d] },
    });
    dpadBtns[d] = b;
    return b;
  };

  const dpadWrap = el('div', {
    className: 'sm:hidden grid grid-cols-3 gap-1.5 pb-1 shrink-0 z-10 touch-none select-none',
    children: [
      makeDirPadBtn('▲', 'up', 'col-start-2 row-start-1'),
      makeDirPadBtn('◀', 'left', 'col-start-1 row-start-2'),
      makeDirPadBtn('▼', 'down', 'col-start-2 row-start-2'),
      makeDirPadBtn('▶', 'right', 'col-start-3 row-start-2'),
    ],
  });

  const resolveDpadDirAtPoint = (clientX: number, clientY: number): Dir => {
    const hit = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
    const dirAttr = hit?.closest('[data-dir]')?.getAttribute('data-dir');
    if (dirAttr === 'up' || dirAttr === 'down' || dirAttr === 'left' || dirAttr === 'right') {
      return dirAttr;
    }
    const rect = dpadWrap.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height * 0.56;
    const dx = clientX - cx;
    const dy = clientY - cy;
    if (Math.hypot(dx, dy) < 10) return 'none';
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
    return dy > 0 ? 'down' : 'up';
  };

  dpadWrap.addEventListener(
    'pointerdown',
    (ev: PointerEvent) => {
      ev.preventDefault();
      audio.unlock();
      activeDpadPointerId = ev.pointerId;
      dpadWrap.setPointerCapture?.(ev.pointerId);
      const d = resolveDpadDirAtPoint(ev.clientX, ev.clientY);
      if (d !== 'none') {
        heldPadDir = d;
        queueDirection(d);
        refreshDpadHighlight();
      }
    },
    { passive: false },
  );

  dpadWrap.addEventListener(
    'pointermove',
    (ev: PointerEvent) => {
      if (activeDpadPointerId !== ev.pointerId) return;
      ev.preventDefault();
      const d = resolveDpadDirAtPoint(ev.clientX, ev.clientY);
      if (d !== 'none') {
        heldPadDir = d;
        queueDirection(d);
        refreshDpadHighlight();
      }
    },
    { passive: false },
  );

  const releaseDpad = (ev: PointerEvent) => {
    if (activeDpadPointerId !== ev.pointerId) return;
    activeDpadPointerId = null;
    heldPadDir = 'none';
    refreshDpadHighlight();
  };
  dpadWrap.addEventListener('pointerup', releaseDpad);
  dpadWrap.addEventListener('pointercancel', releaseDpad);

  dpadToggleBtn.addEventListener('click', () => {
    showDpad = !showDpad;
    dpadToggleBtn.textContent = showDpad ? '🎮 十字パッド: ON' : '🎮 十字パッド: OFF';
    dpadWrap.style.display = showDpad ? '' : 'none';
  });

  const overlayHost = el('div');

  stageEl.appendChild(topBar);
  stageEl.appendChild(reactionBar.outerBarEl);
  stageEl.appendChild(
    el('div', {
      className: 'flex-1 min-h-0 w-full flex items-center justify-center py-1',
      children: [canvas],
    }),
  );
  stageEl.appendChild(dpadWrap);
  stageEl.appendChild(overlayHost);

  clearChildren(ctx.container);
  ctx.container.appendChild(stageEl);

  // タイムアタック側のベストが未取得ならバックグラウンドで1回取得
  if (bestTimeAttack === 0) {
    void fetchArcadeDashboard('nashipaku_time')
      .then((d) => {
        if (destroyed) return;
        bestTimeAttack = d.my_bests?.nashipaku_time?.best_score ?? 0;
        if (playState === 'ready') renderReadyOverlay();
      })
      .catch(() => {});
  }

  // ゲーム内部ステート
  let grid: string[][] = [];
  let stageNum = 1;
  let score = 0;
  let lives = 3;
  let extraLifeAwarded = false;
  let dotsRemaining = 0;
  let initialStageDots = 0;
  let totalDotsEatenRun = 0;
  let stagesClearedRun = 0;
  let ghostsEatenRun = 0;
  let quadChainsRun = 0;
  let caughtCountRun = 0;
  let ghostChain = 0;
  let activePlaySec = 0;
  let simSec = 0;
  let stunFreezeSec = 0;

  let playerX = 9;
  let playerY = 15;
  let playerDir: Dir = 'none';
  let lastFacingDir: Exclude<Dir, 'none'> = 'right';
  let queuedDir: Dir = 'none';
  let queuedExpireSec = 0;
  const heldKeyStack: Array<Exclude<Dir, 'none'>> = [];

  let bonusPear: { active: boolean; x: number; y: number; timerSec: number; points: number } = {
    active: false,
    x: 9,
    y: 11,
    timerSec: 0,
    points: 500,
  };

  let enemies: EnemyActor[] = [];
  const floaters: FloatingScore[] = [];
  let waitingFirstInput = false;

  function queueDirection(d: Dir): void {
    if (d === 'none') return;
    if (waitingFirstInput && playState === 'playing') {
      const v = DIR_VEC[d];
      if (!isWalkableForPlayer(Math.round(playerX) + v.x, Math.round(playerY) + v.y)) {
        return;
      }
      waitingFirstInput = false;
      playerDir = d;
      lastFacingDir = d;
      lastRafMs = performance.now();
      accumulator = 0;
      syncHudText();
    }
    queuedDir = d;
    // 先行入力バッファを0.65秒保持して角の手前からでもストレスなく曲がれるようにする
    queuedExpireSec = 0.65;
    refreshDpadHighlight();
  }

  function currentGameId(): string {
    return mode === 'score' ? 'nashipaku_score' : 'nashipaku_time';
  }

  function ensureSession(gid: string, forSubmit = false): Promise<ArcadeSessionPayload | null> {
    const reuseMs = forSubmit
      ? Math.max(1, ARCADE_CONFIG.sessionTtlMinutes - 1) * 60_000
      : ARCADE_CONFIG.clientSessionReuseMinutes * 60_000;
    const cached = cachedSessions.get(gid);
    if (cached && Date.now() - cached.issuedAtMs < reuseMs) {
      return Promise.resolve({
        session_id: cached.sessionId,
        game_id: gid,
        issued_at: new Date(cached.issuedAtMs).toISOString(),
      });
    }
    const existing = sessionInFlight.get(gid);
    if (existing) return existing;

    const p = startArcadeSession(gid)
      .then((res) => {
        cachedSessions.set(gid, { sessionId: res.session_id, issuedAtMs: Date.now() });
        return res;
      })
      .catch((err) => {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          ctx.onAuthError(err);
        }
        return null;
      })
      .finally(() => {
        sessionInFlight.delete(gid);
      });
    sessionInFlight.set(gid, p);
    return p;
  }

  function loadMazeForStage(stNum: number): void {
    const tpl = MAZE_TEMPLATES[(stNum - 1) % MAZE_TEMPLATES.length];
    grid = tpl.map((row) => row.split(''));
    dotsRemaining = 0;
    let startX = 9;
    let startY = 15;

    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const ch = grid[y][x];
        if (ch === '.' || ch === 'o') {
          dotsRemaining++;
        } else if (ch === 'P') {
          startX = x;
          startY = y;
          grid[y][x] = ' ';
        }
      }
    }
    initialStageDots = dotsRemaining;
    bonusPear = { active: false, x: 9, y: 11, timerSec: 0, points: 400 + stNum * 200 };
    resetActorsPositions(startX, startY);
  }

  function resetActorsPositions(px = 9, py = 15): void {
    playerX = px;
    playerY = py;
    playerDir = 'none';
    lastFacingDir = 'right';
    queuedDir = 'none';
    queuedExpireSec = 0;
    heldKeyStack.length = 0;
    heldPadDir = 'none';
    refreshDpadHighlight();

    enemies = [
      {
        id: 'akamushi',
        name: 'アカムシ',
        color: '#FF4D5E',
        x: 9,
        y: 7,
        dir: 'left',
        homeX: 9,
        homeY: 9,
        scatterX: COLS - 2,
        scatterY: 1,
        frightenedSec: 0,
        eaten: false,
        releaseDelaySec: 0,
      },
      {
        id: 'machibuse',
        name: 'マチブセ',
        color: '#FF85C0',
        x: 9,
        y: 9,
        dir: 'up',
        homeX: 9,
        homeY: 9,
        scatterX: 1,
        scatterY: 1,
        frightenedSec: 0,
        eaten: false,
        releaseDelaySec: 1.5,
      },
      {
        id: 'kimagure',
        name: 'キマグレ',
        color: '#38BDF8',
        x: 8,
        y: 9,
        dir: 'up',
        homeX: 8,
        homeY: 9,
        scatterX: COLS - 2,
        scatterY: ROWS - 2,
        frightenedSec: 0,
        eaten: false,
        releaseDelaySec: 3.5,
      },
      {
        id: 'mihari',
        name: 'ミハリ',
        color: '#FBBF24',
        x: 10,
        y: 9,
        dir: 'up',
        homeX: 10,
        homeY: 9,
        scatterX: 1,
        scatterY: ROWS - 2,
        frightenedSec: 0,
        eaten: false,
        releaseDelaySec: 5.5,
      },
    ];
  }

  function isWalkableForPlayer(tx: number, ty: number): boolean {
    if (ty < 0 || ty >= ROWS) return false;
    const wrappedX = ((tx % COLS) + COLS) % COLS;
    const ch = grid[ty][wrappedX];
    return ch !== '#' && ch !== '-' && ch !== 'H';
  }

  function isWalkableForEnemy(tx: number, ty: number, allowDoor: boolean): boolean {
    if (ty < 0 || ty >= ROWS) return false;
    const wrappedX = ((tx % COLS) + COLS) % COLS;
    const ch = grid[ty][wrappedX];
    if (ch === '#') return false;
    if (ch === '-' && !allowDoor) return false;
    return true;
  }

  function startNewRun(): void {
    audio.unlock();
    stageNum = 1;
    score = 0;
    lives = 3;
    extraLifeAwarded = false;
    totalDotsEatenRun = 0;
    stagesClearedRun = 0;
    ghostsEatenRun = 0;
    quadChainsRun = 0;
    caughtCountRun = 0;
    ghostChain = 0;
    activePlaySec = 0;
    simSec = 0;
    stunFreezeSec = 0;
    floaters.length = 0;

    loadMazeForStage(1);
    waitingFirstInput = mode === 'time';
    playState = 'playing';
    pauseBtn.textContent = '⏸ 一時停止';
    clearChildren(overlayHost);
    void ensureSession(currentGameId());
    syncHudText();
  }

  function pauseGame(): void {
    if (playState !== 'playing') return;
    playState = 'paused';
    pauseBtn.textContent = '▶ 再開';
    renderPauseOverlay();
  }

  function resumeGame(): void {
    if (playState !== 'paused') return;
    lastRafMs = performance.now();
    playState = 'playing';
    pauseBtn.textContent = '⏸ 一時停止';
    clearChildren(overlayHost);
  }

  pauseBtn.addEventListener('click', () => {
    if (playState === 'playing') pauseGame();
    else if (playState === 'paused') resumeGame();
  });

  function syncHudText(): void {
    if (mode === 'score') {
      primaryStatEl.textContent = `${score} pt`;
      const hearts = '♥'.repeat(Math.max(0, lives));
      subStatEl.textContent = `STAGE ${stageNum} ｜ 残機 ${hearts || '0'} ｜ BEST ${bestScoreAttack}pt`;
    } else {
      const curMs = Math.round(activePlaySec * 1000);
      primaryStatEl.textContent = formatTimeMs(curMs);
      const bestStr = bestTimeAttack > 0 ? formatTimeMs(bestTimeAttack) : '未記録';
      subStatEl.textContent = waitingFirstInput
        ? `⏳ 移動入力待ち ｜ 残りドット ${dotsRemaining}個 ｜ BEST ${bestStr}`
        : `残りドット ${dotsRemaining}個 ｜ BEST ${bestStr}`;
    }
  }

  function addScore(pts: number, fxX?: number, fxY?: number, color = '#FEF08A'): void {
    score += pts;
    if (mode === 'score' && !extraLifeAwarded && score >= 10000) {
      extraLifeAwarded = true;
      lives++;
      audio.playLevelUp();
      floaters.push({ x: playerX, y: playerY - 0.5, text: '1UP!', color: '#4ADE80', life: 1.2 });
    }
    if (fxX !== undefined && fxY !== undefined) {
      floaters.push({ x: fxX, y: fxY, text: `+${pts}`, color, life: 0.9 });
    }
  }

  function chooseEnemyTarget(e: EnemyActor): Vec2 {
    if (e.eaten) {
      return { x: 9, y: 9 };
    }
    // 周期的な巡回（Scatter）と追跡（Chase）の切り替え
    const cycle = simSec % 24;
    const isScatter = cycle < 5.0;
    if (isScatter) {
      return { x: e.scatterX, y: e.scatterY };
    }

    const px = Math.round(playerX);
    const py = Math.round(playerY);
    const pv = DIR_VEC[playerDir];

    switch (e.id) {
      case 'akamushi':
        return { x: px, y: py };
      case 'machibuse':
        return { x: px + pv.x * 4, y: py + pv.y * 4 };
      case 'kimagure': {
        const aka = enemies[0];
        const aheadX = px + pv.x * 2;
        const aheadY = py + pv.y * 2;
        return {
          x: aheadX + (aheadX - Math.round(aka.x)),
          y: aheadY + (aheadY - Math.round(aka.y)),
        };
      }
      case 'mihari': {
        const dist = Math.hypot(e.x - px, e.y - py);
        if (dotsRemaining < initialStageDots * 0.35 || dist > 6.5) {
          return { x: px, y: py };
        }
        return { x: e.scatterX, y: e.scatterY };
      }
    }
  }

  function stepPhysics(dt: number): void {
    if (waitingFirstInput) {
      return;
    }
    simSec += dt;

    for (let i = floaters.length - 1; i >= 0; i--) {
      floaters[i].life -= dt;
      floaters[i].y -= dt * 0.8;
      if (floaters[i].life <= 0) floaters.splice(i, 1);
    }

    if (stunFreezeSec > 0) {
      stunFreezeSec = Math.max(0, stunFreezeSec - dt);
      activePlaySec += dt;
      return;
    }

    activePlaySec += dt;

    // 1. プレイヤー移動＆アーケード級コーナーアシスト（押しっぱなし追従＋中心通過時スムーズ折り返し）
    const activeHeldDir: Dir =
      heldPadDir !== 'none'
        ? heldPadDir
        : heldKeyStack.length > 0
          ? heldKeyStack[heldKeyStack.length - 1]
          : 'none';
    if (activeHeldDir !== 'none') {
      queuedDir = activeHeldDir;
      queuedExpireSec = 0.65;
    } else if (queuedDir !== 'none') {
      queuedExpireSec -= dt;
      if (queuedExpireSec <= 0) {
        queuedDir = 'none';
      }
    }

    const playerSpeed = Math.min(8.4, 6.5 + (stageNum - 1) * 0.22);
    let remainingDist = playerSpeed * dt;

    const nearTileX = Math.round(playerX);
    const nearTileY = Math.round(playerY);
    const distToCenter = Math.hypot(playerX - nearTileX, playerY - nearTileY);

    const tryApplyQueuedTurn = (snapLimit: number): boolean => {
      if (queuedDir === 'none' || queuedDir === playerDir) return false;
      const qv = DIR_VEC[queuedDir];
      // 反対方向（180度反転）はどの位置からでも即座に反転
      if (playerDir !== 'none' && queuedDir === OPPOSITE_DIR[playerDir]) {
        playerDir = queuedDir;
        lastFacingDir = queuedDir;
        if (activeHeldDir === 'none') queuedDir = 'none';
        refreshDpadHighlight();
        return true;
      }
      const cx = Math.round(playerX);
      const cy = Math.round(playerY);
      const dist = Math.hypot(playerX - cx, playerY - cy);
      if (dist <= snapLimit && isWalkableForPlayer(cx + qv.x, cy + qv.y)) {
        // 曲がり角へスナップしつつ、余剰進行分を滑らかに新方向へ引き継ぐ
        playerX = cx;
        playerY = cy;
        playerDir = queuedDir;
        lastFacingDir = queuedDir;
        if (activeHeldDir === 'none') queuedDir = 'none';
        refreshDpadHighlight();
        return true;
      }
      return false;
    };

    // 停止中または角付近での即時ターン（許容幅0.46で引っかかりを大幅軽減）
    tryApplyQueuedTurn(playerDir === 'none' ? 0.52 : 0.46);

    if (playerDir !== 'none') {
      const dv = DIR_VEC[playerDir];
      const curTileX = Math.round(playerX);
      const curTileY = Math.round(playerY);

      // 移動中にタイル中心をまたぐ瞬間に先行予約方向へ曲がれる場合は、中心で綺麗に折り返して余剰距離を新方向へ流し込む
      if (queuedDir !== 'none' && queuedDir !== playerDir && queuedDir !== OPPOSITE_DIR[playerDir]) {
        const qv = DIR_VEC[queuedDir];
        const nextCenterX = dv.x > 0 ? Math.ceil(playerX) : dv.x < 0 ? Math.floor(playerX) : curTileX;
        const nextCenterY = dv.y > 0 ? Math.ceil(playerY) : dv.y < 0 ? Math.floor(playerY) : curTileY;
        const distToNextCenter =
          dv.x !== 0 ? Math.abs(nextCenterX - playerX) : Math.abs(nextCenterY - playerY);

        if (
          distToNextCenter <= remainingDist + 0.08 &&
          isWalkableForPlayer(nextCenterX + qv.x, nextCenterY + qv.y)
        ) {
          playerX = nextCenterX;
          playerY = nextCenterY;
          remainingDist = Math.max(0, remainingDist - distToNextCenter);
          playerDir = queuedDir;
          lastFacingDir = queuedDir;
          if (activeHeldDir === 'none') queuedDir = 'none';
          refreshDpadHighlight();
        }
      }

      const activeDv = DIR_VEC[playerDir];
      let nextX = playerX + activeDv.x * remainingDist;
      let nextY = playerY + activeDv.y * remainingDist;

      // 横ワープトンネル
      if (nextX < -0.45) nextX += COLS;
      if (nextX >= COLS - 0.55) nextX -= COLS;

      const checkTileX = Math.round(playerX);
      const checkTileY = Math.round(playerY);
      const aheadX = activeDv.x !== 0 ? checkTileX + activeDv.x : checkTileX;
      const aheadY = activeDv.y !== 0 ? checkTileY + activeDv.y : checkTileY;

      if (!isWalkableForPlayer(aheadX, aheadY)) {
        // 壁の手前で中心にピタッと止める
        if (activeDv.x > 0 && nextX > checkTileX) nextX = checkTileX;
        if (activeDv.x < 0 && nextX < checkTileX) nextX = checkTileX;
        if (activeDv.y > 0 && nextY > checkTileY) nextY = checkTileY;
        if (activeDv.y < 0 && nextY < checkTileY) nextY = checkTileY;
      }

      // 通路中央への自動センタリングを強めて角での引っかかりを防止
      if (activeDv.x !== 0) nextY += (Math.round(playerY) - nextY) * Math.min(1, dt * 26);
      if (activeDv.y !== 0) nextX += (Math.round(playerX) - nextX) * Math.min(1, dt * 26);

      playerX = nextX;
      playerY = nextY;

      // 壁に突き当たって止まった瞬間にもう一度ターン予約を即評価
      if (distToCenter <= 0.46) {
        tryApplyQueuedTurn(0.46);
      }
    }

    // 2. ドット＆黄金パワー梨＆ボーナス梨の取得判定
    const gx = ((Math.round(playerX) % COLS) + COLS) % COLS;
    const gy = Math.max(0, Math.min(ROWS - 1, Math.round(playerY)));
    const tileCh = grid[gy][gx];

    if (tileCh === '.' || tileCh === 'o') {
      grid[gy][gx] = ' ';
      dotsRemaining--;
      totalDotsEatenRun++;

      if (tileCh === '.') {
        addScore(10);
        audio.playChomp();
      } else {
        addScore(50, gx, gy, '#FACC15');
        audio.playPowerPear();
        ghostChain = 0;
        const frightDur = Math.max(2.8, 7.5 - (stageNum - 1) * 0.65);
        for (const en of enemies) {
          if (!en.eaten) {
            en.frightenedSec = frightDur;
            en.dir = OPPOSITE_DIR[en.dir] !== 'none' ? OPPOSITE_DIR[en.dir] : en.dir;
          }
        }
      }

      // 残り55%または25%で中央にボーナス梨出現
      const eatenRatio = 1 - dotsRemaining / Math.max(1, initialStageDots);
      if (
        !bonusPear.active &&
        (Math.abs(eatenRatio - 0.5) < 0.012 || Math.abs(eatenRatio - 0.8) < 0.012)
      ) {
        bonusPear = {
          active: true,
          x: 9,
          y: 11,
          timerSec: 9.0,
          points: 500 + (stageNum - 1) * 250,
        };
      }

      // ステージクリア判定
      if (dotsRemaining <= 0) {
        handleStageCleared();
        return;
      }
    }

    if (bonusPear.active) {
      bonusPear.timerSec -= dt;
      if (bonusPear.timerSec <= 0) {
        bonusPear.active = false;
      } else if (Math.hypot(playerX - bonusPear.x, playerY - bonusPear.y) < 0.7) {
        bonusPear.active = false;
        audio.playBonusPear();
        addScore(bonusPear.points, bonusPear.x, bonusPear.y, '#86EFAC');
      }
    }

    // 3. 敵キャラ4体のAI移動＆衝突判定
    for (const en of enemies) {
      if (en.releaseDelaySec > 0) {
        en.releaseDelaySec = Math.max(0, en.releaseDelaySec - dt);
        continue;
      }
      if (en.frightenedSec > 0) {
        en.frightenedSec = Math.max(0, en.frightenedSec - dt);
      }

      const inHouse = grid[Math.round(en.y)]?.[Math.round(en.x)] === 'H';
      if (en.eaten && Math.hypot(en.x - 9, en.y - 9) < 0.35) {
        en.eaten = false;
        en.frightenedSec = 0;
        en.dir = 'up';
      }

      const baseEnemySpd = Math.min(7.9, 5.4 + (stageNum - 1) * 0.26);
      const spd = en.eaten
        ? 11.5
        : en.frightenedSec > 0
          ? baseEnemySpd * 0.58
          : baseEnemySpd;

      const prevTileX = Math.round(en.x);
      const prevTileY = Math.round(en.y);
      const centerDist = Math.hypot(en.x - prevTileX, en.y - prevTileY);

      if (centerDist < spd * dt * 1.15) {
        const allowDoor = inHouse || en.eaten || (prevTileX === 9 && prevTileY === 8);
        const candidates = (['up', 'left', 'down', 'right'] as Dir[]).filter((cand) => {
          if (cand === OPPOSITE_DIR[en.dir] && !inHouse) return false;
          const cv = DIR_VEC[cand];
          return isWalkableForEnemy(prevTileX + cv.x, prevTileY + cv.y, allowDoor);
        });

        if (candidates.length === 0) {
          const rev = OPPOSITE_DIR[en.dir];
          if (rev !== 'none') candidates.push(rev);
        }

        if (candidates.length > 0) {
          let chosen = candidates[0];
          if (inHouse && !en.eaten) {
            // ハウスからは上へ脱出
            const targetExit = { x: 9, y: 7 };
            chosen = candidates.reduce((best, c) => {
              const bv = DIR_VEC[best];
              const cv = DIR_VEC[c];
              const db = Math.hypot(prevTileX + bv.x - targetExit.x, prevTileY + bv.y - targetExit.y);
              const dc = Math.hypot(prevTileX + cv.x - targetExit.x, prevTileY + cv.y - targetExit.y);
              return dc < db ? c : best;
            });
          } else if (en.frightenedSec > 0 && !en.eaten) {
            chosen = candidates[Math.floor(Math.random() * candidates.length)];
          } else {
            const target = chooseEnemyTarget(en);
            chosen = candidates.reduce((best, c) => {
              const bv = DIR_VEC[best];
              const cv = DIR_VEC[c];
              const db = Math.hypot(prevTileX + bv.x - target.x, prevTileY + bv.y - target.y);
              const dc = Math.hypot(prevTileX + cv.x - target.x, prevTileY + cv.y - target.y);
              return dc < db ? c : best;
            });
          }

          if (chosen !== en.dir) {
            en.x = prevTileX;
            en.y = prevTileY;
            en.dir = chosen;
          }
        }
      }

      const ev = DIR_VEC[en.dir];
      en.x += ev.x * spd * dt;
      en.y += ev.y * spd * dt;
      if (en.x < -0.45) en.x += COLS;
      if (en.x >= COLS - 0.55) en.x -= COLS;

      // 衝突判定
      const hitDist = Math.hypot(en.x - playerX, en.y - playerY);
      if (hitDist < 0.66 && !en.eaten) {
        if (en.frightenedSec > 0) {
          en.eaten = true;
          en.frightenedSec = 0;
          ghostsEatenRun++;
          ghostChain = Math.min(4, ghostChain + 1);
          if (ghostChain === 4) {
            quadChainsRun++;
          }
          const pts = 200 * 2 ** (ghostChain - 1);
          audio.playEatEnemy();
          addScore(pts, en.x, en.y, '#67E8F9');
        } else {
          handlePlayerCaught();
          return;
        }
      }
    }
  }

  function handleStageCleared(): void {
    stagesClearedRun++;
    audio.playStageClear();

    if (mode === 'time') {
      // 1ステージタイムアタック完走！
      playState = 'gameover';
      const clearTimeMs = Math.max(12000, Math.round(activePlaySec * 1000));
      renderResultOverlay({ isTimeClear: true, finalValue: clearTimeMs });
      return;
    }

    // スコアアタックは次のステージへ進行
    addScore(1000, 9, 9, '#4ADE80');
    stageNum++;
    playState = 'stage_clear';
    window.setTimeout(() => {
      if (destroyed || playState !== 'stage_clear') return;
      loadMazeForStage(stageNum);
      lastRafMs = performance.now();
      playState = 'playing';
      syncHudText();
    }, 1100);
  }

  function handlePlayerCaught(): void {
    audio.playMiss();
    caughtCountRun++;
    if (mode === 'time') {
      // タイムアタックはスタート地点へ戻して1.4秒スタンペナルティ（完走自体は続けられる親切設計）
      resetActorsPositions(9, 15);
      stunFreezeSec = 1.4;
      floaters.push({ x: 9, y: 14, text: 'TIME LOSS!', color: '#FB7185', life: 1.2 });
      return;
    }

    lives--;
    syncHudText();
    if (lives <= 0) {
      playState = 'gameover';
      renderResultOverlay({ isTimeClear: false, finalValue: score });
      return;
    }

    resetActorsPositions(9, 15);
    stunFreezeSec = 1.1;
  }

  // 2D Canvas 描画（Lv.1〜100 スキン＆迷路カラーテーマ対応）
  function drawScene(): void {
    const equipped = ctx.equippedCosmetics ?? getCachedCosmetics();
    const skin = getRewardById(equipped.nashipakuSkinId);
    const mazeTheme = getRewardById(equipped.nashipakuMazeId);

    const bgCol = mazeTheme?.bgColor || '#050C08';
    const wallFill = mazeTheme?.wallFill || '#0F2E1C';
    const wallStroke = mazeTheme?.wallStroke || '#85C850';
    const dotCol = mazeTheme?.dotColor || '#ECFCCB';
    const powerCol = mazeTheme?.powerColor || '#FACC15';

    c2d.fillStyle = bgCol;
    c2d.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // 1. 迷路タイル＆ドット描画
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const ch = grid[y]?.[x] ?? ' ';
        const px = x * TILE;
        const py = y * TILE;

        if (ch === '#') {
          c2d.fillStyle = wallFill;
          c2d.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
          c2d.strokeStyle = wallStroke;
          c2d.lineWidth = 1.6;
          c2d.strokeRect(px + 2, py + 2, TILE - 4, TILE - 4);
        } else if (ch === '-') {
          c2d.fillStyle = '#F472B6';
          c2d.fillRect(px + 2, py + TILE * 0.42, TILE - 4, 4);
        } else if (ch === '.') {
          c2d.fillStyle = dotCol;
          c2d.beginPath();
          c2d.arc(px + TILE / 2, py + TILE / 2, 3.0, 0, Math.PI * 2);
          c2d.fill();
        } else if (ch === 'o') {
          const r = 6.2 + Math.sin(simSec * 7) * 1.4;
          c2d.fillStyle = powerCol;
          c2d.beginPath();
          c2d.arc(px + TILE / 2, py + TILE / 2, r, 0, Math.PI * 2);
          c2d.fill();
        }
      }
    }

    // 2. ボーナス梨アイテム
    if (bonusPear.active) {
      const bx = (bonusPear.x + 0.5) * TILE;
      const by = (bonusPear.y + 0.5) * TILE;
      c2d.fillStyle = '#FACC15';
      c2d.beginPath();
      c2d.arc(bx, by + 1, 8.5, 0, Math.PI * 2);
      c2d.fill();
      c2d.fillStyle = '#22C55E';
      c2d.beginPath();
      c2d.ellipse(bx + 2, by - 8, 4, 2, -0.3, 0, Math.PI * 2);
      c2d.fill();
    }

    // 3. ナシパク（プレイヤー）描画＋報酬アクセサリー反映
    const pcx = (playerX + 0.5) * TILE;
    const pcy = (playerY + 0.5) * TILE;
    const bodyColor = skin?.bodyColor || '#A3E635';
    const accessory = skin?.accessory || 'leaf';

    let rot = 0;
    if (playerDir === 'left') rot = Math.PI;
    else if (playerDir === 'up') rot = -Math.PI / 2;
    else if (playerDir === 'down') rot = Math.PI / 2;

    const chomp =
      playerDir === 'none' ? 0.18 : 0.08 + Math.abs(Math.sin(simSec * 15)) * 0.55;

    c2d.save();
    c2d.translate(pcx, pcy);

    if (stunFreezeSec > 0 && Math.floor(simSec * 16) % 2 === 0) {
      c2d.globalAlpha = 0.45;
    }

    c2d.save();
    c2d.rotate(rot);
    c2d.fillStyle = bodyColor;
    c2d.beginPath();
    c2d.moveTo(0, 0);
    c2d.arc(0, 0, 10.5, chomp, Math.PI * 2 - chomp);
    c2d.closePath();
    c2d.fill();
    c2d.restore();

    // アクセサリー描画（回転させず頭上に可愛く固定）
    if (accessory === 'crown' || accessory === 'rainbow_crown') {
      c2d.fillStyle =
        accessory === 'rainbow_crown'
          ? `hsl(${(simSec * 160) % 360}, 90%, 62%)`
          : '#FACC15';
      c2d.beginPath();
      c2d.moveTo(-6, -10);
      c2d.lineTo(-4, -16);
      c2d.lineTo(0, -12);
      c2d.lineTo(4, -16);
      c2d.lineTo(6, -10);
      c2d.closePath();
      c2d.fill();
    } else if (accessory === 'sunglasses') {
      c2d.fillStyle = '#111827';
      c2d.fillRect(-7, -4, 6, 4);
      c2d.fillRect(1, -4, 6, 4);
      c2d.fillRect(-1, -3, 2, 1.5);
    } else if (accessory === 'visor') {
      c2d.fillStyle = '#38BDF8';
      c2d.fillRect(-7, -4, 14, 3.5);
    } else if (accessory === 'ribbon') {
      c2d.fillStyle = '#F43F5E';
      c2d.beginPath();
      c2d.arc(-3, -11, 3, 0, Math.PI * 2);
      c2d.arc(3, -11, 3, 0, Math.PI * 2);
      c2d.fill();
    } else if (accessory === 'halo') {
      c2d.strokeStyle = '#FEF08A';
      c2d.lineWidth = 2;
      c2d.beginPath();
      c2d.ellipse(0, -13, 6.5, 2.2, 0, 0, Math.PI * 2);
      c2d.stroke();
    } else if (accessory === 'headband') {
      c2d.fillStyle = '#EF4444';
      c2d.fillRect(-9, -7, 18, 3);
    } else {
      c2d.fillStyle = '#22C55E';
      c2d.beginPath();
      c2d.ellipse(2, -11, 4.2, 2.2, -0.35, 0, Math.PI * 2);
      c2d.fill();
    }
    c2d.restore();

    // 4. 敵キャラ4体描画
    for (const en of enemies) {
      const ex = (en.x + 0.5) * TILE;
      const ey = (en.y + 0.5) * TILE;

      if (!en.eaten) {
        let col = en.color;
        if (en.frightenedSec > 0) {
          const blinking = en.frightenedSec < 1.8 && Math.floor(simSec * 8) % 2 === 0;
          col = blinking ? '#F8FAFC' : '#2563EB';
        }
        c2d.fillStyle = col;
        c2d.beginPath();
        c2d.arc(ex, ey - 2, 9.8, Math.PI, 0);
        c2d.lineTo(ex + 9.8, ey + 9);
        c2d.lineTo(ex + 4.5, ey + 5.5);
        c2d.lineTo(ex, ey + 9);
        c2d.lineTo(ex - 4.5, ey + 5.5);
        c2d.lineTo(ex - 9.8, ey + 9);
        c2d.closePath();
        c2d.fill();
      }

      // 目玉
      const look = DIR_VEC[en.dir];
      c2d.fillStyle = '#FFFFFF';
      c2d.beginPath();
      c2d.arc(ex - 3.5, ey - 2, 2.8, 0, Math.PI * 2);
      c2d.arc(ex + 3.5, ey - 2, 2.8, 0, Math.PI * 2);
      c2d.fill();
      c2d.fillStyle = '#0F172A';
      c2d.beginPath();
      c2d.arc(ex - 3.5 + look.x * 1.2, ey - 2 + look.y * 1.2, 1.4, 0, Math.PI * 2);
      c2d.arc(ex + 3.5 + look.x * 1.2, ey - 2 + look.y * 1.2, 1.4, 0, Math.PI * 2);
      c2d.fill();
    }

    // 5. スコアポップアップ描画
    for (const f of floaters) {
      c2d.fillStyle = f.color;
      c2d.font = 'bold 13px monospace';
      c2d.textAlign = 'center';
      c2d.fillText(f.text, (f.x + 0.5) * TILE, (f.y + 0.5) * TILE);
    }

    if (playState === 'stage_clear') {
      c2d.fillStyle = 'rgba(5, 14, 9, 0.72)';
      c2d.fillRect(0, CANVAS_H * 0.4, CANVAS_W, 74);
      c2d.fillStyle = '#FACC15';
      c2d.font = '900 26px sans-serif';
      c2d.textAlign = 'center';
      c2d.fillText(`STAGE ${stageNum - 1} CLEAR!`, CANVAS_W / 2, CANVAS_H * 0.4 + 46);
    } else if (playState === 'playing' && waitingFirstInput) {
      c2d.fillStyle = 'rgba(5, 14, 9, 0.84)';
      c2d.fillRect(18, CANVAS_H * 0.34, CANVAS_W - 36, 62);
      c2d.strokeStyle = '#85C850';
      c2d.lineWidth = 2;
      c2d.strokeRect(18, CANVAS_H * 0.34, CANVAS_W - 36, 62);
      c2d.fillStyle = '#FACC15';
      c2d.font = '900 18px sans-serif';
      c2d.textAlign = 'center';
      c2d.fillText('⏱ READY!', CANVAS_W / 2, CANVAS_H * 0.34 + 25);
      c2d.fillStyle = '#E8FFAE';
      c2d.font = 'bold 13px sans-serif';
      c2d.fillText('移動キー（← →）またはスワイプでタイマー開始！', CANVAS_W / 2, CANVAS_H * 0.34 + 48);
    }
  }

  function renderReadyOverlay(): void {
    clearChildren(overlayHost);

    const makeModeBtn = (m: GameMode, title: string, desc: string) => {
      const active = mode === m;
      const b = el('button', {
        className: active
          ? 'nashi-btn-transition min-h-[56px] rounded-xl bg-[#183D26] border-2 border-[#85C850] p-3 text-left flex flex-col gap-0.5'
          : 'nashi-btn-transition min-h-[56px] rounded-xl bg-[#0B1610] border border-[#284D35] p-3 text-left flex flex-col gap-0.5 opacity-85 hover:opacity-100',
        attrs: { type: 'button', 'aria-pressed': active ? 'true' : 'false' },
        children: [
          el('span', {
            className: 'text-xs font-black text-[#E8FFAE]',
            text: `${active ? '● ' : '○ '}${title}`,
          }),
          el('span', { className: 'text-[11px] text-[#A8D5B5]', text: desc }),
        ],
      });
      b.addEventListener('click', () => {
        mode = m;
        syncHudText();
        renderReadyOverlay();
      });
      return b;
    };

    const startBtn = el('button', {
      className: 'arcade-play-btn text-base py-3',
      text: '▶ スタート（Space / タップ）',
      attrs: { type: 'button' },
    });
    startBtn.addEventListener('click', startNewRun);

    const backBtn = el('button', {
      className: 'arcade-rank-btn',
      text: '← 梨Arcade ロビーへ戻る',
      attrs: { type: 'button' },
    });
    backBtn.addEventListener('click', () => ctx.onExitToLobby());

    overlayHost.appendChild(
      el('div', {
        className: 'slope-overlay',
        children: [
          el('div', {
            className: 'slope-dialog text-center',
            children: [
              el('span', {
                className:
                  'self-center rounded-full bg-[#163822] border border-[#85C850] px-3 py-0.5 text-[11px] font-black text-[#C7F99B]',
                text: 'ORIGINAL 2D DOT-EAT ACTION',
              }),
              el('h2', {
                className: 'text-2xl font-black arcade-neon-sign',
                text: 'ナシパク',
              }),
              el('p', {
                className: 'text-xs text-[#CDEBD5] leading-relaxed',
                text: '4体の個性派ライバル（アカムシ・マチブセ・キマグレ・ミハリ）をかわして迷路の梨ドットを食べ尽くそう！黄金の梨を取ると一斉撃退チャンス！',
              }),
              el('div', {
                className: 'grid grid-cols-1 gap-2 text-left',
                children: [
                  makeModeBtn(
                    'score',
                    '🎯 スコアアタック（エンドレス）',
                    `残機3で最高得点を競う王道モード（自己ベスト: ${bestScoreAttack}pt）`,
                  ),
                  makeModeBtn(
                    'time',
                    '⏱️ タイムアタック（1ステージ最速）',
                    `全ドット回収までの最速タイムを競うモード（自己ベスト: ${bestTimeAttack > 0 ? formatTimeMs(bestTimeAttack) : '未記録'}）`,
                  ),
                ],
              }),
              startBtn,
              backBtn,
            ],
          }),
        ],
      }),
    );
  }

  function renderPauseOverlay(): void {
    clearChildren(overlayHost);
    const resumeBtn = el('button', {
      className: 'arcade-play-btn',
      text: '▶ 再開する',
      attrs: { type: 'button' },
    });
    resumeBtn.addEventListener('click', resumeGame);

    const retryBtn = el('button', {
      className: 'arcade-rank-btn',
      text: '↻ 最初からやり直す',
      attrs: { type: 'button' },
    });
    retryBtn.addEventListener('click', startNewRun);

    const lobbyBtn = el('button', {
      className: 'arcade-rank-btn',
      text: '← ロビーへ戻る',
      attrs: { type: 'button' },
    });
    lobbyBtn.addEventListener('click', () => ctx.onExitToLobby());

    overlayHost.appendChild(
      el('div', {
        className: 'slope-overlay',
        children: [
          el('div', {
            className: 'slope-dialog text-center',
            children: [
              el('h2', {
                className: 'text-xl font-black arcade-neon-sign',
                text: '⏸ 一時停止中',
              }),
              resumeBtn,
              retryBtn,
              lobbyBtn,
            ],
          }),
        ],
      }),
    );
  }

  function renderResultOverlay(params: { isTimeClear: boolean; finalValue: number }): void {
    clearChildren(overlayHost);

    const statusBox = el('div', {
      className:
        'rounded-xl bg-[#07120C] border border-[#285237] p-3 text-xs font-bold text-[#CBEAD3] flex flex-col gap-1',
      children: [el('p', { text: '記録を確認しています...' })],
    });

    const retryBtn = el('button', {
      className: 'arcade-play-btn text-base py-3',
      text: '↻ もう一度プレイ（Space / Enter）',
      attrs: { type: 'button' },
    });
    retryBtn.addEventListener('click', startNewRun);

    const switchModeBtn = el('button', {
      className: 'arcade-rank-btn',
      text: '🔀 モード選択へ戻る',
      attrs: { type: 'button' },
    });
    switchModeBtn.addEventListener('click', () => {
      playState = 'ready';
      loadMazeForStage(1);
      syncHudText();
      renderReadyOverlay();
    });

    const lobbyBtn = el('button', {
      className: 'arcade-rank-btn',
      text: '← 梨Arcade ロビーへ戻る',
      attrs: { type: 'button' },
    });
    lobbyBtn.addEventListener('click', () => ctx.onExitToLobby());

    overlayHost.appendChild(
      el('div', {
        className: 'slope-overlay',
        children: [
          el('div', {
            className: 'slope-dialog text-center',
            children: [
              el('span', {
                className: params.isTimeClear
                  ? 'self-center rounded-full bg-[#163822] border border-[#85C850] px-3 py-0.5 text-[11px] font-black text-[#C7F99B]'
                  : 'self-center rounded-full bg-[#3A1016] border border-[#FF6B7A] px-3 py-0.5 text-[11px] font-black text-[#FFB3BC]',
                text: params.isTimeClear ? 'STAGE COMPLETE!' : 'GAME OVER',
              }),
              el('div', {
                className: 'flex flex-col gap-0.5',
                children: [
                  el('span', {
                    className: 'text-xs font-bold text-[#9CC7A8]',
                    text: mode === 'score' ? '獲得スコア' : 'クリアタイム',
                  }),
                  el('p', {
                    className: 'text-3xl font-black text-[#E8FFAE] tabular-nums',
                    text:
                      mode === 'score'
                        ? `${params.finalValue} pt`
                        : formatTimeMs(params.finalValue),
                  }),
                ],
              }),
              statusBox,
              retryBtn,
              switchModeBtn,
              lobbyBtn,
            ],
          }),
        ],
      }),
    );

    void submitResult(params.finalValue, statusBox);
  }

  async function submitResult(finalValue: number, statusBox: HTMLElement): Promise<void> {
    const gid = currentGameId();
    const durationMs =
      mode === 'time' ? finalValue : Math.max(1, Math.round(activePlaySec * 1000));

    if (mode === 'score' && (finalValue < 100 || durationMs < 2000)) {
      clearChildren(statusBox);
      statusBox.appendChild(
        el('p', {
          className: 'text-[#A8CFB3]',
          text: '100pt 未満のため記録送信をスキップしました（すぐリトライできます）。',
        }),
      );
      return;
    }

    const isBetterThanBest =
      mode === 'score'
        ? finalValue > bestScoreAttack
        : bestTimeAttack === 0 || finalValue < bestTimeAttack;

    const mayUnlockSpecial =
      mode === 'score'
        ? stagesClearedRun >= 5 || ghostsEatenRun >= 30 || quadChainsRun >= 3
        : caughtCountRun === 0 && finalValue <= 31000;

    if (!isBetterThanBest && dailyXpEarned >= dailyXpLimit && !mayUnlockSpecial) {
      clearChildren(statusBox);
      statusBox.appendChild(
        el('p', {
          className: 'text-[#A8CFB3]',
          text: `本日の獲得XP上限（${dailyXpLimit}pt）到達済み＆自己ベスト未更新のため通信を省略しました。`,
        }),
      );
      return;
    }

    clearChildren(statusBox);
    statusBox.appendChild(
      el('p', { className: 'text-[#C7F99B]', text: 'サーバーへ記録を送信しています...' }),
    );

    const session = await ensureSession(gid, true);
    if (destroyed) return;
    if (!session) {
      clearChildren(statusBox);
      statusBox.appendChild(
        el('p', {
          className: 'text-[#FFD599]',
          text: 'セッション発行に失敗したため記録を保存できませんでした。',
        }),
      );
      return;
    }

    const since = Date.now() - lastSubmitMs;
    if (lastSubmitMs > 0 && since < 5200) {
      await new Promise((r) => window.setTimeout(r, 5200 - since));
      if (destroyed) return;
    }

    try {
      const response = await submitArcadeScore({
        gameId: gid,
        sessionId: session.session_id,
        score: finalValue,
        durationMs,
        metrics:
          mode === 'score'
            ? {
                stagesCleared: stagesClearedRun,
                dotsEaten: totalDotsEatenRun,
                ghostsEaten: ghostsEatenRun,
                quadChains: quadChainsRun,
              }
            : {
                dotsEaten: totalDotsEatenRun,
                totalDots: initialStageDots,
                caughtCount: caughtCountRun,
              },
      });
      cachedSessions.delete(gid);
      lastSubmitMs = Date.now();
      if (destroyed) return;

      const res: ArcadeSubmitResult = response.result;
      if (mode === 'score') bestScoreAttack = res.best_score;
      else bestTimeAttack = res.best_score;

      arcadeLevel = res.new_level;
      arcadeXp = res.arcade_xp;
      dailyXpEarned = res.daily_xp_earned;
      syncHudText();

      if (response.dashboard) {
        ctx.onDashboardUpdated(response.dashboard);
      } else {
        ctx.onBestOrXpUpdated({
          gameId: gid,
          bestScore: res.best_score,
          arcadeLevel,
          arcadeXp,
          dailyXpEarned,
        });
      }

      notifyUnlockedAchievements(response.newly_unlocked_achievements, {
        variant: 'celebration',
      });

      if (res.leveled_up) {
        audio.playLevelUp();
        launchConfetti();
        showToast(`Arcade Lv.${res.new_level} にレベルアップしました！`, 'success', 4500);
        openLevelUpRewardsModal({
          track: 'arcade',
          oldLevel: res.old_level,
          newLevel: res.new_level,
          equippedCosmetics: ctx.equippedCosmetics ?? getCachedCosmetics(),
          onCosmeticsUpdated: (next) => ctx.onCosmeticsUpdated?.(next),
        });
      } else if (res.is_new_best) {
        launchConfetti();
      }

      clearChildren(statusBox);
      const formattedBest =
        mode === 'score' ? `${res.best_score} pt` : formatTimeMs(res.best_score);

      statusBox.appendChild(
        el('p', {
          className: res.is_new_best ? 'text-sm font-black text-[#F4C95D]' : 'text-[#B5DEC0]',
          text: res.is_new_best
            ? `🎉 NEW RECORD！ 自己ベスト ${formattedBest} を達成！`
            : `自己ベスト: ${formattedBest}`,
        }),
      );
      statusBox.appendChild(
        el('p', {
          className: 'text-[#C7F99B]',
          text: `獲得 Arcade XP: +${res.gained_xp}pt（現在 Lv.${res.new_level} ｜ 本日 ${res.daily_xp_earned}/${res.daily_xp_limit}pt）`,
        }),
      );
      const unlockedBadges = renderInlineUnlockedAchievements(response.newly_unlocked_achievements);
      if (unlockedBadges) {
        statusBox.appendChild(unlockedBadges);
      }
    } catch (err) {
      if (destroyed) return;
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        ctx.onAuthError(err);
        return;
      }
      clearChildren(statusBox);
      statusBox.appendChild(
        el('p', {
          className: 'text-[#FFD599]',
          text: '記録の送信に失敗しました。通信状況をご確認のうえ再度お試しください。',
        }),
      );
    }
  }

  const keyCodeToDir = (code: string): Exclude<Dir, 'none'> | null => {
    if (code === 'ArrowLeft' || code === 'KeyA') return 'left';
    if (code === 'ArrowRight' || code === 'KeyD') return 'right';
    if (code === 'ArrowUp' || code === 'KeyW') return 'up';
    if (code === 'ArrowDown' || code === 'KeyS') return 'down';
    return null;
  };

  // キーボード＆スワイプ操作イベント
  const onKeyDown = (e: KeyboardEvent) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'Space'
    ) {
      e.preventDefault();
    }

    if ((e.code === 'Space' || e.code === 'Enter') && (playState === 'ready' || playState === 'gameover')) {
      startNewRun();
      return;
    }

    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (playState === 'playing') pauseGame();
      else if (playState === 'paused' && e.code === 'KeyP') resumeGame();
      return;
    }

    const dir = keyCodeToDir(e.code);
    if (!dir) return;
    if (!heldKeyStack.includes(dir)) {
      heldKeyStack.push(dir);
    }
    if (playState === 'playing') {
      queueDirection(dir);
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    const dir = keyCodeToDir(e.code);
    if (!dir) return;
    const idx = heldKeyStack.indexOf(dir);
    if (idx >= 0) heldKeyStack.splice(idx, 1);
    refreshDpadHighlight();
  };

  const onWindowBlur = () => {
    heldKeyStack.length = 0;
    heldPadDir = 'none';
    activeDpadPointerId = null;
    refreshDpadHighlight();
  };

  let swipeOrigin: { x: number; y: number } | null = null;
  const onCanvasPointerDown = (e: PointerEvent) => {
    if (playState !== 'playing') return;
    e.preventDefault();
    audio.unlock();
    canvas.setPointerCapture?.(e.pointerId);
    swipeOrigin = { x: e.clientX, y: e.clientY };
  };

  const onCanvasPointerMove = (e: PointerEvent) => {
    if (!swipeOrigin || playState !== 'playing') return;
    const dx = e.clientX - swipeOrigin.x;
    const dy = e.clientY - swipeOrigin.y;
    // 高感度（11px）で指を離さず連続ターン可能にする
    if (Math.hypot(dx, dy) < 11) return;
    if (Math.abs(dx) > Math.abs(dy)) {
      queueDirection(dx > 0 ? 'right' : 'left');
    } else {
      queueDirection(dy > 0 ? 'down' : 'up');
    }
    // 連続スワイプで次の方向もすぐ入れられるよう起点を更新
    swipeOrigin = { x: e.clientX, y: e.clientY };
  };

  const onCanvasPointerUp = () => {
    swipeOrigin = null;
  };

  const onVisibilityChange = () => {
    if (document.visibilityState !== 'visible' && playState === 'playing') {
      pauseGame();
    }
  };

  window.addEventListener('keydown', onKeyDown, { passive: false });
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  document.addEventListener('visibilitychange', onVisibilityChange);
  canvas.addEventListener('pointerdown', onCanvasPointerDown, { passive: false });
  canvas.addEventListener('pointermove', onCanvasPointerMove, { passive: true });
  canvas.addEventListener('pointerup', onCanvasPointerUp);
  canvas.addEventListener('pointercancel', onCanvasPointerUp);

  loadMazeForStage(1);
  syncHudText();
  renderReadyOverlay();

  let accumulator = 0;
  let lastRafMs = 0;
  let rafId: number | null = null;

  const loop = (nowMs: number) => {
    if (destroyed) return;
    rafId = window.requestAnimationFrame(loop);

    if (!lastRafMs) lastRafMs = nowMs;
    const dt = Math.min(MAX_FRAME_DT, Math.max(0, (nowMs - lastRafMs) / 1000));
    lastRafMs = nowMs;

    if (playState === 'playing') {
      accumulator += dt;
      while (accumulator >= FIXED_DT && playState === 'playing') {
        stepPhysics(FIXED_DT);
        accumulator -= FIXED_DT;
      }
      syncHudText();
    } else {
      simSec += dt;
    }

    if (playState === 'playing' || playState === 'paused') {
      const skinItem = getRewardById((ctx.equippedCosmetics ?? getCachedCosmetics()).nashipakuSkinId);
      let dotsCompact = '';
      for (let r = 0; r < ROWS; r++) {
        const rowArr = grid[r];
        for (let c = 0; c < COLS; c++) {
          const cell = rowArr?.[c];
          dotsCompact += cell === '.' ? '1' : cell === 'o' ? '2' : '0';
        }
      }
      const scoreLabel =
        mode === 'score' ? `${score} pt` : formatTimeMs(Math.round(activePlaySec * 1000));
      watchBroadcaster.publishState(
        {
          kind: 'nashipaku',
          mode,
          playState,
          scoreLabel,
          stageNum,
          lives,
          mapIndex: (stageNum - 1) % MAZE_TEMPLATES.length,
          dotsCompact,
          px: Math.round(playerX * 100) / 100,
          py: Math.round(playerY * 100) / 100,
          pdir: playerDir !== 'none' ? playerDir : lastFacingDir,
          bodyColor: skinItem?.bodyColor || '#B8E968',
          bonusActive: bonusPear.active,
          bx: bonusPear.x,
          by: bonusPear.y,
          enemies: enemies.map((en) => ({
            c: en.color,
            x: Math.round(en.x * 100) / 100,
            y: Math.round(en.y * 100) / 100,
            f: en.frightenedSec > 0,
            e: en.eaten,
          })),
        },
        {
          gameId: currentGameId(),
          gameTitle: mode === 'score' ? 'ナシパク (スコア)' : 'ナシパク (タイム)',
          status: playState === 'paused' ? 'paused' : 'playing',
          scoreLabel,
          stageLabel: `STAGE ${stageNum}`,
        },
      );
    }

    drawScene();
  };

  rafId = window.requestAnimationFrame(loop);

  return {
    unmount: () => {
      destroyed = true;
      watchBroadcaster.stop();
      reactionBar.destroy();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      canvas.removeEventListener('pointerdown', onCanvasPointerDown);
      canvas.removeEventListener('pointermove', onCanvasPointerMove);
      canvas.removeEventListener('pointerup', onCanvasPointerUp);
      canvas.removeEventListener('pointercancel', onCanvasPointerUp);
      audio.dispose();
      clearChildren(ctx.container);
    },
  };
}
