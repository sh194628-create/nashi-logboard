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

  return {
    ok: true,
    config: cfg,
    baseXp,
    safeMeta: {
      maxSpeed: Math.round(maxSpeed * 10) / 10,
      durationMs,
      shieldsBlocked,
      iceUsed,
    },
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

  return {
    ok: true,
    config: cfg,
    baseXp: Math.max(cfg.minPlayXp, Math.min(cfg.maxPlayXp, baseXp)),
    safeMeta: {
      clearTimeMs: score,
      dotsEaten,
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
