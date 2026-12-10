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
  darkBg: string;
  darkBorder: string;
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

function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-f]{6}$/i.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0.5;
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatioHex(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * 背景色に対して WCAG AA (4.5:1) 以上の視認性を必ず確保する文字色選択ヘルパー
 */
export function ensureReadableColor(bgHex: string, preferredHex: string, fallbackHex?: string): string {
  if (contrastRatioHex(preferredHex, bgHex) >= 4.5) {
    return preferredHex;
  }
  if (fallbackHex && contrastRatioHex(fallbackHex, bgHex) >= 4.5) {
    return fallbackHex;
  }
  return relativeLuminance(bgHex) < 0.35 ? '#F7F3EA' : '#231F18';
}
