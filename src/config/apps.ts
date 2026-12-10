// src/config/apps.ts
// 梨システム全体のアプリケーションレジストリ＆初期表示ページ設定・URLルーティング管理

import {
  getArcadeLevelFloor,
  getArcadeLevelProgressPercent,
  getArcadeNextLevelThreshold,
} from './arcadeConfig';
import {
  getLiveLevelFloor,
  getLiveLevelProgressPercent,
  getLiveNextLevelThreshold,
} from './liveConfig';
import {
  getCurrentLevelFloor,
  getLevelProgressPercent,
  getNextLevelThreshold,
} from '../utils/level';

export type NashiAppId = 'logboard' | 'portal' | 'arcade' | 'live';

export interface AppLevelProgressInfo {
  floor: number;
  next: number;
  percent: number;
}

export interface NashiAppDefinition {
  id: NashiAppId;
  name: string;
  tagline: string;
  description: string;
  icon: string;
  badgeText: string;
  supportsLevel: boolean;
  selectableAsDefault: boolean;
  showInPortalCards: boolean;
  getLevelProgress?: (level: number, totalXp: number) => AppLevelProgressInfo;
}

export const APPS_REGISTRY: readonly NashiAppDefinition[] = [
  {
    id: 'logboard',
    name: '梨LogBoard',
    tagline: 'みんなで重ね貼りする共有コルクボード',
    description:
      '日常のひとこと付箋・写真・GIF・手書きイラストを1200×1200の共有ボードに自由に貼って楽しめます。',
    icon: '📌',
    badgeText: '共有ボード',
    supportsLevel: true,
    selectableAsDefault: true,
    showInPortalCards: true,
    getLevelProgress: (level, totalXp) => ({
      floor: getCurrentLevelFloor(level),
      next: getNextLevelThreshold(level),
      percent: getLevelProgressPercent(level, totalXp),
    }),
  },
  {
    id: 'arcade',
    name: '梨Arcade',
    tagline: '深夜のネオンゲームセンター',
    description:
      '『タマコロ』『ナシパク』『一致するまで終われまテン（最大20人）』で遊んでハイスコアとArcadeレベルを競えます。',
    icon: '🕹️',
    badgeText: 'ゲームセンター',
    supportsLevel: true,
    selectableAsDefault: true,
    showInPortalCards: true,
    getLevelProgress: (level, totalXp) => ({
      floor: getArcadeLevelFloor(level),
      next: getArcadeNextLevelThreshold(level),
      percent: getArcadeLevelProgressPercent(level, totalXp),
    }),
  },
  {
    id: 'live',
    name: '梨Live',
    tagline: 'Discord配信連動・視聴者参加ステージ',
    description:
      'Discord配信の自動検知・双方向コメント連携・ログボ自動実況・お祝い通知・コメント装飾を楽しめます。',
    icon: '📡',
    badgeText: '配信連動',
    supportsLevel: true,
    selectableAsDefault: true,
    showInPortalCards: true,
    getLevelProgress: (level, totalXp) => ({
      floor: getLiveLevelFloor(level),
      next: getLiveNextLevelThreshold(level),
      percent: getLiveLevelProgressPercent(level, totalXp),
    }),
  },
  {
    id: 'portal',
    name: '梨Portal',
    tagline: '梨システム全体の中継ハブ',
    description:
      '4つのコンテンツすべてへの移動・システム別レベルのまとめ確認・初期表示ページの切り替えを行えます。',
    icon: '🍐',
    badgeText: '中継ハブ',
    supportsLevel: false,
    selectableAsDefault: true,
    showInPortalCards: true,
  },
];

const DEFAULT_APP_STORAGE_KEY = 'nashi_default_app_v1';
const PENDING_TARGET_SESSION_KEY = 'nashi_pending_target_app';

export function isValidAppId(value: unknown): value is NashiAppId {
  if (typeof value !== 'string') return false;
  return APPS_REGISTRY.some((app) => app.id === value);
}

export function getAppDefinition(appId: NashiAppId): NashiAppDefinition {
  return APPS_REGISTRY.find((app) => app.id === appId) ?? APPS_REGISTRY[0];
}

export function getDefaultLandingApp(): NashiAppId {
  try {
    const raw = localStorage.getItem(DEFAULT_APP_STORAGE_KEY);
    if (isValidAppId(raw)) {
      const def = getAppDefinition(raw);
      if (def.selectableAsDefault) {
        return raw;
      }
    }
  } catch {
    // localStorage 非対応・ブロック環境ではデフォルトの logboard を返す
  }
  return 'logboard';
}

export function setDefaultLandingApp(appId: NashiAppId): void {
  const def = getAppDefinition(appId);
  if (!def.selectableAsDefault) return;
  try {
    localStorage.setItem(DEFAULT_APP_STORAGE_KEY, appId);
  } catch {
    // localStorage 非対応環境では無視
  }
}

/**
 * 未認証時のURLパラメータ（例: Discord定期便の ?app=logboard）をOAuthリダイレクト前に一時退避する
 */
export function captureUrlTargetBeforeAuth(): void {
  try {
    const params = new URLSearchParams(window.location.search);
    const appParam = params.get('app');
    if (isValidAppId(appParam)) {
      sessionStorage.setItem(PENDING_TARGET_SESSION_KEY, appParam);
    }
  } catch {
    // sessionStorage 非対応環境では無視
  }
}

/**
 * URLの ?app= パラメータ（またはOAuth前の退避値）を最優先し、未指定時は localStorage の初期表示ページ設定を返す
 */
export function resolveTargetAppFromUrlOrDefault(): NashiAppId {
  try {
    const params = new URLSearchParams(window.location.search);
    const appParam = params.get('app');
    if (isValidAppId(appParam)) {
      sessionStorage.removeItem(PENDING_TARGET_SESSION_KEY);
      return appParam;
    }

    const stashed = sessionStorage.getItem(PENDING_TARGET_SESSION_KEY);
    if (isValidAppId(stashed)) {
      sessionStorage.removeItem(PENDING_TARGET_SESSION_KEY);
      return stashed;
    }
  } catch {
    // 無視してフォールバック
  }

  return getDefaultLandingApp();
}

/**
 * 現在のURLクエリに ?app= 指定がある場合のみそのIDを返す（popstate用）
 */
export function readExplicitAppFromUrl(): NashiAppId | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const appParam = params.get('app');
    if (isValidAppId(appParam)) {
      return appParam;
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * 画面切り替え時にブラウザ履歴・アドレスバーの ?app= を同期する
 */
export function updateHistoryForApp(appId: NashiAppId, mode: 'push' | 'replace' = 'push'): void {
  try {
    const url = new URL(window.location.href);
    url.hash = '';
    url.search = '';
    url.searchParams.set('app', appId);
    const nextUrl = `${url.pathname}${url.search}`;
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (nextUrl === currentUrl && !window.location.hash) return;

    if (mode === 'replace') {
      window.history.replaceState({ app: appId }, '', nextUrl);
    } else {
      window.history.pushState({ app: appId }, '', nextUrl);
    }
  } catch {
    // ignore
  }
}
