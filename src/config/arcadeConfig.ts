// src/config/arcadeConfig.ts
// shared/arcade-config.json を単一の真実の源（SSOT）として読み込む

import rawArcadeConfig from '../../shared/arcade-config.json';

export interface ArcadeGameRuleConfig {
  gameId: string;
  title: string;
  scoreOrder: 'desc' | 'asc';
  scoreUnit: string;
  minValidScore: number;
  maxScore: number;
  maxDurationMs: number;
  maxTheoreticalScorePerSec?: number;
  theoreticalScoreBuffer?: number;
  maxAllowedSpeed?: number;
  xpDivisor: number;
  minPlayXp: number;
  maxPlayXp: number;
}

export const ARCADE_CONFIG = rawArcadeConfig as {
  levelThresholds: number[];
  levelOverflowStepXp: number;
  dailyXpLimit: number;
  dailyFirstPlayBonusXp: number;
  newBestBonusXp: number;
  submitCooldownSeconds: number;
  sessionTtlMinutes: number;
  clientSessionReuseMinutes: number;
  games: Record<string, ArcadeGameRuleConfig>;
};

export function getArcadeLevelFloor(level: number): number {
  const list = ARCADE_CONFIG.levelThresholds;
  if (level <= 1) return 0;
  if (level <= list.length) return list[level - 1];
  const base = list[list.length - 1];
  return base + (level - list.length) * ARCADE_CONFIG.levelOverflowStepXp;
}

export function getArcadeNextLevelThreshold(level: number): number {
  const list = ARCADE_CONFIG.levelThresholds;
  if (level < list.length) {
    return list[level];
  }
  const base = list[list.length - 1];
  return base + (level - list.length + 1) * ARCADE_CONFIG.levelOverflowStepXp;
}

export function getArcadeLevelProgressPercent(level: number, totalXp: number): number {
  const floor = getArcadeLevelFloor(level);
  const next = getArcadeNextLevelThreshold(level);
  if (next <= floor) return 100;
  return Math.min(100, Math.max(0, Math.round(((totalXp - floor) / (next - floor)) * 100)));
}
