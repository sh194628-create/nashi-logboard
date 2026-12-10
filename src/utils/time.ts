// src/utils/time.ts
// JST表示フォーマット＆相対時間表示

export function formatJstDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function formatRelativeTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms) || ms < 0) return 'たった今';
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return 'たった今';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}分前`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour}時間前`;
  const day = Math.floor(hour / 24);
  if (day < 30) return `${day}日前`;
  return formatJstDateTime(iso);
}

/**
 * 試合時間（ミリ秒）を読みやすく整形（例: 42.35秒 / 4分08.35秒 / 1時間02分08.35秒）
 */
export function formatPlayDurationMs(durationMs: number | null | undefined): string {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs <= 0) {
    return '';
  }
  const totalSec = durationMs / 1000;
  if (totalSec < 60) {
    return `${totalSec.toFixed(2)}秒`;
  }
  const hours = Math.floor(totalSec / 3600);
  const remAfterHours = totalSec - hours * 3600;
  const mins = Math.floor(remAfterHours / 60);
  const secs = remAfterHours - mins * 60;
  const secText = secs.toFixed(2).padStart(5, '0');
  if (hours > 0) {
    return `${hours}時間${String(mins).padStart(2, '0')}分${secText}秒`;
  }
  return `${mins}分${secText}秒`;
}

/**
 * プレイ中HUD用のコンパクトなライブタイマー（例: 00:42.3 / 1:02:05.8）
 */
export function formatLiveTimerSec(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const secStr = secs.toFixed(1).padStart(4, '0');
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${secStr}`;
  }
  return `${String(mins).padStart(2, '0')}:${secStr}`;
}
