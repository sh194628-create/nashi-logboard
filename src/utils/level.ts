import { GAME_CONFIG } from '../config/gameConfig';

export const MAX_LOGBOARD_LEVEL = 100;

export function getCurrentLevelFloor(level: number): number {
  const list = GAME_CONFIG.levelThresholds;
  if (level <= 1) return 0;
  const clamped = Math.min(level, list.length);
  return list[clamped - 1] ?? 0;
}

export function getNextLevelThreshold(level: number): number {
  const list = GAME_CONFIG.levelThresholds;
  if (level >= list.length) {
    return list[list.length - 1];
  }
  return list[level];
}

export function getLevelProgressPercent(level: number, totalXp: number): number {
  const list = GAME_CONFIG.levelThresholds;
  if (level >= list.length) return 100;
  const floor = getCurrentLevelFloor(level);
  const next = getNextLevelThreshold(level);
  if (next <= floor) return 100;
  return Math.min(100, Math.max(0, Math.round(((totalXp - floor) / (next - floor)) * 100)));
}
