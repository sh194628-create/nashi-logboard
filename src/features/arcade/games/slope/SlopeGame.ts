// src/features/arcade/games/slope/SlopeGame.ts
// オリジナル3Dエンドレスランナー『タマコロ』本体（内部 game_id: slope_nashi 維持で既存ハイスコア完全互換）
// ・固定タイムステップ物理（1/120秒）で 60Hz / 120Hz / 144Hz モニター間の速度差・すり抜けを完全防止
// ・Lv.1〜100 報酬のボールスキン＆走行トレイル（軌跡エフェクト）をリアルタイム反映
// ・離脱時は rAF / イベントリスナー / AudioContext / Three.js リソースを100%解放

import * as THREE from 'three';
import { ApiError } from '../../../../api/edgeApi';
import { startArcadeSession, submitArcadeScore } from '../../../../api/portalArcadeApi';
import { ARCADE_CONFIG } from '../../../../config/arcadeConfig';
import { getCachedCosmetics, getRewardById } from '../../../../config/rewards';
import type { ArcadeSessionPayload, ArcadeSubmitResult } from '../../../../types/models';
import { clearChildren, el } from '../../../../utils/dom';
import { formatLiveTimerSec, formatPlayDurationMs } from '../../../../utils/time';
import { launchConfetti, showToast } from '../../../layout/ToastAndConfetti';
import { openLevelUpRewardsModal } from '../../../rewards/RewardsModal';
import type { ArcadeGameInstance, ArcadeGameMountContext } from '../../games';
import { SlopeAudio } from './SlopeAudio';
import { SlopeCourseGenerator, type CourseSegment } from './SlopeCourseGenerator';
import { createPlayerWatchBroadcaster } from '../../../../api/arcadeSpectateApi';
import {
  notifyUnlockedAchievements,
  renderInlineUnlockedAchievements,
} from '../../ArcadeAchievementsModal';
import { createPlayerReactionBar } from '../../spectate/PlayerReactionBar';

type SlopeMode = 'normal' | 'assist';
const GAME_ID_NORMAL = 'slope_nashi';
const GAME_ID_ASSIST = 'slope_nashi_assist';
const FIXED_DT = 1 / 120; // 120Hz固定物理ステップ
const MAX_FRAME_DT = 0.1; // タブ復帰やフレーム落ち時の暴走防止キャップ

const BALL_RADIUS = 0.55;
const GRAVITY = 34.0;
const BASE_START_SPEED = 17.5;
const MAX_BASE_SPEED = 40.5;
const HARD_MAX_SPEED = 46.5; // サーバー許容上限82および理論50m/sより安全な余裕を持たせる
const STEER_ACCEL = 66.0;
const STEER_MAX_VX = 15.8;
const STEER_DAMPING = 13.0;
const COUNTER_STEER_MULTIPLIER = 2.45; // 切り返し時の慣性打ち消しブースト

type SteerSensitivityId = 'gentle' | 'normal' | 'sharp';
const SENS_STORAGE_KEY = 'nashi_slope_steer_sens_v1';
const SENS_PRESETS: Record<
  SteerSensitivityId,
  { label: string; accelMul: number; maxVxMul: number }
> = {
  gentle: { label: 'ゆるやか', accelMul: 0.84, maxVxMul: 0.85 },
  normal: { label: '標準', accelMul: 1.0, maxVxMul: 1.0 },
  sharp: { label: 'きびきび', accelMul: 1.24, maxVxMul: 1.18 },
};
const SENS_ORDER: SteerSensitivityId[] = ['gentle', 'normal', 'sharp'];

function loadSavedSensitivity(): SteerSensitivityId {
  try {
    const raw = localStorage.getItem(SENS_STORAGE_KEY);
    if (raw === 'gentle' || raw === 'normal' || raw === 'sharp') return raw;
  } catch {
    // ignore
  }
  return 'normal';
}

type PlayState = 'ready' | 'playing' | 'paused' | 'gameover' | 'fatal_error';

interface CachedSession {
  sessionId: string;
  issuedAtMs: number;
}

function checkWebGLAvailable(): boolean {
  try {
    const testCanvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (testCanvas.getContext('webgl2') || testCanvas.getContext('webgl')),
    );
  } catch {
    return false;
  }
}

export function mountGame(ctx: ArcadeGameMountContext): ArcadeGameInstance {
  let destroyed = false;
  let playState: PlayState = 'ready';
  let currentMode: SlopeMode = 'normal';

  const bestScores: Record<SlopeMode, number> = {
    normal: ctx.allBests?.[GAME_ID_NORMAL]?.best_score ?? ctx.initialBestScore,
    assist: ctx.allBests?.[GAME_ID_ASSIST]?.best_score ?? 0,
  };
  const bestDurations: Record<SlopeMode, number> = {
    normal: ctx.allBests?.[GAME_ID_NORMAL]?.best_duration_ms ?? 0,
    assist: ctx.allBests?.[GAME_ID_ASSIST]?.best_duration_ms ?? 0,
  };
  const playCounts: Record<SlopeMode, number> = {
    normal: ctx.allBests?.[GAME_ID_NORMAL]?.play_count ?? 0,
    assist: ctx.allBests?.[GAME_ID_ASSIST]?.play_count ?? 0,
  };
  const getActiveGameId = (mode: SlopeMode = currentMode) =>
    mode === 'assist' ? GAME_ID_ASSIST : GAME_ID_NORMAL;
  const getActiveModeTitle = (mode: SlopeMode = currentMode) =>
    mode === 'assist' ? 'タマコロ（修行）' : 'タマコロ（韋駄天）';
  const getShortModeLabel = (mode: SlopeMode = currentMode) =>
    mode === 'assist' ? '修行モード' : '韋駄天モード';

  let arcadeLevel = ctx.initialArcadeLevel;
  let arcadeXp = ctx.initialArcadeXp;
  let dailyXpEarned = ctx.dailyXpEarned;
  const dailyXpLimit = ctx.dailyXpLimit;

  // モード別セッション再利用キャッシュ（序盤リトライ時の不要な通信をゼロにする）
  const cachedSessions = new Map<string, CachedSession>();
  const inFlightSessions = new Map<string, Promise<ArcadeSessionPayload | null>>();
  let lastSubmitCompletedMs = 0;

  // UIツリー構築（すべて textContent / el のみ）
  const stageEl = el('div', { className: 'slope-stage' });
  const canvasWrap = el('div', { className: 'slope-canvas-wrap' });

  const scoreValueEl = el('span', {
    className: 'text-2xl sm:text-3xl font-black text-[#E8FFAE] tabular-nums leading-none',
    text: '0m',
  });
  const modeBadgeEl = el('span', {
    className:
      'rounded-full bg-[#3A2809] border border-[#F4C95D]/80 px-2 py-0.2 text-[10px] font-black text-[#FEF08A]',
    text: '⚡ 韋駄天',
  });
  const bestValueEl = el('span', {
    className: 'text-xs font-bold text-[#F4C95D] tabular-nums',
    text: `BEST ${bestScores[currentMode]}m`,
  });
  const speedValueEl = el('span', {
    className: 'text-[11px] font-bold text-[#9BD9A8] tabular-nums',
    text: 'SPD 18',
  });
  const timeValueEl = el('span', {
    className: 'text-[11px] font-bold text-[#BAE6FD] tabular-nums',
    text: '⏱ 00:00.0',
  });
  const shieldBadgeEl = el('span', {
    className:
      'hidden rounded-full bg-[#093626]/90 border border-[#6EE7B7] px-2 py-0.5 text-[10px] font-black text-[#A7F3D0]',
    text: '🛡️ シールド装備中',
  });
  const iceBadgeEl = el('span', {
    className:
      'hidden rounded-full bg-[#082F49]/90 border border-[#38BDF8] px-2 py-0.5 text-[10px] font-black text-[#BAE6FD] tabular-nums',
    text: '❄️ 減速中',
  });
  const gimmickBannerEl = el('div', {
    className:
      'hidden self-center rounded-full px-3.5 py-1 text-xs font-black shadow-lg border backdrop-blur-sm transition-opacity',
  });

  const audio = new SlopeAudio();
  let sensitivity: SteerSensitivityId = loadSavedSensitivity();

  const sensBtn = el('button', {
    className: 'arcade-nav-btn slope-hud-interactive',
    text: `🕹️ 感度:${SENS_PRESETS[sensitivity].label}`,
    attrs: { type: 'button', title: '左右ステアリングの操作感度を切り替え' },
  });
  sensBtn.addEventListener('click', () => {
    const nextIdx = (SENS_ORDER.indexOf(sensitivity) + 1) % SENS_ORDER.length;
    sensitivity = SENS_ORDER[nextIdx]!;
    sensBtn.textContent = `🕹️ 感度:${SENS_PRESETS[sensitivity].label}`;
    try {
      localStorage.setItem(SENS_STORAGE_KEY, sensitivity);
    } catch {
      // ignore
    }
    showToast(`タマコロ操作感度を「${SENS_PRESETS[sensitivity].label}」に変更しました`, 'info', 1800);
  });

  const muteBtn = el('button', {
    className: 'arcade-nav-btn slope-hud-interactive',
    text: audio.isMuted() ? '🔇 消音' : '🔊 効果音',
    attrs: { type: 'button' },
  });
  muteBtn.addEventListener('click', () => {
    const muted = audio.toggleMute();
    muteBtn.textContent = muted ? '🔇 消音' : '🔊 効果音';
  });

  const pauseBtn = el('button', {
    className: 'arcade-nav-btn slope-hud-interactive',
    text: '⏸ 一時停止',
    attrs: { type: 'button' },
  });

  const exitBtn = el('button', {
    className: 'arcade-nav-btn slope-hud-interactive',
    text: '← ロビーへ戻る',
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

  const hudEl = el('div', {
    className: 'slope-hud flex-col gap-1',
    children: [
      el('div', {
        className: 'w-full flex items-start justify-between gap-2',
        children: [
          el('div', {
            className: 'slope-pill flex flex-col gap-0.5',
            children: [
              el('div', {
                className: 'flex items-center gap-2',
                children: [scoreValueEl, modeBadgeEl],
              }),
              el('div', {
                className: 'flex items-center gap-2.5 mt-0.5 flex-wrap',
                children: [bestValueEl, timeValueEl, speedValueEl],
              }),
              el('div', {
                className: 'flex items-center gap-1.5 flex-wrap mt-0.5',
                children: [shieldBadgeEl, iceBadgeEl],
              }),
            ],
          }),
          el('div', {
            className: 'flex items-center gap-1.5 flex-wrap justify-end',
            attrs: { role: 'toolbar', 'aria-label': 'タマコロ操作コントロール' },
            children: [reactionBar.toggleBtnEl, sensBtn, muteBtn, pauseBtn, exitBtn],
          }),
        ],
      }),
      gimmickBannerEl,
      reactionBar.outerBarEl,
    ],
  });

  // スマホ向け左右タッチガイド（押下方向に応じてリアルタイム点灯）
  const leftTouchGuideEl = el('div', {
    className: 'slope-pill text-xs font-black text-[#C7F99B] transition-all',
    text: '◀ 左半分タッチで左へ',
  });
  const rightTouchGuideEl = el('div', {
    className: 'slope-pill text-xs font-black text-[#C7F99B] transition-all',
    text: '右半分タッチで右へ ▶',
  });
  const touchHintEl = el('div', {
    className: 'slope-touch-hint',
    children: [leftTouchGuideEl, rightTouchGuideEl],
  });

  const overlayHost = el('div');

  stageEl.appendChild(canvasWrap);
  stageEl.appendChild(hudEl);
  stageEl.appendChild(touchHintEl);
  stageEl.appendChild(overlayHost);

  clearChildren(ctx.container);
  ctx.container.appendChild(stageEl);

  // WebGL 非対応チェック
  if (!checkWebGLAvailable()) {
    playState = 'fatal_error';
    renderFatalOverlay(
      'お使いのブラウザ・端末で WebGL（3D描画）が有効になっていないため、『タマコロ』を起動できませんでした。ブラウザのハードウェアアクセラレーション設定をご確認のうえ再度お試しください。',
    );
    return {
      unmount: () => {
        destroyed = true;
        audio.dispose();
        clearChildren(ctx.container);
      },
    };
  }

  // Three.js シーン初期化（軽量・シャドウ無効・DPR<=2キャップ）
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
  } catch {
    playState = 'fatal_error';
    renderFatalOverlay('3Dグラフィックスコンテキストの初期化に失敗しました。');
    return {
      unmount: () => {
        destroyed = true;
        audio.dispose();
        clearChildren(ctx.container);
      },
    };
  }

  renderer.shadowMap.enabled = false;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x040906, 1);
  canvasWrap.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x040906, 0.0115);

  const camera = new THREE.PerspectiveCamera(64, 16 / 9, 0.2, 210);

  const ambientLight = new THREE.AmbientLight(0xb9f5c8, 0.72);
  const dirLight = new THREE.DirectionalLight(0xefffd8, 0.95);
  dirLight.position.set(12, 28, 18);
  scene.add(ambientLight, dirLight);

  // 装着中のタマコロ用ボールスキン＆走行トレイルを取得
  const equipped = ctx.equippedCosmetics ?? getCachedCosmetics();
  const skinReward = getRewardById(equipped.tamakoroSkinId);
  const trailReward = getRewardById(equipped.tamakoroTrailId);
  const isRainbowSkin = Boolean(skinReward?.rainbow);
  const isRainbowTrail = Boolean(trailReward?.rainbow);

  // 梨カラー3Dプレイヤーボール（ワイヤーフレーム二重構造＋報酬スキン反映）
  const ballGroup = new THREE.Group();
  const ballCoreGeo = new THREE.IcosahedronGeometry(BALL_RADIUS, 2);
  const ballCoreMat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(skinReward?.coreColor || '#8fd14f'),
    emissive: new THREE.Color(skinReward?.emissiveColor || '#1d4d26'),
  });
  const ballWireGeo = new THREE.IcosahedronGeometry(BALL_RADIUS * 1.015, 1);
  const ballWireMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(skinReward?.wireColor || '#e6ffad'),
    wireframe: true,
    transparent: true,
    opacity: 0.68,
  });
  ballGroup.add(
    new THREE.Mesh(ballCoreGeo, ballCoreMat),
    new THREE.Mesh(ballWireGeo, ballWireMat),
  );
  scene.add(ballGroup);

  // 🛡️ 梨シールド装備時の3D保護バリアドーム（取得中のみ可視）
  const shieldDomeGroup = new THREE.Group();
  const shieldDomeGeo = new THREE.SphereGeometry(BALL_RADIUS * 1.48, 16, 12);
  const shieldDomeMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.24,
    wireframe: true,
  });
  const shieldHaloGeo = new THREE.TorusGeometry(BALL_RADIUS * 1.56, 0.045, 8, 28);
  const shieldHaloMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.82,
  });
  const shieldHaloMesh = new THREE.Mesh(shieldHaloGeo, shieldHaloMat);
  shieldHaloMesh.rotation.x = Math.PI / 2;
  shieldDomeGroup.add(new THREE.Mesh(shieldDomeGeo, shieldDomeMat), shieldHaloMesh);
  shieldDomeGroup.visible = false;
  scene.add(shieldDomeGroup);

  // 走行トレイル（軌跡パーティクルリングプール：報酬装備中または標準の控えめ残光）
  const TRAIL_COUNT = 16;
  const trailGeo = new THREE.SphereGeometry(BALL_RADIUS * 0.48, 8, 8);
  const trailMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(trailReward?.trailColor || '#85c850'),
    transparent: true,
    opacity: trailReward ? 0.55 : 0.18,
  });
  const trailNodes: Array<{ mesh: THREE.Mesh; life: number }> = [];
  for (let i = 0; i < TRAIL_COUNT; i++) {
    const m = new THREE.Mesh(trailGeo, trailMat);
    m.visible = false;
    scene.add(m);
    trailNodes.push({ mesh: m, life: 0 });
  }
  let trailSpawnTimer = 0;
  let trailCursor = 0;

  const course = new SlopeCourseGenerator(scene);

  // 物理状態変数
  let ballX = 0;
  let ballY = BALL_RADIUS;
  let ballZ = 0;
  let vx = 0;
  let vy = 0;
  let vz = BASE_START_SPEED;
  let boostBonusSpeed = 0;
  let grounded = true;
  let hasShield = false;
  let shieldInvulnTimer = 0;
  let iceSlowTimer = 0;
  let shieldsBlockedInRun = 0;
  let iceUsedInRun = 0;
  let split1000Ms = 0;
  let split2000Ms = 0;
  let split5000Ms = 0;
  let split10000Ms = 0;
  let split20000Ms = 0;
  let gimmickBannerTimer = 0;
  let lastGroundedSurfaceY = 0;
  let lastGroundedZ = 0;
  let currentAirY = 0;
  // 酔いにくい固定視線角・平行追従カメラ状態
  let camSmoothX = 0;
  let camSmoothY = BALL_RADIUS + 3.8;
  let prevCamBallZ = 0;

  const showGimmickBanner = (
    text: string,
    tone: 'shield' | 'break' | 'ice',
    durationSec = 2.0,
  ) => {
    gimmickBannerTimer = durationSec;
    gimmickBannerEl.textContent = text;
    if (tone === 'shield') {
      gimmickBannerEl.className =
        'self-center rounded-full px-3.5 py-1 text-xs font-black shadow-lg border backdrop-blur-sm bg-[#064E3B]/90 border-[#6EE7B7] text-[#ECFDF5]';
    } else if (tone === 'break') {
      gimmickBannerEl.className =
        'self-center rounded-full px-3.5 py-1 text-xs font-black shadow-lg border backdrop-blur-sm bg-[#451A03]/90 border-[#FCD34D] text-[#FEF3C7]';
    } else {
      gimmickBannerEl.className =
        'self-center rounded-full px-3.5 py-1 text-xs font-black shadow-lg border backdrop-blur-sm bg-[#0C4A6E]/90 border-[#7DD3FC] text-[#E0F2FE]';
    }
  };

  let simTimeSec = 0;
  let activePlaySec = 0;
  let maxDistanceMeters = 0;
  let maxRecordedSpeed = BASE_START_SPEED;
  let nextMilestoneMeters = 100;

  let accumulator = 0;
  let lastRafMs = 0;
  let rafId: number | null = null;

  // 入力状態（後押し優先キーボード ＆ 誤爆ゼロ・後押し優先マウス＆マルチタッチ）
  interface ActivePointerState {
    pointerType: string;
    side: 'left' | 'right';
    seq: number;
  }
  const keysHeld = new Set<string>();
  let lastKeySteerDir: -1 | 1 | 0 = 0;
  const activePointers = new Map<number, ActivePointerState>();
  let pointerSeqCounter = 0;

  function getSteerAxis(): number {
    const leftKey = keysHeld.has('ArrowLeft') || keysHeld.has('KeyA');
    const rightKey = keysHeld.has('ArrowRight') || keysHeld.has('KeyD');

    if (leftKey && rightKey) {
      return lastKeySteerDir;
    }
    if (leftKey) return -1;
    if (rightKey) return 1;

    // マウス・タッチ入力：複数指タップ時は後から押した側を優先（切り返し即応＆誤爆ゼロ）
    let latest: ActivePointerState | null = null;
    for (const st of activePointers.values()) {
      if (!latest || st.seq > latest.seq) {
        latest = st;
      }
    }
    if (!latest) return 0;
    return latest.side === 'left' ? -1 : 1;
  }

  function clearInputs(): void {
    keysHeld.clear();
    lastKeySteerDir = 0;
    activePointers.clear();
  }

  function syncViewportSize(): void {
    const w = Math.max(1, stageEl.clientWidth || window.innerWidth);
    const h = Math.max(1, stageEl.clientHeight || window.innerHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function syncModeHud(): void {
    modeBadgeEl.textContent = currentMode === 'assist' ? '🛡️ 修行' : '⚡ 韋駄天';
    modeBadgeEl.className =
      currentMode === 'assist'
        ? 'rounded-full bg-[#0A2F42] border border-[#38BDF8]/80 px-2 py-0.2 text-[10px] font-black text-[#BAE6FD]'
        : 'rounded-full bg-[#3A2809] border border-[#F4C95D]/80 px-2 py-0.2 text-[10px] font-black text-[#FEF08A]';
    bestValueEl.textContent = `BEST ${bestScores[currentMode]}m`;
  }

  // セッション確保（開始時は15分以内を再利用、終了時の送信では最大239分まで開始時のセッションを絶対に破棄せず維持する）
  function ensurePlaySession(
    targetGameId = getActiveGameId(),
    forSubmit = false,
  ): Promise<ArcadeSessionPayload | null> {
    const maxAgeMs = forSubmit
      ? Math.max(1, ARCADE_CONFIG.sessionTtlMinutes - 1) * 60_000
      : ARCADE_CONFIG.clientSessionReuseMinutes * 60_000;
    const cached = cachedSessions.get(targetGameId);
    if (cached && Date.now() - cached.issuedAtMs < maxAgeMs) {
      return Promise.resolve({
        session_id: cached.sessionId,
        game_id: targetGameId,
        issued_at: new Date(cached.issuedAtMs).toISOString(),
      });
    }
    const existing = inFlightSessions.get(targetGameId);
    if (existing) return existing;

    const promise = startArcadeSession(targetGameId)
      .then((res) => {
        cachedSessions.set(targetGameId, {
          sessionId: res.session_id,
          issuedAtMs: Date.now(),
        });
        return res;
      })
      .catch((err) => {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          ctx.onAuthError(err);
        }
        return null;
      })
      .finally(() => {
        inFlightSessions.delete(targetGameId);
      });

    inFlightSessions.set(targetGameId, promise);
    return promise;
  }

  function resetPhysicsForRun(): void {
    course.setAssistMode(currentMode === 'assist');
    course.reset();
    ballX = 0;
    ballY = BALL_RADIUS + 0.05;
    ballZ = 0;
    vx = 0;
    vy = 0;
    vz = BASE_START_SPEED;
    boostBonusSpeed = 0;
    grounded = true;
    hasShield = false;
    shieldInvulnTimer = 0;
    iceSlowTimer = 0;
    shieldsBlockedInRun = 0;
    iceUsedInRun = 0;
    split1000Ms = 0;
    split2000Ms = 0;
    split5000Ms = 0;
    split10000Ms = 0;
    split20000Ms = 0;
    gimmickBannerTimer = 0;
    syncModeHud();
    lastGroundedSurfaceY = 0;
    lastGroundedZ = 0;
    currentAirY = 0;
    shieldDomeGroup.visible = false;
    shieldBadgeEl.classList.add('hidden');
    iceBadgeEl.classList.add('hidden');
    gimmickBannerEl.classList.add('hidden');
    renderer.setClearColor(0x040906, 1);
    scene.fog = new THREE.FogExp2(0x040906, 0.0115);

    simTimeSec = 0;
    activePlaySec = 0;
    maxDistanceMeters = 0;
    maxRecordedSpeed = BASE_START_SPEED;
    nextMilestoneMeters = 100;
    accumulator = 0;

    ballGroup.position.set(ballX, ballY, ballZ);
    ballGroup.rotation.set(0, 0, 0);
    trailSpawnTimer = 0;
    for (const tn of trailNodes) {
      tn.life = 0;
      tn.mesh.visible = false;
    }

    camera.fov = 64;
    camera.updateProjectionMatrix();
    camSmoothX = 0;
    camSmoothY = ballY + 3.8;
    prevCamBallZ = ballZ;
    camera.position.set(camSmoothX, camSmoothY, ballZ + 7.2);
    camera.lookAt(camSmoothX, camSmoothY - 4.7, ballZ - 14.0);

    scoreValueEl.textContent = '0m';
    timeValueEl.textContent = '⏱ 00:00.0';
    speedValueEl.textContent = `SPD ${Math.round(vz)}`;
    touchHintEl.style.opacity = '0.6';
  }

  function startRun(): void {
    if (destroyed || playState === 'fatal_error') return;
    audio.unlock();
    audio.playStart();
    clearInputs();
    resetPhysicsForRun();
    playState = 'playing';
    pauseBtn.textContent = '⏸ 一時停止';
    clearChildren(overlayHost);
    void ensurePlaySession();
  }

  function pauseGame(): void {
    if (playState !== 'playing') return;
    playState = 'paused';
    clearInputs();
    pauseBtn.textContent = '▶ 再開';
    renderPauseOverlay();
  }

  function resumeGame(): void {
    if (playState !== 'paused') return;
    clearInputs();
    lastRafMs = performance.now();
    playState = 'playing';
    pauseBtn.textContent = '⏸ 一時停止';
    clearChildren(overlayHost);
  }

  pauseBtn.addEventListener('click', () => {
    if (playState === 'playing') {
      pauseGame();
    } else if (playState === 'paused') {
      resumeGame();
    }
  });

  function triggerGameOver(): void {
    if (playState === 'gameover') return;
    playState = 'gameover';
    clearInputs();
    audio.playCrash();

    const finalScore = Math.floor(maxDistanceMeters);
    const finalDurationMs = Math.max(1, Math.round(activePlaySec * 1000));
    const finalMaxSpeed = Math.min(HARD_MAX_SPEED, Math.round(maxRecordedSpeed * 10) / 10);

    renderGameOverOverlay(finalScore, finalDurationMs, finalMaxSpeed);
  }

  function stepPhysics(dt: number): void {
    simTimeSec += dt;
    activePlaySec += dt;

    // 距離に応じて滑らかに基礎速度が上昇（❄️アイス減速中は約26%ブレーキで安定走行）
    const distanceFactor = Math.min(1, maxDistanceMeters / 1100);
    const rawBaseSpeed =
      BASE_START_SPEED + (MAX_BASE_SPEED - BASE_START_SPEED) * Math.pow(distanceFactor, 0.78);

    if (iceSlowTimer > 0) {
      iceSlowTimer = Math.max(0, iceSlowTimer - dt);
    }
    if (shieldInvulnTimer > 0) {
      shieldInvulnTimer = Math.max(0, shieldInvulnTimer - dt);
    }
    if (gimmickBannerTimer > 0) {
      gimmickBannerTimer = Math.max(0, gimmickBannerTimer - dt);
      if (gimmickBannerTimer <= 0) {
        gimmickBannerEl.classList.add('hidden');
      }
    }

    const slowMultiplier = iceSlowTimer > 0 ? 0.74 : 1.0;
    boostBonusSpeed = Math.max(0, boostBonusSpeed - dt * 5.2);
    vz = Math.min(HARD_MAX_SPEED, Math.max(14.0, rawBaseSpeed * slowMultiplier + boostBonusSpeed));
    if (vz > maxRecordedSpeed) {
      maxRecordedSpeed = vz;
    }

    // 横ステアリング物理（切り返しブースト＋感度調整＋ピタッと止まる指数減衰）
    const steer = getSteerAxis();
    const sensPreset = SENS_PRESETS[sensitivity];
    const maxVx = STEER_MAX_VX * sensPreset.maxVxMul;
    const baseAccel = STEER_ACCEL * sensPreset.accelMul;

    if (Math.abs(steer) > 0.02) {
      // 現在の移動方向と逆方向へ入力した瞬間は切り返しブーストでスパッと反転
      const isCounterSteering = vx !== 0 && Math.sign(steer) !== Math.sign(vx);
      const accel = isCounterSteering ? baseAccel * COUNTER_STEER_MULTIPLIER : baseAccel;
      const targetVx = steer * maxVx;
      const delta = targetVx - vx;
      const maxStep = accel * dt;
      if (Math.abs(delta) <= maxStep) {
        vx = targetVx;
      } else {
        vx += Math.sign(delta) * maxStep;
      }
      vx = Math.max(-maxVx, Math.min(maxVx, vx));
    } else {
      vx *= Math.exp(-STEER_DAMPING * dt);
      if (Math.abs(vx) < 0.08) vx = 0;
    }

    // 前進＆横移動
    ballZ -= vz * dt;
    ballX += vx * dt;
    vy -= GRAVITY * dt;
    ballY += vy * dt;

    // ボールの視覚的な転がり回転
    ballGroup.rotation.x -= (vz * dt) / BALL_RADIUS;
    ballGroup.rotation.z -= (vx * dt) / (BALL_RADIUS * 1.3);

    // コースと障害物の更新
    course.update(ballZ, ballY, vz, simTimeSec);

    // 1. 床セグメント接地＆バンク傾斜判定（観戦用ジャンプ高さ算出のための直下路面も同時記録）
    grounded = false;
    let lowestNearbySurfaceY = ballY;
    let foundNearbySeg = false;
    let referenceSurfaceY: number | null = null;

    for (const seg of course.getActiveSegments()) {
      if (!seg.active) continue;
      if (ballZ <= seg.zStart + 6 && ballZ >= seg.zEnd - 6) {
        if (!foundNearbySeg || seg.yEnd < lowestNearbySurfaceY) {
          lowestNearbySurfaceY = seg.yEnd;
          foundNearbySeg = true;
        }
      }

      if (ballZ > seg.zStart + BALL_RADIUS * 0.35 || ballZ < seg.zEnd - BALL_RADIUS * 0.35) {
        continue;
      }

      const { surfaceY, localX } = course.getSegmentSurfaceAtZ(seg, ballZ, ballX);
      if (referenceSurfaceY === null || surfaceY > referenceSurfaceY) {
        referenceSurfaceY = surfaceY;
      }
      const halfWidth = seg.width * 0.5;

      // 横幅内判定（エッジギリギリでも理不尽に落ちにくい自然な粘り境界）
      if (Math.abs(localX) <= halfWidth + BALL_RADIUS * 0.36) {
        const footY = ballY - BALL_RADIUS;
        if (footY <= surfaceY + 0.24 && footY >= surfaceY - 1.0 && vy <= 3.0) {
          ballY = surfaceY + BALL_RADIUS;
          // 下り坂に沿って浮き上がらず吸い付く下向き速度成分
          const slopeDownVy = -vz * ((seg.yStart - seg.yEnd) / seg.length);
          vy = Math.min(0, slopeDownVy);
          grounded = true;
          lastGroundedSurfaceY = surfaceY;
          lastGroundedZ = ballZ;

          // バンク傾斜による自然な横重力成分（操作で十分踏ん張れるバランス）
          if (seg.rollAngle !== 0) {
            vx -= Math.sin(seg.rollAngle) * GRAVITY * 0.34 * dt;
          }
          break;
        }
      }
    }

    if (grounded) {
      currentAirY = 0;
    } else {
      const refY =
        referenceSurfaceY !== null
          ? referenceSurfaceY
          : lastGroundedSurfaceY - Math.max(0, lastGroundedZ - ballZ) * 0.21;
      currentAirY = Math.max(0, ballY - BALL_RADIUS - refY);
    }

    // 2. パッド接触判定（ジャンプ台 / 加速パッド / ❄️アイスブレーキマット）
    for (const pad of course.getActivePads()) {
      if (!pad.active || pad.triggered) continue;
      if (Math.abs(ballZ - pad.zCenter) > pad.depth * 0.5 + BALL_RADIUS * 0.6) continue;

      const parentSeg = course
        .getActiveSegments()
        .find((s) => s.active && s.id === pad.segmentId);
      if (!parentSeg) continue;

      const padWorldX = parentSeg.centerX + pad.localX;
      if (Math.abs(ballX - padWorldX) <= pad.width * 0.5 + BALL_RADIUS * 0.5 && grounded) {
        pad.triggered = true;
        if (pad.kind === 'jump') {
          vy = 13.4;
          grounded = false;
          audio.playJump();
        } else if (pad.kind === 'ice_slow') {
          iceSlowTimer = 3.2;
          iceUsedInRun++;
          boostBonusSpeed = 0;
          audio.playIceSlow();
          showGimmickBanner('❄️ アイスブレーキ！3秒間スピードダウン', 'ice', 2.2);
        } else {
          boostBonusSpeed = Math.min(6.0, boostBonusSpeed + 5.5);
          audio.playBoost();
        }
      }
    }

    // 2.5 🛡️ 梨シールドオーブ取得判定（空中通過でも気持ちよく取れる広め判定）
    for (const orb of course.getActiveShieldOrbs()) {
      if (!orb.active || orb.collected) continue;
      const dx = ballX - orb.worldX;
      const dy = ballY - orb.worldY;
      const dz = ballZ - orb.worldZ;
      const pickupR = BALL_RADIUS + 0.98;
      if (dx * dx + dy * dy + dz * dz <= pickupR * pickupR) {
        orb.collected = true;
        orb.mesh.visible = false;
        hasShield = true;
        audio.playShieldPickup();
        showGimmickBanner('🛡️ 梨シールド装備！障害物を1回ガード', 'shield', 2.3);
      }
    }

    // 3. 赤い障害物ブロックとの高精度 Sphere-vs-OBB 当たり判定（シールド装備時は粉砕して生還！）
    for (const obs of course.getActiveObstacles()) {
      if (!obs.active) continue;
      const dz = ballZ - obs.zCenter;
      const halfD = obs.depth * 0.5;
      if (Math.abs(dz) > halfD + BALL_RADIUS) continue;

      const parentSeg: CourseSegment | undefined = course
        .getActiveSegments()
        .find((s) => s.active && s.id === obs.segmentId);
      if (!parentSeg) continue;

      // 障害物中心からの相対ベクトルをセグメントのバンク角で逆回転しローカルAABB判定
      const dxWorld = ballX - obs.mesh.position.x;
      const dyWorld = ballY - obs.mesh.position.y;
      const cosR = Math.cos(-parentSeg.rollAngle);
      const sinR = Math.sin(-parentSeg.rollAngle);
      const localDx = dxWorld * cosR - dyWorld * sinR;
      const localDy = dxWorld * sinR + dyWorld * cosR;

      const halfW = obs.width * 0.5;
      const halfH = obs.height * 0.5;

      const closestX = Math.max(-halfW, Math.min(halfW, localDx));
      const closestY = Math.max(-halfH, Math.min(halfH, localDy));
      const closestZ = Math.max(-halfD, Math.min(halfD, dz));

      const distSq =
        (localDx - closestX) ** 2 +
        (localDy - closestY) ** 2 +
        (dz - closestZ) ** 2;

      const hitRadius = BALL_RADIUS * 0.84;
      if (distSq < hitRadius * hitRadius) {
        if (shieldInvulnTimer > 0) {
          course.shatterObstacle(obs);
          continue;
        }
        if (hasShield) {
          hasShield = false;
          shieldInvulnTimer = 0.45;
          shieldsBlockedInRun++;
          course.shatterObstacle(obs);
          audio.playShieldBreak();
          showGimmickBanner('💥 シールド防御！障害物を粉砕！', 'break', 2.1);
          continue;
        }
        triggerGameOver();
        return;
      }
    }

    // 4. 奈落落下判定
    if (foundNearbySeg && ballY < lowestNearbySurfaceY - 11.5) {
      triggerGameOver();
      return;
    }
    if (!foundNearbySeg && ballY < -5000) {
      triggerGameOver();
      return;
    }

    // スコア更新＆100mごとのマイルストーン効果音＆通常モード韋駄天ラップ自動計測
    const currentDist = Math.max(0, -ballZ);
    if (currentDist > maxDistanceMeters) {
      maxDistanceMeters = currentDist;
      if (maxDistanceMeters >= nextMilestoneMeters) {
        nextMilestoneMeters += 100;
        audio.playMilestone();
      }
      const curMs = Math.round(activePlaySec * 1000);
      if (split1000Ms === 0 && maxDistanceMeters >= 1000) {
        split1000Ms = curMs;
        if (currentMode === 'normal') {
          const hit = curMs <= 34800;
          showGimmickBanner(
            `💨 1,000m通過 ${formatPlayDurationMs(curMs)}${hit ? '（韋駄天・初段達成ペース！）' : ''}`,
            hit ? 'break' : 'shield',
            2.4,
          );
        }
      }
      if (split2000Ms === 0 && maxDistanceMeters >= 2000) {
        split2000Ms = curMs;
        if (currentMode === 'normal') {
          const hit = curMs <= 59000;
          showGimmickBanner(
            `⚡ 2,000m通過 ${formatPlayDurationMs(curMs)}${hit ? '（韋駄天・中伝達成ペース！）' : ''}`,
            hit ? 'break' : 'shield',
            2.4,
          );
        }
      }
      if (split5000Ms === 0 && maxDistanceMeters >= 5000) {
        split5000Ms = curMs;
        if (currentMode === 'normal') {
          const hit = curMs <= 131500;
          showGimmickBanner(
            `☄️ 5,000m通過 ${formatPlayDurationMs(curMs)}${hit ? '（韋駄天・免許皆伝ペース！）' : ''}`,
            hit ? 'break' : 'shield',
            2.6,
          );
        }
      }
      if (split10000Ms === 0 && maxDistanceMeters >= 10000) {
        split10000Ms = curMs;
        if (currentMode === 'normal') {
          const hit = curMs <= 252000;
          showGimmickBanner(
            `🌠 10,000m通過 ${formatPlayDurationMs(curMs)}${hit ? '（韋駄天・神速達成！）' : ''}`,
            hit ? 'break' : 'shield',
            2.8,
          );
        }
      }
      if (split20000Ms === 0 && maxDistanceMeters >= 20000) {
        split20000Ms = curMs;
        if (currentMode === 'normal') {
          const hit = curMs <= 494000;
          showGimmickBanner(
            `👑 20,000m通過 ${formatPlayDurationMs(curMs)}${hit ? '（韋駄天覇王 達成！）' : ''}`,
            hit ? 'break' : 'shield',
            3.0,
          );
        }
      }
    }

    if (activePlaySec > 3.5) {
      touchHintEl.style.opacity = '0.22';
    }
  }

  function updateCameraAndHud(dt: number): void {
    ballGroup.position.set(ballX, ballY, ballZ);

    // 🛡️ シールドドーム追従・回転＆無敵点滅表示
    if (hasShield || shieldInvulnTimer > 0) {
      shieldDomeGroup.visible =
        hasShield || Math.floor(simTimeSec * 22) % 2 === 0;
      shieldDomeGroup.position.set(ballX, ballY, ballZ);
      shieldDomeGroup.rotation.y = simTimeSec * 2.4;
      shieldDomeGroup.rotation.z = Math.sin(simTimeSec * 2.0) * 0.25;
    } else {
      shieldDomeGroup.visible = false;
    }

    // ❄️ アイス減速中の視覚フィードバック（背景＆HUDバッジ）
    if (iceSlowTimer > 0) {
      renderer.setClearColor(0x04121b, 1);
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.setHex(0x04121b);
      }
      iceBadgeEl.classList.remove('hidden');
      iceBadgeEl.textContent = `❄️ 減速中 ${iceSlowTimer.toFixed(1)}s`;
    } else {
      renderer.setClearColor(0x040906, 1);
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.setHex(0x040906);
      }
      iceBadgeEl.classList.add('hidden');
    }

    if (hasShield) {
      shieldBadgeEl.classList.remove('hidden');
    } else {
      shieldBadgeEl.classList.add('hidden');
    }

    // レインボースキン＆走行トレイル更新
    if (isRainbowSkin) {
      const hue = (simTimeSec * 0.45) % 1;
      ballCoreMat.color.setHSL(hue, 0.85, 0.58);
      ballWireMat.color.setHSL((hue + 0.35) % 1, 0.95, 0.82);
    }
    if (isRainbowTrail) {
      trailMat.color.setHSL((simTimeSec * 0.6) % 1, 0.9, 0.62);
    }

    if (playState === 'playing') {
      trailSpawnTimer += dt;
      if (trailSpawnTimer >= 0.028) {
        trailSpawnTimer = 0;
        const slot = trailNodes[trailCursor];
        trailCursor = (trailCursor + 1) % TRAIL_COUNT;
        slot.life = 1.0;
        slot.mesh.visible = true;
        slot.mesh.position.set(ballX, ballY - BALL_RADIUS * 0.25, ballZ + BALL_RADIUS * 0.7);
        slot.mesh.scale.setScalar(1);
      }
    }
    for (const tn of trailNodes) {
      if (tn.life > 0) {
        tn.life = Math.max(0, tn.life - dt * 3.4);
        tn.mesh.scale.setScalar(Math.max(0.05, tn.life));
        if (tn.life <= 0.02) tn.mesh.visible = false;
      }
    }

    // 酔いにくい固定視線角・固定FOVの平行追従カメラ
    // ・FOVを64°固定にして加減速やアイス減速時のズーム伸縮酔いを完全排除
    // ・視線方向ベクトルを常に一定 (0, -4.7, -21.2) に固定し、上下左右の首振り・ねじれをゼロにする
    const dzMoved = Math.max(0, prevCamBallZ - ballZ);
    prevCamBallZ = ballZ;
    // 下り坂の基準勾配分だけ先に平行移動させることで、高速走行時でもY追従遅れが一切発生しない
    camSmoothY -= dzMoved * 0.21;

    const targetCamX = ballX;
    const targetCamY = ballY + 3.8;

    camSmoothX += (targetCamX - camSmoothX) * (1 - Math.exp(-15 * dt));
    // ジャンプ上昇は穏やかに吸収し、下降・着地も滑らかに追従してガクつきを防ぐ
    const yFollowRate = targetCamY > camSmoothY ? 4.5 : 7.5;
    camSmoothY += (targetCamY - camSmoothY) * (1 - Math.exp(-yFollowRate * dt));

    camera.position.set(camSmoothX, camSmoothY, ballZ + 7.2);
    camera.lookAt(camSmoothX, camSmoothY - 4.7, ballZ - 14.0);

    const shownScore = Math.floor(maxDistanceMeters);
    scoreValueEl.textContent = `${shownScore}m`;
    timeValueEl.textContent = `⏱ ${formatLiveTimerSec(activePlaySec)}`;
    speedValueEl.textContent = `SPD ${Math.round(vz)}`;

    // タッチ操作ガイドのリアルタイム点灯フィードバック
    const curSteer = getSteerAxis();
    leftTouchGuideEl.style.borderColor =
      curSteer < -0.1 ? 'rgba(232, 255, 174, 0.95)' : 'rgba(133, 200, 80, 0.4)';
    leftTouchGuideEl.style.transform = curSteer < -0.1 ? 'scale(1.04)' : 'scale(1)';
    rightTouchGuideEl.style.borderColor =
      curSteer > 0.1 ? 'rgba(232, 255, 174, 0.95)' : 'rgba(133, 200, 80, 0.4)';
    rightTouchGuideEl.style.transform = curSteer > 0.1 ? 'scale(1.04)' : 'scale(1)';
  }

  function buildModeSelectorRow(onSwitched: () => void): HTMLElement {
    const makeBtn = (mode: SlopeMode, title: string, sub: string) => {
      const active = currentMode === mode;
      const btn = el('button', {
        className: active
          ? mode === 'assist'
            ? 'flex-1 rounded-xl bg-[#0D384F] border-2 border-[#38BDF8] px-2.5 py-2 text-left transition'
            : 'flex-1 rounded-xl bg-[#184428] border-2 border-[#85C850] px-2.5 py-2 text-left transition'
          : 'flex-1 rounded-xl bg-[#09150E] border border-[#244931] hover:border-[#5DA63E] px-2.5 py-2 text-left transition opacity-80',
        attrs: { type: 'button' },
        children: [
          el('p', {
            className: 'text-xs font-black text-[#F2FFE9]',
            text: title,
          }),
          el('p', {
            className: 'text-[10px] font-bold text-[#9BD9A8] mt-0.5',
            text: sub,
          }),
          el('p', {
            className: 'text-[10px] font-black text-[#F4C95D] tabular-nums mt-0.5',
            text:
              bestScores[mode] > 0
                ? `個人ベスト ${bestScores[mode]}m${playCounts[mode] > 0 ? `（${playCounts[mode]}回）` : ''}`
                : '個人ベスト 未記録',
          }),
        ],
      });
      btn.addEventListener('click', () => {
        if (currentMode === mode) return;
        currentMode = mode;
        syncModeHud();
        onSwitched();
      });
      return btn;
    };

    return el('div', {
      className: 'grid grid-cols-2 gap-2',
      children: [
        makeBtn('normal', '⚡ 韋駄天モード', '従来ギミックのみ・速さ勝負'),
        makeBtn('assist', '🛡️ 修行モード', 'シールド＆減速あり・耐久勝負'),
      ],
    });
  }

  // オーバーレイUI群（Start / Pause / GameOver / FatalError）
  function renderReadyOverlay(): void {
    clearChildren(overlayHost);
    const startBtn = el('button', {
      className: 'arcade-play-btn text-base py-3',
      text: `▶ ${currentMode === 'assist' ? '修行モード' : '韋駄天モード'}でスタート（Space）`,
      attrs: { type: 'button' },
    });
    startBtn.addEventListener('click', startRun);

    const lobbyBtn = el('button', {
      className: 'arcade-rank-btn',
      text: '← 梨Arcade ロビーへ戻る',
      attrs: { type: 'button' },
    });
    lobbyBtn.addEventListener('click', () => ctx.onExitToLobby());

    const isAssist = currentMode === 'assist';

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
                text: 'ORIGINAL 3D BALL RUNNER',
              }),
              el('h2', {
                className: 'text-2xl font-black arcade-neon-sign',
                text: 'タマコロ',
              }),
              buildModeSelectorRow(renderReadyOverlay),
              el('div', {
                className:
                  'rounded-xl bg-[#0B1E14] border border-[#2C5B3D] p-2.5 text-left text-[11px] font-bold text-[#DCFCE7] flex flex-col gap-1',
                children: isAssist
                  ? [
                      el('p', { text: '🟡 JUMPパッド: 大ジャンプ ／ 🟢 SPEEDパッド: 加速' }),
                      el('p', {
                        className: 'text-[#6EE7B7]',
                        text: '🛡️ 梨シールドオーブ（修行限定）: 障害物を1回ガード！',
                      }),
                      el('p', {
                        className: 'text-[#7DD3FC]',
                        text: '❄️ SLOWアイスマット（修行限定）: 3秒間減速で安全走行！',
                      }),
                    ]
                  : [
                      el('p', { text: '🟡 JUMPパッド: 大ジャンプでギャップを飛び越える' }),
                      el('p', { text: '🟢 SPEEDパッド: 一気に加速してスピードアップ' }),
                      el('p', {
                        className: 'text-[#FDE68A]',
                        text: '※韋駄天モードは従来ギミックのみで距離＆速さ（ラップタイム）を競います！',
                      }),
                    ],
              }),
              el('div', {
                className:
                  'rounded-xl bg-[#07120C] border border-[#244931] p-2.5 text-left text-xs font-bold text-[#AEE0BB] flex flex-col gap-1',
                children: [
                  el('p', {
                    text: '💻 PC: ← → / A・D キー または 左右クリック（Pで一時停止）',
                  }),
                  el('p', {
                    text: '📱 スマホ: 画面の左半分 / 右半分をタッチ（右上で感度変更可）',
                  }),
                  el('p', {
                    className: 'text-[#F4C95D] mt-0.5 tabular-nums',
                    text: `🏆 個人記録: 韋駄天 ${bestScores.normal}m ／ 修行 ${bestScores.assist}m ｜ Arcade Lv.${arcadeLevel}`,
                  }),
                ],
              }),
              startBtn,
              lobbyBtn,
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
      text: '▶ ゲームを再開する',
      attrs: { type: 'button' },
    });
    resumeBtn.addEventListener('click', resumeGame);

    const retryBtn = el('button', {
      className: 'arcade-rank-btn',
      text: '↻ 最初からやり直す',
      attrs: { type: 'button' },
    });
    retryBtn.addEventListener('click', startRun);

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
                text: '⏸ PAUSED（一時停止中）',
              }),
              el('p', {
                className: 'text-xs font-bold text-[#B3DAC0] tabular-nums',
                text: `現在距離: ${Math.floor(maxDistanceMeters)}m ｜ 試合時間: ${formatPlayDurationMs(Math.round(activePlaySec * 1000)) || '0.00秒'}`,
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

  function renderGameOverOverlay(
    finalScore: number,
    finalDurationMs: number,
    finalMaxSpeed: number,
  ): void {
    clearChildren(overlayHost);

    const finishedMode = currentMode;
    const finishedGameId = getActiveGameId(finishedMode);
    const runShields = shieldsBlockedInRun;
    const runIce = iceUsedInRun;
    const runSplits = {
      split1000Ms,
      split2000Ms,
      split5000Ms,
      split10000Ms,
      split20000Ms,
    };

    const statusBox = el('div', {
      className:
        'rounded-xl bg-[#07120C] border border-[#285237] p-3 text-xs font-bold text-[#CBEAD3] flex flex-col gap-1',
      children: [el('p', { text: '記録を確認しています...' })],
    });

    const normalRecordPill = el('div', {
      className:
        finishedMode === 'normal'
          ? 'rounded-lg bg-[#143622] border border-[#85C850] px-2.5 py-1.5 text-center'
          : 'rounded-lg bg-[#0A1810] border border-[#244931] px-2.5 py-1.5 text-center',
    });
    const assistRecordPill = el('div', {
      className:
        finishedMode === 'assist'
          ? 'rounded-lg bg-[#0B3044] border border-[#38BDF8] px-2.5 py-1.5 text-center'
          : 'rounded-lg bg-[#0A1810] border border-[#244931] px-2.5 py-1.5 text-center',
    });
    const renderModeRecordsStrip = () => {
      clearChildren(normalRecordPill);
      normalRecordPill.appendChild(
        el('p', {
          className: 'text-[10px] font-bold text-[#FDE68A]',
          text: '⚡ 韋駄天 個人記録',
        }),
      );
      normalRecordPill.appendChild(
        el('p', {
          className: 'text-sm font-black text-[#F4C95D] tabular-nums',
          text: bestScores.normal > 0 ? `${bestScores.normal}m` : '未記録',
        }),
      );
      if (bestScores.normal > 0 && bestDurations.normal > 0) {
        normalRecordPill.appendChild(
          el('p', {
            className: 'text-[10px] font-bold text-[#9BD9A8] tabular-nums',
            text: `⏱ ${formatPlayDurationMs(bestDurations.normal)}`,
          }),
        );
      }

      clearChildren(assistRecordPill);
      assistRecordPill.appendChild(
        el('p', {
          className: 'text-[10px] font-bold text-[#BAE6FD]',
          text: '🛡️ 修行 個人記録',
        }),
      );
      assistRecordPill.appendChild(
        el('p', {
          className: 'text-sm font-black text-[#F4C95D] tabular-nums',
          text: bestScores.assist > 0 ? `${bestScores.assist}m` : '未記録',
        }),
      );
      if (bestScores.assist > 0 && bestDurations.assist > 0) {
        assistRecordPill.appendChild(
          el('p', {
            className: 'text-[10px] font-bold text-[#BAE6FD] tabular-nums',
            text: `⏱ ${formatPlayDurationMs(bestDurations.assist)}`,
          }),
        );
      }
    };
    renderModeRecordsStrip();

    const modeRecordsRow = el('div', {
      className: 'grid grid-cols-2 gap-2',
      children: [normalRecordPill, assistRecordPill],
    });

    const retryBtn = el('button', {
      className: 'arcade-play-btn text-base py-3',
      text: '↻ もう一度プレイ（Space / Enter）',
      attrs: { type: 'button' },
    });
    retryBtn.addEventListener('click', startRun);

    const switchModeBtn = el('button', {
      className: 'arcade-rank-btn',
      text:
        finishedMode === 'assist'
          ? '⚡ 韋駄天モードへ切り替える'
          : '🛡️ 修行モードへ切り替える',
      attrs: { type: 'button' },
    });
    switchModeBtn.addEventListener('click', () => {
      currentMode = finishedMode === 'assist' ? 'normal' : 'assist';
      syncModeHud();
      playState = 'ready';
      resetPhysicsForRun();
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
                className:
                  'self-center rounded-full bg-[#3A1016] border border-[#FF6B7A] px-3 py-0.5 text-[11px] font-black text-[#FFB3BC]',
                text: `GAME OVER — ${finishedMode === 'assist' ? '🛡️ 修行モード' : '⚡ 韋駄天モード'}`,
              }),
              el('div', {
                className: 'flex flex-col gap-0.5',
                children: [
                  el('span', {
                    className: 'text-xs font-bold text-[#9CC7A8]',
                    text: '到達距離スコア',
                  }),
                  el('p', {
                    className: 'text-4xl font-black text-[#E8FFAE] tabular-nums',
                    text: `${finalScore}m`,
                  }),
                  el('p', {
                    className: 'text-xs font-extrabold text-[#BAE6FD] tabular-nums mt-0.5',
                    text: `⏱ 試合時間: ${formatPlayDurationMs(finalDurationMs) || '0.00秒'}`,
                  }),
                ],
              }),
              modeRecordsRow,
              statusBox,
              retryBtn,
              switchModeBtn,
              lobbyBtn,
            ],
          }),
        ],
      }),
    );

    void handleScoreSubmission(
      finishedMode,
      finishedGameId,
      finalScore,
      finalDurationMs,
      finalMaxSpeed,
      runShields,
      runIce,
      runSplits,
      statusBox,
      renderModeRecordsStrip,
    );
  }

  async function handleScoreSubmission(
    submittedMode: SlopeMode,
    submittedGameId: string,
    finalScore: number,
    finalDurationMs: number,
    finalMaxSpeed: number,
    runShieldsBlocked: number,
    runIceUsed: number,
    runSplits: {
      split1000Ms: number;
      split2000Ms: number;
      split5000Ms: number;
      split10000Ms: number;
      split20000Ms: number;
    },
    statusBox: HTMLElement,
    onRecordsUiRefresh: () => void,
  ): Promise<void> {
    const minValid = ARCADE_CONFIG.games[submittedGameId]?.minValidScore ?? 10;
    const modeBest = bestScores[submittedMode];
    const modeLabel = getShortModeLabel(submittedMode);

    // 節約ルール1: 10m未満 または 0.85秒未満の序盤即落下は送信スキップし、未消費セッションを次回へ温存
    if (finalScore < minValid || finalDurationMs < 850) {
      clearChildren(statusBox);
      statusBox.appendChild(
        el('p', {
          className: 'text-[#A8CFB3]',
          text: `${minValid}m 未満のため記録送信をスキップしました（すぐリトライできます）。`,
        }),
      );
      return;
    }

    // 節約ルール2: 自己ベスト未更新（同距離の最速タイム更新もなし）かつ 本日のArcade XP上限に到達済み かつ 特殊実績条件も未該当時のみスキップ
    const prevBestDuration = bestDurations[submittedMode];
    const isFasterTie =
      finalScore === modeBest &&
      modeBest > 0 &&
      (prevBestDuration <= 0 || finalDurationMs < prevBestDuration);
    const mayUnlockGimmick =
      submittedMode === 'assist' &&
      ((runShieldsBlocked >= 15 && runIceUsed >= 15) || finalDurationMs >= 3600000);
    const mayUnlockSpeedrun =
      submittedMode === 'normal' &&
      ((runSplits.split1000Ms > 0 && runSplits.split1000Ms <= 34800) ||
        (runSplits.split2000Ms > 0 && runSplits.split2000Ms <= 59000) ||
        (runSplits.split5000Ms > 0 && runSplits.split5000Ms <= 131500) ||
        (runSplits.split10000Ms > 0 && runSplits.split10000Ms <= 252000) ||
        (runSplits.split20000Ms > 0 && runSplits.split20000Ms <= 494000));
    if (
      finalScore <= modeBest &&
      !isFasterTie &&
      dailyXpEarned >= dailyXpLimit &&
      !mayUnlockGimmick &&
      !mayUnlockSpeedrun
    ) {
      clearChildren(statusBox);
      statusBox.appendChild(
        el('p', {
          className: 'text-[#A8CFB3]',
          text: `本日の獲得XP上限（${dailyXpLimit}pt）到達済み＆自己ベスト（${modeBest}m）未更新のため通信を省略しました。`,
        }),
      );
      return;
    }

    clearChildren(statusBox);
    statusBox.appendChild(
      el('p', { className: 'text-[#C7F99B]', text: 'サーバーへスコアを送信しています...' }),
    );

    const session = await ensurePlaySession(submittedGameId, true);
    if (destroyed) return;

    if (!session) {
      clearChildren(statusBox);
      statusBox.appendChild(
        el('p', {
          className: 'text-[#FFD599]',
          text: 'プレイセッションの発行に失敗したため記録を保存できませんでした。下のボタンから再送信できます。',
        }),
      );
      const retrySendBtn = el('button', {
        className:
          'nashi-btn-transition min-h-[40px] mt-1.5 rounded-xl bg-[#2E723C] hover:bg-[#3A8C4A] text-white px-3.5 py-1.5 text-xs font-black',
        text: '↻ 記録を再送信する',
        attrs: { type: 'button' },
      });
      retrySendBtn.addEventListener('click', () => {
        void handleScoreSubmission(
          submittedMode,
          submittedGameId,
          finalScore,
          finalDurationMs,
          finalMaxSpeed,
          runShieldsBlocked,
          runIceUsed,
          runSplits,
          statusBox,
          onRecordsUiRefresh,
        );
      });
      statusBox.appendChild(retrySendBtn);
      return;
    }

    // 5秒レート制限に引っかからないよう直前送信から5.2秒未満なら残り時間だけ待機
    const sinceLastSubmit = Date.now() - lastSubmitCompletedMs;
    if (lastSubmitCompletedMs > 0 && sinceLastSubmit < 5200) {
      await new Promise((r) => window.setTimeout(r, 5200 - sinceLastSubmit));
      if (destroyed) return;
    }

    try {
      const response = await submitArcadeScore({
        gameId: submittedGameId,
        sessionId: session.session_id,
        score: finalScore,
        durationMs: finalDurationMs,
        metrics: {
          maxSpeed: finalMaxSpeed,
          shieldsBlocked: runShieldsBlocked,
          iceUsed: runIceUsed,
          split1000Ms: runSplits.split1000Ms,
          split2000Ms: runSplits.split2000Ms,
          split5000Ms: runSplits.split5000Ms,
          split10000Ms: runSplits.split10000Ms,
          split20000Ms: runSplits.split20000Ms,
        },
      });
      // サーバー受理後にのみ消費済みキャッシュを破棄（通信失敗時の再送信を可能にする）
      cachedSessions.delete(submittedGameId);
      lastSubmitCompletedMs = Date.now();
      if (destroyed) return;

      const res: ArcadeSubmitResult = response.result;
      const wasSameDistanceFaster = res.is_new_best && modeBest > 0 && finalScore === modeBest;
      bestScores[submittedMode] = res.best_score;
      if (res.is_new_best) {
        bestDurations[submittedMode] = finalDurationMs;
      }
      playCounts[submittedMode] = (playCounts[submittedMode] ?? 0) + 1;
      arcadeLevel = res.new_level;
      arcadeXp = res.arcade_xp;
      dailyXpEarned = res.daily_xp_earned;

      if (response.dashboard) {
        const mb = response.dashboard.my_bests;
        if (mb?.[GAME_ID_NORMAL]) {
          bestScores.normal = mb[GAME_ID_NORMAL].best_score;
          bestDurations.normal = mb[GAME_ID_NORMAL].best_duration_ms ?? bestDurations.normal;
          playCounts.normal = mb[GAME_ID_NORMAL].play_count;
        }
        if (mb?.[GAME_ID_ASSIST]) {
          bestScores.assist = mb[GAME_ID_ASSIST].best_score;
          bestDurations.assist = mb[GAME_ID_ASSIST].best_duration_ms ?? bestDurations.assist;
          playCounts.assist = mb[GAME_ID_ASSIST].play_count;
        }
        ctx.onDashboardUpdated(response.dashboard);
      } else {
        ctx.onBestOrXpUpdated({
          gameId: submittedGameId,
          bestScore: res.best_score,
          bestDurationMs: bestDurations[submittedMode],
          arcadeLevel,
          arcadeXp,
          dailyXpEarned,
        });
      }

      syncModeHud();
      onRecordsUiRefresh();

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
      if (res.is_new_best) {
        statusBox.appendChild(
          el('p', {
            className: 'text-sm font-black text-[#F4C95D]',
            text: wasSameDistanceFaster
              ? `🎉 NEW RECORD！ ${modeLabel} 同距離 ${res.best_score}m の最速試合時間（${formatPlayDurationMs(finalDurationMs)}）を更新！`
              : `🎉 NEW RECORD！ ${modeLabel} 自己ベスト ${res.best_score}m（${formatPlayDurationMs(finalDurationMs)}）を達成！`,
          }),
        );
      } else {
        const bestDurStr =
          bestDurations[submittedMode] > 0
            ? `（試合時間 ${formatPlayDurationMs(bestDurations[submittedMode])}）`
            : '';
        statusBox.appendChild(
          el('p', {
            className: 'text-[#B5DEC0]',
            text: `${modeLabel} 自己ベスト: ${res.best_score}m${bestDurStr}`,
          }),
        );
      }

      const bonusParts: string[] = [];
      if (res.first_play_bonus_xp > 0) {
        bonusParts.push(`初プレイ +${res.first_play_bonus_xp}pt`);
      }
      if (res.new_best_bonus_xp > 0) {
        bonusParts.push(`自己ベスト更新 +${res.new_best_bonus_xp}pt`);
      }
      const bonusSuffix = bonusParts.length > 0 ? `（${bonusParts.join(' / ')} 含む）` : '';

      statusBox.appendChild(
        el('p', {
          className: 'text-[#C7F99B]',
          text: res.daily_xp_capped && res.gained_xp === 0
            ? `本日の獲得XP上限（${res.daily_xp_limit}pt）に達しています`
            : `獲得 Arcade XP: +${res.gained_xp}pt ${bonusSuffix}`,
        }),
      );
      statusBox.appendChild(
        el('p', {
          className: 'text-[11px] text-[#8EC29B]',
          text: `現在 Arcade Lv.${res.new_level}（累計 ${res.arcade_xp}pt ｜ 本日 ${res.daily_xp_earned}/${res.daily_xp_limit}pt）`,
        }),
      );
      const unlockedBadges = renderInlineUnlockedAchievements(response.newly_unlocked_achievements);
      if (unlockedBadges) {
        statusBox.appendChild(unlockedBadges);
      }
    } catch (err) {
      if (destroyed) return;
      clearChildren(statusBox);

      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        const reauthBtn = el('button', {
          className: 'mt-1 rounded-lg bg-[#2E723C] text-white px-3 py-1.5 text-xs font-black',
          text: 'ログイン画面で確認する',
          attrs: { type: 'button' },
        });
        reauthBtn.addEventListener('click', () => ctx.onAuthError(err));

        statusBox.appendChild(
          el('p', {
            className: 'text-[#FFB8C0]',
            text: 'メンバー所属確認の有効期限が切れているためスコアを保存できませんでした。再ログインすると保存できるようになります。',
          }),
        );
        statusBox.appendChild(reauthBtn);
        return;
      }

      if (err instanceof ApiError && err.code === 'INVALID_OR_CONSUMED_SESSION') {
        cachedSessions.delete(submittedGameId);
      }

      const retrySendBtn = el('button', {
        className:
          'nashi-btn-transition min-h-[40px] mt-1.5 rounded-xl bg-[#2E723C] hover:bg-[#3A8C4A] text-white px-3.5 py-1.5 text-xs font-black',
        text: '↻ 記録を再送信する',
        attrs: { type: 'button' },
      });
      retrySendBtn.addEventListener('click', () => {
        void handleScoreSubmission(
          submittedMode,
          submittedGameId,
          finalScore,
          finalDurationMs,
          finalMaxSpeed,
          runShieldsBlocked,
          runIceUsed,
          runSplits,
          statusBox,
          onRecordsUiRefresh,
        );
      });

      statusBox.appendChild(
        el('p', {
          className: 'text-[#FFD599]',
          text: `通信エラーによりスコアを保存できませんでした${err instanceof ApiError && err.code ? `（${err.code}）` : ''}。下のボタンから再送信してください。`,
        }),
      );
      statusBox.appendChild(retrySendBtn);
    }
  }

  function renderFatalOverlay(message: string): void {
    clearChildren(overlayHost);
    const backBtn = el('button', {
      className: 'arcade-play-btn',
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
              el('h2', {
                className: 'text-lg font-black text-[#FFB3BC]',
                text: '3D描画を開始できません',
              }),
              el('p', {
                className: 'text-xs text-[#DCEFE0] leading-relaxed',
                text: message,
              }),
              backBtn,
            ],
          }),
        ],
      }),
    );
  }

  // イベントリスナー登録（離脱時にすべて解除）
  const onKeyDown = (e: KeyboardEvent) => {
    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
      return;
    }

    if (
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'Space'
    ) {
      e.preventDefault();
    }

    if (e.code === 'Space' || e.code === 'Enter') {
      if (playState === 'ready' || playState === 'gameover') {
        startRun();
        return;
      }
    }

    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (playState === 'playing') {
        pauseGame();
        return;
      }
      if (playState === 'paused' && e.code === 'KeyP') {
        resumeGame();
        return;
      }
    }

    if (playState === 'playing') {
      keysHeld.add(e.code);
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        lastKeySteerDir = -1;
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        lastKeySteerDir = 1;
      }
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    keysHeld.delete(e.code);
    const leftStill = keysHeld.has('ArrowLeft') || keysHeld.has('KeyA');
    const rightStill = keysHeld.has('ArrowRight') || keysHeld.has('KeyD');
    if (leftStill && !rightStill) {
      lastKeySteerDir = -1;
    } else if (rightStill && !leftStill) {
      lastKeySteerDir = 1;
    } else if (!leftStill && !rightStill) {
      lastKeySteerDir = 0;
    }
  };

  const resolvePointerSide = (clientX: number): 'left' | 'right' => {
    const rect = canvasWrap.getBoundingClientRect();
    return clientX < rect.left + rect.width * 0.5 ? 'left' : 'right';
  };

  const onPointerDown = (e: PointerEvent) => {
    if (playState !== 'playing') return;
    // マウスは左クリックのみ受け付け（右クリックや中クリックの誤爆を防止）
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    audio.unlock();
    activePointers.set(e.pointerId, {
      pointerType: e.pointerType,
      side: resolvePointerSide(e.clientX),
      seq: ++pointerSeqCounter,
    });
  };

  const onPointerMove = (e: PointerEvent) => {
    if (playState !== 'playing') return;
    const st = activePointers.get(e.pointerId);
    if (!st) return;

    // マウスボタンが画面外で離されていた場合は即座に解除（押しっぱなしスタック完全防止）
    if (st.pointerType === 'mouse' && (e.buttons & 1) === 0) {
      activePointers.delete(e.pointerId);
      return;
    }

    const nextSide = resolvePointerSide(e.clientX);
    if (nextSide !== st.side) {
      st.side = nextSide;
      st.seq = ++pointerSeqCounter;
    }
  };

  const onPointerEnd = (e: PointerEvent) => {
    activePointers.delete(e.pointerId);
  };

  const onContextMenu = (e: Event) => {
    e.preventDefault();
  };

  const onVisibilityChange = () => {
    if (document.visibilityState !== 'visible') {
      clearInputs();
      if (playState === 'playing') {
        pauseGame();
      }
    }
  };

  const onWindowBlur = () => {
    clearInputs();
  };

  const onWebglContextLost = (e: Event) => {
    e.preventDefault();
    clearInputs();
    playState = 'fatal_error';
    renderFatalOverlay(
      '端末のグラフィックスメモリ保護により WebGL コンテキストが切断されました。ロビーへ戻ってから再度起動してください。',
    );
  };

  window.addEventListener('keydown', onKeyDown, { passive: false });
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('resize', syncViewportSize);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerup', onPointerEnd);
  window.addEventListener('pointercancel', onPointerEnd);
  document.addEventListener('visibilitychange', onVisibilityChange);

  canvasWrap.addEventListener('pointerdown', onPointerDown, { passive: false });
  stageEl.addEventListener('contextmenu', onContextMenu);
  renderer.domElement.addEventListener('webglcontextlost', onWebglContextLost);

  // 初期セットアップ＆メイン描画ループ
  syncViewportSize();
  resetPhysicsForRun();
  renderReadyOverlay();

  const animate = (nowMs: number) => {
    if (destroyed) return;
    rafId = window.requestAnimationFrame(animate);

    if (lastRafMs === 0) {
      lastRafMs = nowMs;
    }
    const rawDt = Math.max(0, (nowMs - lastRafMs) / 1000);
    lastRafMs = nowMs;
    const clampedDt = Math.min(MAX_FRAME_DT, rawDt);

    if (playState === 'playing') {
      accumulator += clampedDt;
      while (accumulator >= FIXED_DT && playState === 'playing') {
        stepPhysics(FIXED_DT);
        accumulator -= FIXED_DT;
      }
      updateCameraAndHud(clampedDt);

      const courseSnap = course.getSpectatorSnapshot(ballZ);
      watchBroadcaster.publishState(
        {
          kind: 'slope',
          playState,
          distanceMeters: Math.floor(maxDistanceMeters),
          speed: Math.round(vz),
          ballX: Math.round(ballX * 100) / 100,
          ballY: Math.round(ballY * 100) / 100,
          ballZ: Math.round(ballZ * 100) / 100,
          airY: Math.round(currentAirY * 100) / 100,
          hasShield,
          slowRemaining: Math.round(iceSlowTimer * 10) / 10,
          ballColor: skinReward?.coreColor || '#8fd14f',
          ...courseSnap,
        },
        {
          gameId: getActiveGameId(),
          gameTitle: getActiveModeTitle(),
          status: 'playing',
          scoreLabel: `${Math.floor(maxDistanceMeters)}m`,
          stageLabel: `⏱ ${formatLiveTimerSec(activePlaySec)} ｜ SPD ${Math.round(vz)}`,
        },
      );
    } else if (playState === 'paused') {
      const courseSnap = course.getSpectatorSnapshot(ballZ);
      watchBroadcaster.publishState(
        {
          kind: 'slope',
          playState,
          distanceMeters: Math.floor(maxDistanceMeters),
          speed: Math.round(vz),
          ballX: Math.round(ballX * 100) / 100,
          ballY: Math.round(ballY * 100) / 100,
          ballZ: Math.round(ballZ * 100) / 100,
          airY: Math.round(currentAirY * 100) / 100,
          hasShield,
          slowRemaining: Math.round(iceSlowTimer * 10) / 10,
          ballColor: skinReward?.coreColor || '#8fd14f',
          ...courseSnap,
        },
        {
          gameId: getActiveGameId(),
          gameTitle: getActiveModeTitle(),
          status: 'paused',
          scoreLabel: `${Math.floor(maxDistanceMeters)}m`,
          stageLabel: 'PAUSED',
        },
      );
    } else if (playState === 'ready') {
      // 待機画面でもボールをゆっくり自転させて3D感を演出
      ballGroup.rotation.y += clampedDt * 0.9;
    }

    if (playState !== 'fatal_error') {
      renderer.render(scene, camera);
    }
  };

  rafId = window.requestAnimationFrame(animate);

  return {
    unmount: () => {
      destroyed = true;
      watchBroadcaster.stop();
      reactionBar.destroy();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }

      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', syncViewportSize);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
      document.removeEventListener('visibilitychange', onVisibilityChange);

      canvasWrap.removeEventListener('pointerdown', onPointerDown);
      stageEl.removeEventListener('contextmenu', onContextMenu);
      renderer.domElement.removeEventListener('webglcontextlost', onWebglContextLost);

      audio.dispose();
      course.dispose();
      ballCoreGeo.dispose();
      ballCoreMat.dispose();
      ballWireGeo.dispose();
      ballWireMat.dispose();
      shieldDomeGeo.dispose();
      shieldDomeMat.dispose();
      shieldHaloGeo.dispose();
      shieldHaloMat.dispose();
      trailGeo.dispose();
      trailMat.dispose();
      scene.clear();
      renderer.dispose();

      clearChildren(ctx.container);
    },
  };
}
