import { GAME_CONFIG } from '../config/gameConfig';

export function getNextLevelThreshold(level: number): number {
  const list = GAME_CONFIG.levelThresholds;
  if (level < list.length) {
    return list[level];
  }
  const base = list[list.length - 1];
  return base + (level - list.length + 1) * GAME_CONFIG.levelOverflowStepXp;
}

export function getCurrentLevelFloor(level: number): number {
  const list = GAME_CONFIG.levelThresholds;
  if (level <= 1) return 0;
  if (level <= list.length) return list[level - 1];
  const base = list[list.length - 1];
  return base + (level - list.length) * GAME_CONFIG.levelOverflowStepXp;
}

export function getLevelProgressPercent(level: number, totalXp: number): number {
  const floor = getCurrentLevelFloor(level);
  const next = getNextLevelThreshold(level);
  if (next <= floor) return 100;
  return Math.min(100, Math.max(0, Math.round(((totalXp - floor) / (next - floor)) * 100)));
}
