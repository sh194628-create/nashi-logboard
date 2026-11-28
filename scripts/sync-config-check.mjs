// scripts/sync-config-check.mjs
// 1. src/config/version.ts の SYSTEM_VERSION を単一の真実の源（SSOT）として関連設定へ同期・検証
// 2. shared/game-config.json と supabase/functions/_shared/gameConfig.ts の整合検証
// 3. shared/arcade-config.json と supabase/functions/_shared/arcadeConfig.ts の整合検証

import fs from 'node:fs';

const versionSrc = fs.readFileSync('src/config/version.ts', 'utf8');
const verMatch = versionSrc.match(/SYSTEM_VERSION\s*=\s*'(\d+\.\d+\.\d+)'/);
if (!verMatch) {
  console.error('[sync-config-check] src/config/version.ts から SYSTEM_VERSION を読み取れません');
  process.exit(1);
}
const masterVersion = verMatch[1];

// version.ts の1か所変更で他ファイルも自動同期する（差分があれば更新）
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

let edgeGameTs = fs.readFileSync('supabase/functions/_shared/gameConfig.ts', 'utf8');
const expectedEdgeVer = `appVersion: '${masterVersion}'`;
if (!edgeGameTs.includes(expectedEdgeVer)) {
  edgeGameTs = edgeGameTs.replace(/appVersion:\s*'[^']+'/, expectedEdgeVer);
  fs.writeFileSync('supabase/functions/_shared/gameConfig.ts', edgeGameTs, 'utf8');
  console.log(`[sync-config-check] Edge Functions gameConfig.ts の appVersion を ${masterVersion} に同期しました`);
}

const checks = [
  ['appVersion', expectedEdgeVer],
  ['membershipTtlMinutes', `membershipTtlMinutes: ${gameJson.membershipTtlMinutes}`],
  ['signedUrlTtlSeconds', `signedUrlTtlSeconds: ${gameJson.signedUrlTtlSeconds}`],
  ['cooldownSeconds', `cooldownSeconds: ${gameJson.cooldownSeconds}`],
  ['dailyXpPostLimit', `dailyXpPostLimit: ${gameJson.dailyXpPostLimit}`],
  ['textMaxChars', `textMaxChars: ${gameJson.limits.textMaxChars}`],
  ['captionMaxChars', `captionMaxChars: ${gameJson.limits.captionMaxChars}`],
  ['maxUploadBytes', `maxUploadBytes: ${gameJson.limits.maxUploadBytes}`],
  ['maxGifBytes', `maxGifBytes: ${gameJson.limits.maxGifBytes}`],
];

const mismatches = [];
for (const [key, expected] of checks) {
  if (!edgeGameTs.includes(expected)) {
    mismatches.push(`${key}: expected "${expected}" in supabase/functions/_shared/gameConfig.ts`);
  }
}

for (const group of ['sticky', 'frame', 'pen']) {
  for (const item of gameJson.decorations[group]) {
    const marker = `id: '${item.id}'`;
    if (!edgeGameTs.includes(marker)) {
      mismatches.push(`decorations.${group}: missing ${marker} in gameConfig.ts`);
    }
  }
}

if (fs.existsSync('shared/arcade-config.json') && fs.existsSync('supabase/functions/_shared/arcadeConfig.ts')) {
  const arcadeJson = JSON.parse(fs.readFileSync('shared/arcade-config.json', 'utf8'));
  const arcadeTs = fs.readFileSync('supabase/functions/_shared/arcadeConfig.ts', 'utf8');
  const arcadeChecks = [
    ['dailyXpLimit', `dailyXpLimit: ${arcadeJson.dailyXpLimit}`],
    ['dailyFirstPlayBonusXp', `dailyFirstPlayBonusXp: ${arcadeJson.dailyFirstPlayBonusXp}`],
    ['newBestBonusXp', `newBestBonusXp: ${arcadeJson.newBestBonusXp}`],
    ['submitCooldownSeconds', `submitCooldownSeconds: ${arcadeJson.submitCooldownSeconds}`],
  ];
  for (const [k, exp] of arcadeChecks) {
    if (!arcadeTs.includes(exp)) {
      mismatches.push(`arcade.${k}: expected "${exp}" in supabase/functions/_shared/arcadeConfig.ts`);
    }
  }
  for (const gid of Object.keys(arcadeJson.games)) {
    if (!arcadeTs.includes(`gameId: '${gid}'`)) {
      mismatches.push(`arcade.games: missing gameId '${gid}' in arcadeConfig.ts`);
    }
  }
}

if (mismatches.length > 0) {
  console.error('[sync-config-check] 設定の不一致を検出しました:');
  for (const m of mismatches) console.error('  -', m);
  process.exit(1);
}

console.log(`[sync-config-check] OK: バージョン v${masterVersion} ＆ 全共有設定は一致しています`);
