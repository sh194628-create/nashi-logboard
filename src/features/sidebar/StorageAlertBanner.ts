import type { StorageUsageInfo } from '../../types/models';
import { el } from '../../utils/dom';

export function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// 容量がギリギリ（80%以上）になったときだけボード上部に自動表示する警告バナー
export function renderStorageAlertBanner(usage: StorageUsageInfo | null): HTMLElement {
  const wrap = el('div', { className: 'w-full max-w-2xl mx-auto px-2' });
  if (!usage || usage.usage_percent < 80) {
    wrap.classList.add('hidden');
    return wrap;
  }

  const isCritical = usage.usage_percent >= 92;
  const remainingMb = Math.max(0, (usage.limit_bytes - usage.used_bytes) / (1024 * 1024)).toFixed(
    0,
  );

  const toneClass = isCritical
    ? 'bg-red-100 dark:bg-red-950/70 border-red-400 text-red-900 dark:text-red-200'
    : 'bg-amber-100 dark:bg-amber-950/70 border-amber-400 text-amber-900 dark:text-amber-200';

  const message = isCritical
    ? `🚨 ストレージ容量が残りわずかです（${usage.usage_percent}% 使用中・残り約 ${remainingMb} MB）。大きなGIFや高容量画像の投稿をお控えください。`
    : `⚠️ ストレージ使用量が ${usage.usage_percent}% に達しています（残り約 ${remainingMb} MB）。毎日20時の自動整理で古い埋没画像は順次軽量化されます。`;

  wrap.appendChild(
    el('div', {
      className: `mt-1 rounded-2xl border-2 px-3.5 py-2 text-xs font-black shadow-sm tabular-nums ${toneClass}`,
      text: message,
      attrs: { role: isCritical ? 'alert' : 'status' },
    }),
  );

  return wrap;
}
