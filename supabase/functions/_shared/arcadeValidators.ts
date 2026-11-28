// supabase/functions/_shared/arcadeValidators.ts
// game_id ごとに独立切り替え可能なスコア妥当性検証＆獲得基本XP計算モジュール
// 新しいミニゲームを追加する際は GAME_VALIDATORS に新しい game_id の検証関数を追加するだけで拡張可能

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

const validateSlopeNashi: GameValidatorFn = (payload, cfg) => {
  const { score, durationMs, metrics } = payload;

  if (score < cfg.minValidScore || score > cfg.maxScore) {
    return { ok: false, code: 'SCORE_OUT_OF_RANGE' };
  }
  if (durationMs < 800 || durationMs > cfg.maxDurationMs) {
    return { ok: false, code: 'DURATION_OUT_OF_RANGE' };
  }

  const maxSpeed = Number(metrics.maxSpeed ?? 0);
  if (!Number.isFinite(maxSpeed) || maxSpeed < 0 || maxSpeed > cfg.maxAllowedSpeed) {
    return { ok: false, code: 'INVALID_SPEED_METRIC' };
  }

  // 加速パッド込みの現実的な物理理論上限検証（正当な高スコアを弾かない安全マージン付き）
  const maxAllowedScore =
    Math.floor((durationMs / 1000) * cfg.maxTheoreticalScorePerSec) + cfg.theoreticalScoreBuffer;

  if (score > maxAllowedScore) {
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
      maxSpeed: Math.round(maxSpeed * 10) / 10,
      durationMs,
    },
  };
};

const GAME_VALIDATORS: Record<string, GameValidatorFn> = {
  slope_nashi: validateSlopeNashi,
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
