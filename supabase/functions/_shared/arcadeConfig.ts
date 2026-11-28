// supabase/functions/_shared/arcadeConfig.ts
// shared/arcade-config.json と完全同期すること（npm run check:config で自動検証）

export interface ArcadeGameServerConfig {
  gameId: string;
  title: string;
  scoreOrder: 'desc' | 'asc';
  scoreUnit: string;
  minValidScore: number;
  maxScore: number;
  maxDurationMs: number;
  maxTheoreticalScorePerSec: number;
  theoreticalScoreBuffer: number;
  maxAllowedSpeed: number;
  xpDivisor: number;
  minPlayXp: number;
  maxPlayXp: number;
}

export const ARCADE_CONFIG = {
  levelThresholds: [0, 50, 120, 220, 350, 520, 720, 960, 1240, 1560],
  levelOverflowStepXp: 350,
  dailyXpLimit: 300,
  dailyFirstPlayBonusXp: 15,
  newBestBonusXp: 15,
  submitCooldownSeconds: 5,
  sessionTtlMinutes: 30,
  clientSessionReuseMinutes: 25,
  games: {
    slope_nashi: {
      gameId: 'slope_nashi',
      title: 'Slope:梨 Edition',
      scoreOrder: 'desc',
      scoreUnit: 'm',
      minValidScore: 10,
      maxScore: 999999,
      maxDurationMs: 1800000,
      maxTheoreticalScorePerSec: 50,
      theoreticalScoreBuffer: 30,
      maxAllowedSpeed: 82,
      xpDivisor: 25,
      minPlayXp: 2,
      maxPlayXp: 40,
    },
  } as Record<string, ArcadeGameServerConfig>,
} as const;
