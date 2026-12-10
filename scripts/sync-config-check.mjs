// scripts/sync-config-check.mjs
// 1. src/config/version.ts の SYSTEM_VERSION を単一の真実の源（SSOT）として関連設定へ同期
// 2. shared/*.json を Edge Functions (_shared/*.ts) へ自動同期・検証
// 3. Lv.1〜100 全段階報酬の網羅性検証

import fs from 'node:fs';

const versionSrc = fs.readFileSync('src/config/version.ts', 'utf8');
const verMatch = versionSrc.match(/SYSTEM_VERSION\s*=\s*'(\d+\.\d+\.\d+)'/);
if (!verMatch) {
  console.error('[sync-config-check] src/config/version.ts から SYSTEM_VERSION を読み取れません');
  process.exit(1);
}
const masterVersion = verMatch[1];

const pkgRaw = JSON.parse(fs.readFileSync('package.json', 'utf8'));
if (pkgRaw.version !== masterVersion) {
  pkgRaw.version = masterVersion;
  fs.writeFileSync('package.json', `${JSON.stringify(pkgRaw, null, 2)}\n`, 'utf8');
  console.log(`[sync-config-check] package.json の version を ${masterVersion} に同期しました`);
}

const gameJson = JSON.parse(fs.readFileSync('shared/game-config.json', 'utf8'));
if (gameJson.appVersion !== masterVersion) {
  gameJson.appVersion = masterVersion;
  fs.writeFileSync('shared/game-config.json', `${JSON.stringify(gameJson, null, 2)}\n`, 'utf8');
  console.log(`[sync-config-check] shared/game-config.json の appVersion を ${masterVersion} に同期しました`);
}

// Edge Functions 用 gameConfig.ts を自動生成同期
const nextGameTs = `// supabase/functions/_shared/gameConfig.ts
// shared/game-config.json から自動同期（直接編集せず shared/game-config.json を編集してください）

export const GAME_CONFIG = ${JSON.stringify(gameJson, null, 2)} as const;
`;
const curGameTs = fs.existsSync('supabase/functions/_shared/gameConfig.ts')
  ? fs.readFileSync('supabase/functions/_shared/gameConfig.ts', 'utf8')
  : '';
if (curGameTs !== nextGameTs) {
  fs.writeFileSync('supabase/functions/_shared/gameConfig.ts', nextGameTs, 'utf8');
  console.log('[sync-config-check] supabase/functions/_shared/gameConfig.ts を同期しました');
}

// Edge Functions 用 arcadeConfig.ts を自動生成同期
const arcadeJson = JSON.parse(fs.readFileSync('shared/arcade-config.json', 'utf8'));
const nextArcadeTs = `// supabase/functions/_shared/arcadeConfig.ts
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
} = ${JSON.stringify(arcadeJson, null, 2)};
`;
const curArcadeTs = fs.existsSync('supabase/functions/_shared/arcadeConfig.ts')
  ? fs.readFileSync('supabase/functions/_shared/arcadeConfig.ts', 'utf8')
  : '';
if (curArcadeTs !== nextArcadeTs) {
  fs.writeFileSync('supabase/functions/_shared/arcadeConfig.ts', nextArcadeTs, 'utf8');
  console.log('[sync-config-check] supabase/functions/_shared/arcadeConfig.ts を同期しました');
}

// Edge Functions 用 rewardsConfig.ts を自動生成同期＆Lv.1〜100全段階チェック
const rewardsJson = JSON.parse(fs.readFileSync('shared/rewards-config.json', 'utf8'));
if (
  rewardsJson.logboardLevelThresholds.length !== 100 ||
  rewardsJson.arcadeLevelThresholds.length !== 100
) {
  console.error('[sync-config-check] レベル閾値配列が100段階になっていません');
  process.exit(1);
}

for (const track of ['logboard', 'arcade']) {
  for (let lv = 1; lv <= 100; lv++) {
    const has = rewardsJson.rewards.some((r) => r.track === track && r.level === lv);
    if (!has) {
      console.error(`[sync-config-check] ${track} トラックの Lv.${lv} に報酬が定義されていません`);
      process.exit(1);
    }
  }
}

const nextRewardsTs = `// supabase/functions/_shared/rewardsConfig.ts
// shared/rewards-config.json から自動同期（直接編集せず shared/rewards-config.json を編集してください）

export interface ServerRewardItem {
  id: string;
  track: 'logboard' | 'arcade';
  level: number;
  rarity: string;
  category: string;
  label: string;
  [key: string]: unknown;
}

export const REWARDS_CONFIG: {
  maxLevel: number;
  logboardLevelThresholds: number[];
  arcadeLevelThresholds: number[];
  rewards: ServerRewardItem[];
} = ${JSON.stringify(rewardsJson, null, 2)};
`;
const curRewardsTs = fs.existsSync('supabase/functions/_shared/rewardsConfig.ts')
  ? fs.readFileSync('supabase/functions/_shared/rewardsConfig.ts', 'utf8')
  : '';
if (curRewardsTs !== nextRewardsTs) {
  fs.writeFileSync('supabase/functions/_shared/rewardsConfig.ts', nextRewardsTs, 'utf8');
  console.log('[sync-config-check] supabase/functions/_shared/rewardsConfig.ts を同期しました');
}

// Edge Functions 用 liveConfig.ts を自動生成同期
const liveJson = JSON.parse(fs.readFileSync('shared/live-config.json', 'utf8'));
if (liveJson.levelThresholds.length !== 100) {
  console.error('[sync-config-check] live-config.json のレベル閾値配列が100段階になっていません');
  process.exit(1);
}
const nextLiveTs = `// supabase/functions/_shared/liveConfig.ts
// shared/live-config.json から自動同期（直接編集せず shared/live-config.json を編集してください）

export const LIVE_CONFIG = ${JSON.stringify(liveJson, null, 2)} as const;
`;
const curLiveTs = fs.existsSync('supabase/functions/_shared/liveConfig.ts')
  ? fs.readFileSync('supabase/functions/_shared/liveConfig.ts', 'utf8')
  : '';
if (curLiveTs !== nextLiveTs) {
  fs.writeFileSync('supabase/functions/_shared/liveConfig.ts', nextLiveTs, 'utf8');
  console.log('[sync-config-check] supabase/functions/_shared/liveConfig.ts を同期しました');
}

console.log(
  `[sync-config-check] OK: バージョン v${masterVersion} / Lv.1〜100報酬(${rewardsJson.rewards.length}件) ＆ 全共有設定は一致しています`,
);
