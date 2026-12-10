// src/features/layout/UpdatePromptBanner.ts
// サイト閲覧中の新アップデート自動検知＆「今すぐ更新」促進バナー
// ・GitHub Pages 上の超軽量 build-meta.json（約90バイト・Supabase無料枠消費ゼロ）＋サーバー最新バージョンで2重検知
// ・作業中（仮配置やゲームプレイ）を邪魔せず、画面上部にコンパクトなフローティングバナーを表示する

import { DISPLAY_VERSION } from '../../config/version';
import { el } from '../../utils/dom';

interface RemoteBuildMeta {
  version?: string;
  buildId?: string;
  builtAt?: string;
}

const CHECK_INTERVAL_MS = 5 * 60 * 1000; // 5分ごとの省エネ確認（タブ表示中のみ）
const MIN_CHECK_GAP_MS = 60 * 1000; // タブ復帰連続時の最短間隔 60秒

let watcherStarted = false;
let obsMode = false;
let lastCheckMs = 0;
let dismissedKey = '';
let activeNoticeKey = '';
let bannerEl: HTMLElement | null = null;

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => Number(n) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => Number(n) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function removeBanner(): void {
  if (bannerEl) {
    bannerEl.remove();
    bannerEl = null;
  }
}

function showUpdateBanner(noticeKey: string, nextVersion?: string): void {
  if (obsMode || !noticeKey || dismissedKey === noticeKey || activeNoticeKey === noticeKey) {
    return;
  }
  activeNoticeKey = noticeKey;
  removeBanner();

  const isNewerVersion = Boolean(nextVersion && compareSemver(nextVersion, DISPLAY_VERSION) > 0);
  const titleText = isNewerVersion
    ? `✨ 新しいアップデート（${nextVersion}）が公開されました！`
    : '✨ サイトの新しい更新が公開されました！';
  const subText = '最新の機能・修正を反映するため、ページを再読み込みしてください。';

  const reloadBtn = el('button', {
    className:
      'shrink-0 whitespace-nowrap rounded-xl bg-[#85C850] hover:bg-[#9BE063] text-[#0E2918] px-3.5 py-1.5 text-xs font-black shadow-sm active:scale-95 transition',
    text: '🔄 今すぐ更新',
    attrs: { type: 'button' },
  });
  reloadBtn.addEventListener('click', () => {
    reloadBtn.disabled = true;
    reloadBtn.textContent = '更新中...';
    window.location.reload();
  });

  const laterBtn = el('button', {
    className:
      'shrink-0 whitespace-nowrap rounded-xl bg-white/10 hover:bg-white/20 border border-white/25 text-[#FBF7EE] px-2.5 py-1.5 text-xs font-bold transition',
    text: 'あとで',
    attrs: { type: 'button' },
  });
  laterBtn.addEventListener('click', () => {
    dismissedKey = noticeKey;
    activeNoticeKey = '';
    removeBanner();
  });

  const inner = el('div', {
    className:
      'pointer-events-auto w-full max-w-2xl rounded-2xl bg-[#123820]/95 backdrop-blur-md border-2 border-[#85C850] text-[#FBF7EE] shadow-board px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5',
    attrs: { role: 'status', 'aria-live': 'polite' },
    children: [
      el('div', {
        className: 'min-w-0 flex flex-col gap-0.5',
        children: [
          el('p', {
            className: 'text-xs sm:text-sm font-black text-[#FBF7EE] leading-snug break-words',
            text: titleText,
          }),
          el('p', {
            className: 'text-[11px] font-bold text-[#D6F5C9] leading-snug break-words',
            text: subText,
          }),
        ],
      }),
      el('div', {
        className: 'flex items-center justify-end gap-2 shrink-0',
        children: [laterBtn, reloadBtn],
      }),
    ],
  });

  bannerEl = el('div', {
    className:
      'fixed top-3 left-0 right-0 z-[70] px-3 pointer-events-none flex justify-center',
    children: [inner],
  });
  document.body.appendChild(bannerEl);
}

async function checkBuildMetaOnce(force = false): Promise<void> {
  if (obsMode || __APP_BUILD_ID__ === 'dev') return;
  if (!force && document.visibilityState !== 'visible') return;
  const now = Date.now();
  if (!force && now - lastCheckMs < MIN_CHECK_GAP_MS) return;
  lastCheckMs = now;

  try {
    const metaUrl = new URL(`./build-meta.json?t=${now}`, window.location.href).toString();
    const res = await fetch(metaUrl, { cache: 'no-store' });
    if (!res.ok) return;
    const data = (await res.json()) as RemoteBuildMeta;
    const remoteBuildId = typeof data.buildId === 'string' ? data.buildId.trim() : '';
    const remoteVersion = typeof data.version === 'string' ? data.version.trim() : '';

    if (remoteBuildId && remoteBuildId !== __APP_BUILD_ID__) {
      showUpdateBanner(`build:${remoteBuildId}`, remoteVersion || undefined);
      return;
    }
    if (remoteVersion && compareSemver(remoteVersion, DISPLAY_VERSION) > 0) {
      showUpdateBanner(`ver:${remoteVersion}`, remoteVersion);
    }
  } catch {
    // ネットワーク一時切断時等は静かに無視
  }
}

/**
 * サーバーAPI（get-board-data / get-portal-summary 等）が返す最新バージョンが
 * 現在表示中のクライアントバージョンより新しい場合にも即座に更新を促す
 */
export function notifyServerLatestVersion(latestVersion: string | null | undefined): void {
  if (obsMode || !latestVersion) return;
  const clean = latestVersion.trim();
  if (clean && compareSemver(clean, DISPLAY_VERSION) > 0) {
    showUpdateBanner(`ver:${clean}`, clean);
  }
}

/**
 * サイト閲覧中の新アップデート自動監視を開始する（1回のみ登録）
 */
export function startAppUpdateWatcher(options?: { isObsOverlay?: boolean }): void {
  obsMode = Boolean(options?.isObsOverlay);
  if (watcherStarted || obsMode) return;
  watcherStarted = true;

  // タブ復帰時に最新ビルドを確認（最短60秒間隔スロットル）
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void checkBuildMetaOnce(false);
    }
  });

  // 5分ごとの省エネバックグラウンド確認（画面表示中のみ）
  window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      void checkBuildMetaOnce(false);
    }
  }, CHECK_INTERVAL_MS);
}
