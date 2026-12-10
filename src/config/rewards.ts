// src/config/rewards.ts
// Lv.1〜100 全段階報酬マスター（LogBoard 100段階 ＋ Arcade 100段階 ＝ 計200種）＆着せ替えヘルパー

import rawRewardsConfig from '../../shared/rewards-config.json';

export type RewardTrack = 'logboard' | 'arcade';
export type RewardRarity = 'common' | 'rare' | 'epic' | 'legendary';
export type RewardCategory =
  | 'title'
  | 'avatar_frame'
  | 'name_style'
  | 'portal_theme'
  | 'sticky'
  | 'photo_frame'
  | 'pen'
  | 'tamakoro_skin'
  | 'tamakoro_trail'
  | 'nashipaku_skin'
  | 'nashipaku_maze'
  | 'icchi_card'
  | 'icchi_effect';

export interface RewardItem {
  id: string;
  track: RewardTrack;
  level: number;
  rarity: RewardRarity;
  category: RewardCategory;
  label: string;
  // 称号
  badgeText?: string;
  bg?: string;
  border?: string;
  text?: string;
  shiny?: boolean;
  animated?: boolean;
  // アイコン枠
  ringCss?: string;
  shadowCss?: string;
  crown?: boolean;
  // ネーム装飾
  colorCss?: string;
  darkColorCss?: string;
  isGradient?: boolean;
  gradientCss?: string;
  darkGradientCss?: string;
  // ポータルテーマ
  themeClass?: string;
  previewBg?: string;
  previewAccent?: string;
  previewIcon?: string;
  // 付箋・写真枠・ペン
  styleClass?: string;
  pattern?: string;
  captionMode?: 'inside' | 'attached';
  frameBg?: string;
  frameBorder?: string;
  tapeColor?: string;
  color?: string;
  gradientStops?: string[];
  // タマコロ
  coreColor?: string;
  emissiveColor?: string;
  wireColor?: string;
  trailColor?: string;
  secondaryColor?: string;
  rainbow?: boolean;
  // ナシパク
  bodyColor?: string;
  cheekColor?: string;
  accessory?: string;
  bgColor?: string;
  wallFill?: string;
  wallStroke?: string;
  dotColor?: string;
  powerColor?: string;
  // 終われまテン
  cardBg?: string;
  cardBorder?: string;
  headerBg?: string;
  headerText?: string;
  glow?: string;
  stampText?: string;
  confettiColors?: string[];
}

export interface EquippedCosmetics {
  titleId?: string;
  avatarFrameId?: string;
  nameStyleId?: string;
  portalThemeId?: string;
  tamakoroSkinId?: string;
  tamakoroTrailId?: string;
  nashipakuSkinId?: string;
  nashipakuMazeId?: string;
  icchiCardFrameId?: string;
  icchiEffectId?: string;
}

export type CosmeticSlotKey = keyof EquippedCosmetics;

export const REWARDS_CONFIG = rawRewardsConfig as {
  maxLevel: number;
  logboardLevelThresholds: number[];
  arcadeLevelThresholds: number[];
  rewards: RewardItem[];
};

const REWARD_BY_ID = new Map<string, RewardItem>(
  REWARDS_CONFIG.rewards.map((r) => [r.id, r]),
);

export const CATEGORY_LABELS: Record<RewardCategory, string> = {
  title: '称号バッジ',
  avatar_frame: 'アイコン枠',
  name_style: 'ネーム装飾',
  portal_theme: 'Portalテーマ',
  sticky: 'LogBoard 付箋',
  photo_frame: 'LogBoard 写真枠',
  pen: '手書きペン色',
  tamakoro_skin: 'タマコロ ボール',
  tamakoro_trail: 'タマコロ 軌跡',
  nashipaku_skin: 'ナシパク スキン',
  nashipaku_maze: 'ナシパク 迷路',
  icchi_card: '終われまテン 枠',
  icchi_effect: '終われまテン 演出',
};

export const CATEGORY_TO_SLOT: Partial<Record<RewardCategory, CosmeticSlotKey>> = {
  title: 'titleId',
  avatar_frame: 'avatarFrameId',
  name_style: 'nameStyleId',
  portal_theme: 'portalThemeId',
  tamakoro_skin: 'tamakoroSkinId',
  tamakoro_trail: 'tamakoroTrailId',
  nashipaku_skin: 'nashipakuSkinId',
  nashipaku_maze: 'nashipakuMazeId',
  icchi_card: 'icchiCardFrameId',
  icchi_effect: 'icchiEffectId',
};

const LOCAL_COSMETICS_CACHE_KEY = 'nashi_equipped_cosmetics_v1';

export function getRewardById(id: string | null | undefined): RewardItem | undefined {
  if (!id) return undefined;
  return REWARD_BY_ID.get(id);
}

export function isRewardUnlocked(
  item: RewardItem,
  logboardLevel: number,
  arcadeLevel: number,
): boolean {
  return item.track === 'logboard'
    ? logboardLevel >= item.level
    : arcadeLevel >= item.level;
}

export function getUnlockedRewardsCount(
  logboardLevel: number,
  arcadeLevel: number,
): { unlocked: number; total: number } {
  let unlocked = 0;
  for (const r of REWARDS_CONFIG.rewards) {
    if (isRewardUnlocked(r, logboardLevel, arcadeLevel)) unlocked++;
  }
  return { unlocked, total: REWARDS_CONFIG.rewards.length };
}

export function getNextRewardForTrack(
  track: RewardTrack,
  currentLevel: number,
): RewardItem | null {
  if (currentLevel >= REWARDS_CONFIG.maxLevel) return null;
  const nextLv = currentLevel + 1;
  return (
    REWARDS_CONFIG.rewards.find((r) => r.track === track && r.level === nextLv) ?? null
  );
}

export function getRewardsUnlockedBetween(
  track: RewardTrack,
  oldLevel: number,
  newLevel: number,
): RewardItem[] {
  if (newLevel <= oldLevel) return [];
  return REWARDS_CONFIG.rewards.filter(
    (r) => r.track === track && r.level > oldLevel && r.level <= newLevel,
  );
}

export function getOverallRankBadge(overallRank: number): {
  grade: string;
  colorClass: string;
} {
  if (overallRank >= 180) {
    return { grade: '👑 神話級・梨神マスター', colorClass: 'bg-amber-200 text-amber-950 border-amber-500' };
  }
  if (overallRank >= 120) {
    return { grade: '💎 ダイヤモンド梨ランク', colorClass: 'bg-sky-100 text-sky-900 border-sky-400' };
  }
  if (overallRank >= 70) {
    return { grade: '🌟 ゴールド梨ランク', colorClass: 'bg-yellow-100 text-yellow-900 border-yellow-400' };
  }
  if (overallRank >= 30) {
    return { grade: '🥈 シルバー梨ランク', colorClass: 'bg-slate-200 text-slate-900 border-slate-400' };
  }
  if (overallRank >= 10) {
    return { grade: '🥉 ブロンズ梨ランク', colorClass: 'bg-orange-100 text-orange-900 border-orange-300' };
  }
  return { grade: '🌱 フレッシュ梨ランク', colorClass: 'bg-nashi-100 text-nashi-800 border-nashi-300' };
}

export function getCachedCosmetics(): EquippedCosmetics {
  try {
    const raw = localStorage.getItem(LOCAL_COSMETICS_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as EquippedCosmetics;
    }
  } catch {
    // ignore
  }
  return {};
}

export function setCachedCosmetics(cosmetics: EquippedCosmetics): void {
  try {
    localStorage.setItem(LOCAL_COSMETICS_CACHE_KEY, JSON.stringify(cosmetics ?? {}));
  } catch {
    // ignore
  }
}
