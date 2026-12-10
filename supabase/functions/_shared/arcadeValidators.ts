// supabase/functions/_shared/arcadeValidators.ts
// game_id ごとに独立切り替え可能なスコア妥当性検証＆獲得基本XP計算モジュール
// 対応ゲーム:
// - slope_nashi: 『タマコロ』（高得点順）
// - nashipaku_score: 『ナシパク』スコアアタック（高得点順）
// - nashipaku_time: 『ナシパク』タイムアタック（短タイム順・ミリ秒）

import { ARCADE_CONFIG, type ArcadeGameServerConfig } from './arcadeConfig.ts';

export interface ScoreSubmissionPayload {
  gameId: string;
  score: number;
  durationMs: number;
  metrics: Record<string, unknown>;
}

export type ValidationResult =
  | {
      ok: true;
      config: ArcadeGameServerConfig;
      baseXp: number;
      safeMeta: Record<string, number>;
    }
  | {
      ok: false;
      code: string;
    };

type GameValidatorFn = (
  payload: ScoreSubmissionPayload,
  cfg: ArcadeGameServerConfig,
) => ValidationResult;

const validateTamakoro: GameValidatorFn = (payload, cfg) => {
  const { score, durationMs, metrics } = payload;

  if (score < cfg.minValidScore || score > cfg.maxScore) {
    return { ok: false, code: 'SCORE_OUT_OF_RANGE' };
  }
  if (durationMs < 800 || durationMs > cfg.maxDurationMs) {
    return { ok: false, code: 'DURATION_OUT_OF_RANGE' };
  }

  const maxSpeed = Number(metrics.maxSpeed ?? 0);
  const allowedSpeed = cfg.maxAllowedSpeed ?? 82;
  if (!Number.isFinite(maxSpeed) || maxSpeed < 0 || maxSpeed > allowedSpeed) {
    return { ok: false, code: 'INVALID_SPEED_METRIC' };
  }

  const perSec = cfg.maxTheoreticalScorePerSec ?? 50;
  const buf = cfg.theoreticalScoreBuffer ?? 30;
  const maxAllowedScore = Math.floor((durationMs / 1000) * perSec) + buf;

  if (score > maxAllowedScore) {
    return { ok: false, code: 'INVALID_SCORE_BOUNDS' };
  }

  const baseXp = Math.max(
    cfg.minPlayXp,
    Math.min(cfg.maxPlayXp, Math.floor(score / cfg.xpDivisor)),
  );

  const shieldsBlocked = Math.max(0, Math.min(500, Math.floor(Number(metrics.shieldsBlocked ?? 0) || 0)));
  const iceUsed = Math.max(0, Math.min(500, Math.floor(Number(metrics.iceUsed ?? 0) || 0)));

  // 韋駄天（区間ラップタイム）検証：到達距離内かつ理論最高速度（46.5m/s基準）を下回らない正当なタイムのみ受理
  const sanitizeSplit = (raw: unknown, distMeters: number, minPhysicalMs: number): number => {
    if (score < distMeters) return 0;
    const n = Math.floor(Number(raw ?? 0));
    if (!Number.isFinite(n) || n < minPhysicalMs || n > durationMs + 500) return 0;
    return n;
  };
  const split1000Ms = sanitizeSplit(metrics.split1000Ms, 1000, 29000);
  const split2000Ms = sanitizeSplit(metrics.split2000Ms, 2000, 51000);
  const split5000Ms = sanitizeSplit(metrics.split5000Ms, 5000, 116000);
  const split10000Ms = sanitizeSplit(metrics.split10000Ms, 10000, 224000);
  const split20000Ms = sanitizeSplit(metrics.split20000Ms, 20000, 440000);

  const safeMeta: Record<string, number> = {
    maxSpeed: Math.round(maxSpeed * 10) / 10,
    durationMs,
    shieldsBlocked,
    iceUsed,
  };
  if (split1000Ms > 0) safeMeta.split1000Ms = split1000Ms;
  if (split2000Ms > 0 && (split1000Ms === 0 || split2000Ms > split1000Ms)) {
    safeMeta.split2000Ms = split2000Ms;
  }
  if (split5000Ms > 0 && (split2000Ms === 0 || split5000Ms > split2000Ms)) {
    safeMeta.split5000Ms = split5000Ms;
  }
  if (split10000Ms > 0 && (split5000Ms === 0 || split10000Ms > split5000Ms)) {
    safeMeta.split10000Ms = split10000Ms;
  }
  if (split20000Ms > 0 && (split10000Ms === 0 || split20000Ms > split10000Ms)) {
    safeMeta.split20000Ms = split20000Ms;
  }

  return {
    ok: true,
    config: cfg,
    baseXp,
    safeMeta,
  };
};

const validateNashipakuScore: GameValidatorFn = (payload, cfg) => {
  const { score, durationMs, metrics } = payload;

  if (score < cfg.minValidScore || score > cfg.maxScore) {
    return { ok: false, code: 'SCORE_OUT_OF_RANGE' };
  }
  if (durationMs < 2000 || durationMs > cfg.maxDurationMs) {
    return { ok: false, code: 'DURATION_OUT_OF_RANGE' };
  }

  const stagesCleared = Number(metrics.stagesCleared ?? 0);
  const dotsEaten = Number(metrics.dotsEaten ?? 0);
  const ghostsEaten = Number(metrics.ghostsEaten ?? 0);
  const rawQuadChains = Math.floor(Number(metrics.quadChains ?? 0) || 0);
  const quadChains = Math.max(0, Math.min(Math.floor(ghostsEaten / 4), rawQuadChains));

  if (
    !Number.isInteger(stagesCleared) ||
    stagesCleared < 0 ||
    stagesCleared > 150 ||
    !Number.isInteger(dotsEaten) ||
    dotsEaten < 1 ||
    dotsEaten > 40000 ||
    !Number.isInteger(ghostsEaten) ||
    ghostsEaten < 0 ||
    ghostsEaten > 1000
  ) {
    return { ok: false, code: 'INVALID_NASHIPAKU_METRICS' };
  }

  // 1ステージ物理最短約10秒基準での到達可能最大ステージ＆理論上限スコア検証
  const maxPossibleStages = Math.floor(durationMs / 9500) + 1;
  if (stagesCleared > maxPossibleStages) {
    return { ok: false, code: 'IMPOSSIBLE_STAGE_COUNT' };
  }

  const stageBoundScore = maxPossibleStages * 24000 + 3000;
  const timeBoundScore = Math.floor((durationMs / 1000) * 1500) + 3000;
  if (score > Math.min(stageBoundScore, timeBoundScore)) {
    return { ok: false, code: 'INVALID_SCORE_BOUNDS' };
  }

  const baseXp = Math.max(
    cfg.minPlayXp,
    Math.min(cfg.maxPlayXp, Math.floor(score / cfg.xpDivisor)),
  );

  return {
    ok: true,
    config: cfg,
    baseXp,
    safeMeta: {
      stagesCleared,
      dotsEaten,
      ghostsEaten,
      quadChains,
      durationMs,
    },
  };
};

const validateNashipakuTime: GameValidatorFn = (payload, cfg) => {
  const { score, durationMs, metrics } = payload;

  // タイムアタックは score === クリアタイム(ms) であり、12.00秒未満は物理的に到達不可能
  if (score < cfg.minValidScore || score > cfg.maxScore) {
    return { ok: false, code: 'TIME_OUT_OF_RANGE' };
  }
  if (durationMs < cfg.minValidScore || durationMs > cfg.maxDurationMs) {
    return { ok: false, code: 'DURATION_OUT_OF_RANGE' };
  }
  if (Math.abs(score - durationMs) > 150) {
    return { ok: false, code: 'SCORE_DURATION_MISMATCH' };
  }

  const dotsEaten = Number(metrics.dotsEaten ?? 0);
  const totalDots = Number(metrics.totalDots ?? 0);
  if (
    !Number.isInteger(dotsEaten) ||
    !Number.isInteger(totalDots) ||
    totalDots < 100 ||
    dotsEaten < totalDots
  ) {
    return { ok: false, code: 'STAGE_NOT_FULLY_CLEARED' };
  }

  // 速いクリアほどボーナス基本XP（12pt〜35pt）
  let baseXp = 16;
  if (score <= 28000) baseXp = 35;
  else if (score <= 38000) baseXp = 28;
  else if (score <= 55000) baseXp = 22;

  const caughtCount =
    metrics.caughtCount === undefined
      ? -1
      : Math.max(0, Math.min(100, Math.floor(Number(metrics.caughtCount) || 0)));

  return {
    ok: true,
    config: cfg,
    baseXp: Math.max(cfg.minPlayXp, Math.min(cfg.maxPlayXp, baseXp)),
    safeMeta: {
      clearTimeMs: score,
      dotsEaten,
      ...(caughtCount >= 0 ? { caughtCount } : {}),
    },
  };
};

const GAME_VALIDATORS: Record<string, GameValidatorFn> = {
  slope_nashi: validateTamakoro,
  slope_nashi_assist: validateTamakoro,
  nashipaku_score: validateNashipakuScore,
  nashipaku_time: validateNashipakuTime,
};

export function validateGameScoreSubmission(payload: ScoreSubmissionPayload): ValidationResult {
  if (
    !Number.isInteger(payload.score) ||
    !Number.isInteger(payload.durationMs) ||
    payload.score < 0 ||
    payload.durationMs <= 0
  ) {
    return { ok: false, code: 'NON_INTEGER_OR_NEGATIVE_INPUT' };
  }

  const cfg = ARCADE_CONFIG.games[payload.gameId];
  const validator = GAME_VALIDATORS[payload.gameId];
  if (!cfg || !validator) {
    return { ok: false, code: 'UNKNOWN_GAME_ID' };
  }

  return validator(payload, cfg);
}
