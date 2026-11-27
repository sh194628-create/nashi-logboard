// scripts/sync-config-check.mjs
// shared/game-config.json と supabase/functions/_shared/gameConfig.ts の重要ルール一致検証

import fs from 'node:fs';

const jsonConfig = JSON.parse(fs.readFileSync('shared/game-config.json', 'utf8'));
const tsSource = fs.readFileSync('supabase/functions/_shared/gameConfig.ts', 'utf8');

const checks = [
  ['appVersion', `appVersion: '${jsonConfig.appVersion}'`],
  ['membershipTtlMinutes', `membershipTtlMinutes: ${jsonConfig.membershipTtlMinutes}`],
  ['signedUrlTtlSeconds', `signedUrlTtlSeconds: ${jsonConfig.signedUrlTtlSeconds}`],
  ['cooldownSeconds', `cooldownSeconds: ${jsonConfig.cooldownSeconds}`],
  ['dailyXpPostLimit', `dailyXpPostLimit: ${jsonConfig.dailyXpPostLimit}`],
  ['textMaxChars', `textMaxChars: ${jsonConfig.limits.textMaxChars}`],
  ['captionMaxChars', `captionMaxChars: ${jsonConfig.limits.captionMaxChars}`],
  ['maxUploadBytes', `maxUploadBytes: ${jsonConfig.limits.maxUploadBytes}`],
  ['maxGifBytes', `maxGifBytes: ${jsonConfig.limits.maxGifBytes}`],
];

const mismatches = [];
for (const [key, expected] of checks) {
  if (!tsSource.includes(expected)) {
    mismatches.push(`${key}: expected "${expected}" in supabase/functions/_shared/gameConfig.ts`);
  }
}

for (const group of ['sticky', 'frame', 'pen']) {
  for (const item of jsonConfig.decorations[group]) {
    const marker = `id: '${item.id}'`;
    if (!tsSource.includes(marker)) {
      mismatches.push(`decorations.${group}: missing ${marker} in gameConfig.ts`);
    }
  }
}

if (mismatches.length > 0) {
  console.error('[sync-config-check] 設定の不一致を検出しました:');
  for (const m of mismatches) console.error('  -', m);
  process.exit(1);
}

console.log('[sync-config-check] OK: shared/game-config.json と Edge Functions 設定は一致しています');
