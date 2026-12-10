// scripts/check-secrets.mjs
// 公開ディレクトリ（dist/）への秘密情報混入チェック＋src/のXSS危険API検査

import fs from 'node:fs';
import path from 'node:path';

const targetDir = process.argv[2] || 'dist';

const FORBIDDEN_PATTERNS = [
  { name: 'Discord Webhook URL', regex: /discord\.com\/api\/webhooks\//i },
  { name: 'Supabase service_role key label', regex: /service_role/i },
  { name: 'SUPABASE_SERVICE_ROLE_KEY', regex: /SUPABASE_SERVICE_ROLE_KEY/ },
  { name: 'DISCORD_GUILD_ID', regex: /DISCORD_GUILD_ID/ },
  { name: 'DISCORD_WEBHOOK_URL', regex: /DISCORD_WEBHOOK_URL/ },
  { name: 'DISCORD_BOT_TOKEN', regex: /DISCORD_BOT_TOKEN/ },
  { name: 'LIVE_OVERLAY_SIGNING_SECRET', regex: /LIVE_OVERLAY_SIGNING_SECRET/ },
];

const XSS_PATTERNS = [
  { name: 'innerHTML', regex: /\.innerHTML\s*=/ },
  { name: 'outerHTML', regex: /\.outerHTML\s*=/ },
  { name: 'insertAdjacentHTML', regex: /\.insertAdjacentHTML\s*\(/ },
];

const TEXT_EXTENSIONS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.txt', '.ts']);

function walk(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, acc);
    } else if (TEXT_EXTENSIONS.has(path.extname(entry.name))) {
      acc.push(full);
    }
  }
  return acc;
}

const errors = [];

// 1. 公開ビルド成果物の秘密情報スキャン
if (!fs.existsSync(targetDir)) {
  console.error(`[check-secrets] 対象ディレクトリが見つかりません: ${targetDir}`);
  process.exit(1);
}

for (const file of walk(targetDir)) {
  const content = fs.readFileSync(file, 'utf8');
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.regex.test(content)) {
      errors.push(`[SECRET] ${file}: ${rule.name} に一致する文字列を検出しました`);
    }
  }
}

// 2. フロントソースの XSS 危険API検査
for (const file of walk('src')) {
  const content = fs.readFileSync(file, 'utf8');
  for (const rule of XSS_PATTERNS) {
    if (rule.regex.test(content)) {
      errors.push(`[XSS] ${file}: ${rule.name} の使用は禁止されています（textContent を使用してください）`);
    }
  }
}

if (errors.length > 0) {
  console.error('セキュリティチェックに失敗しました:');
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}

console.log(`[check-secrets] OK: ${targetDir} に秘密情報混入なし / src に禁止DOM APIなし`);
