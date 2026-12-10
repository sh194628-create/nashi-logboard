// src/config/gameConfig.ts
// shared/game-config.json を単一の真実の源（SSOT）として読み込む

import rawConfig from '../../shared/game-config.json';

export type SizeTier = 'sm' | 'md' | 'lg';
export type PostType = 'text' | 'image' | 'draw';

export interface StickyDeco {
  id: string;
  label: string;
  requiredLevel: number;
  bg: string;
  border: string;
  text: string;
  styleClass: string;
  pattern?: string;
}

export interface FrameDeco {
  id: string;
  label: string;
  requiredLevel: number;
  captionMode: 'inside' | 'attached';
  styleClass: string;
  frameBg?: string;
  frameBorder?: string;
  tapeColor?: string;
}

export interface PenDeco {
  id: string;
  label: string;
  requiredLevel: number;
  color: string;
  isGradient: boolean;
  gradientStops?: string[];
}

export const GAME_CONFIG = rawConfig as {
  appVersion: string;
  membershipTtlMinutes: number;
  signedUrlTtlSeconds: number;
  cooldownSeconds: number;
  dailyXpPostLimit: number;
  xpRewards: {
    text: number;
    image: number;
    draw: number;
    dailyFirstPostBonus: number;
  };
  levelThresholds: number[];
  levelOverflowStepXp: number;
  limits: {
    canvasSize: number;
    textMaxChars: number;
    twitterMaxChars: number;
    captionMaxChars: number;
    maxUploadBytes: number;
    maxGifBytes: number;
    minRotation: number;
    maxRotation: number;
    minCoord: number;
    maxCoord: number;
  };
  sizeSpecs: {
    text: Record<SizeTier, { label: string; fontSize: number; maxWidth: number; padding: number }>;
    media: Record<SizeTier, { label: string; width: number }>;
  };
  decorations: {
    sticky: StickyDeco[];
    frame: FrameDeco[];
    pen: PenDeco[];
  };
};
