// src/config/liveConfig.ts
// 梨Live 設定・レベル計算ヘルパー（shared/live-config.json を単一の真実の源とする）

import rawLiveConfig from '../../shared/live-config.json';

export interface LiveNameColorOption {
  id: string;
  label: string;
  requiredLevel: number;
  color: string;
  overlayColor: string;
}

export interface LiveFrameOption {
  id: string;
  label: string;
  requiredLevel: number;
  bg: string;
  border: string;
  accent: string;
}

export interface LiveBadgeOption {
  id: string;
  label: string;
  requiredLevel: number;
  symbol: string;
  tag: string;
}

export interface LiveCommentStyle {
  nameColorId?: string;
  frameId?: string;
  badgeId?: string;
}

export const LIVE_CONFIG = rawLiveConfig as {
  maxLevel: number;
  commentCooldownSeconds: number;
  xpCooldownSeconds: number;
  xpPerLiveComment: number;
  dailyFirstCommentBonusXp: number;
  dailyXpLimit: number;
  maxCommentChars: number;
  levelThresholds: number[];
  levelOverflowStepXp: number;
  nameColors: LiveNameColorOption[];
  frames: LiveFrameOption[];
  badges: LiveBadgeOption[];
};

export function getLiveLevelFloor(level: number): number {
  const thresholds = LIVE_CONFIG.levelThresholds;
  if (level <= 1) return 0;
  if (level <= thresholds.length) {
    return thresholds[level - 1];
  }
  const last = thresholds[thresholds.length - 1];
  return last + (level - thresholds.length) * LIVE_CONFIG.levelOverflowStepXp;
}

export function getLiveNextLevelThreshold(level: number): number {
  if (level >= LIVE_CONFIG.maxLevel) {
    return getLiveLevelFloor(LIVE_CONFIG.maxLevel);
  }
  return getLiveLevelFloor(level + 1);
}

export function getLiveLevelProgressPercent(level: number, totalXp: number): number {
  if (level >= LIVE_CONFIG.maxLevel) return 100;
  const floor = getLiveLevelFloor(level);
  const next = getLiveNextLevelThreshold(level);
  const span = Math.max(1, next - floor);
  return Math.min(100, Math.max(0, Math.round(((totalXp - floor) / span) * 100)));
}
