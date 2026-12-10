// supabase/functions/_shared/arcadeConfig.ts
// shared/arcade-config.json から自動同期（直接編集せず shared/arcade-config.json を編集してください）

export interface ArcadeGameServerConfig {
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

export const ARCADE_CONFIG: {
  levelThresholds: number[];
  levelOverflowStepXp: number;
  dailyXpLimit: number;
  dailyFirstPlayBonusXp: number;
  newBestBonusXp: number;
  submitCooldownSeconds: number;
  sessionTtlMinutes: number;
  clientSessionReuseMinutes: number;
  games: Record<string, ArcadeGameServerConfig>;
} = {
  "levelThresholds": [
    0,
    50,
    120,
    220,
    350,
    520,
    720,
    960,
    1240,
    1560,
    1800,
    2040,
    2280,
    2520,
    2760,
    3000,
    3240,
    3480,
    3720,
    3960,
    4200,
    4440,
    4680,
    4920,
    5160,
    5460,
    5760,
    6060,
    6360,
    6660,
    6960,
    7260,
    7560,
    7860,
    8160,
    8460,
    8760,
    9060,
    9360,
    9660,
    9960,
    10260,
    10560,
    10860,
    11160,
    11460,
    11760,
    12060,
    12360,
    12660,
    13020,
    13380,
    13740,
    14100,
    14460,
    14820,
    15180,
    15540,
    15900,
    16260,
    16620,
    16980,
    17340,
    17700,
    18060,
    18420,
    18780,
    19140,
    19500,
    19860,
    20220,
    20580,
    20940,
    21300,
    21660,
    22100,
    22540,
    22980,
    23420,
    23860,
    24300,
    24740,
    25180,
    25620,
    26060,
    26500,
    26940,
    27380,
    27820,
    28260,
    28700,
    29140,
    29580,
    30020,
    30460,
    30900,
    31340,
    31780,
    32220,
    32660
  ],
  "levelOverflowStepXp": 350,
  "dailyXpLimit": 300,
  "dailyFirstPlayBonusXp": 15,
  "newBestBonusXp": 15,
  "submitCooldownSeconds": 5,
  "sessionTtlMinutes": 360,
  "clientSessionReuseMinutes": 15,
  "games": {
    "slope_nashi": {
      "gameId": "slope_nashi",
      "title": "タマコロ（韋駄天）",
      "scoreOrder": "desc",
      "scoreUnit": "m",
      "minValidScore": 10,
      "maxScore": 9999999,
      "maxDurationMs": 21600000,
      "maxTheoreticalScorePerSec": 50,
      "theoreticalScoreBuffer": 30,
      "maxAllowedSpeed": 82,
      "xpDivisor": 25,
      "minPlayXp": 2,
      "maxPlayXp": 40
    },
    "slope_nashi_assist": {
      "gameId": "slope_nashi_assist",
      "title": "タマコロ（修行）",
      "scoreOrder": "desc",
      "scoreUnit": "m",
      "minValidScore": 10,
      "maxScore": 9999999,
      "maxDurationMs": 21600000,
      "maxTheoreticalScorePerSec": 50,
      "theoreticalScoreBuffer": 30,
      "maxAllowedSpeed": 82,
      "xpDivisor": 25,
      "minPlayXp": 2,
      "maxPlayXp": 40
    },
    "nashipaku_score": {
      "gameId": "nashipaku_score",
      "title": "ナシパク（スコアアタック）",
      "scoreOrder": "desc",
      "scoreUnit": "pt",
      "minValidScore": 100,
      "maxScore": 999999,
      "maxDurationMs": 2400000,
      "xpDivisor": 180,
      "minPlayXp": 4,
      "maxPlayXp": 45
    },
    "nashipaku_time": {
      "gameId": "nashipaku_time",
      "title": "ナシパク（タイムアタック）",
      "scoreOrder": "asc",
      "scoreUnit": "ms",
      "minValidScore": 12000,
      "maxScore": 600000,
      "maxDurationMs": 600000,
      "xpDivisor": 1,
      "minPlayXp": 12,
      "maxPlayXp": 35
    }
  }
};
