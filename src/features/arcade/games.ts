// src/features/arcade/games.ts
// 梨Arcade ゲームレジストリ＆共通インターフェース（2本目以降のミニゲームを1フォルダ＋追記のみで拡張可能）
// ※重要: ロビー画面の初期表示を軽量に保つため、ここでは Three.js を絶対に静的インポートしないこと

import type { ApiError } from '../../api/edgeApi';
import type { ArcadeDashboardPayload } from '../../types/models';
import {
  mountSlopeCabinetPreview,
  type CabinetPreviewController,
  type CabinetPreviewOptions,
} from './previews/SlopeCabinetPreview';

export interface ArcadeGameMountContext {
  container: HTMLElement;
  initialBestScore: number;
  initialArcadeLevel: number;
  initialArcadeXp: number;
  dailyXpEarned: number;
  dailyXpLimit: number;
  onDashboardUpdated: (dashboard: ArcadeDashboardPayload) => void;
  onBestOrXpUpdated: (patch: {
    bestScore?: number;
    arcadeLevel?: number;
    arcadeXp?: number;
    dailyXpEarned?: number;
  }) => void;
  onExitToLobby: () => void;
  onAuthError: (err: ApiError) => void;
}

export interface ArcadeGameInstance {
  unmount: () => void;
}

export interface ArcadeGameModule {
  mountGame: (ctx: ArcadeGameMountContext) => ArcadeGameInstance;
}

export interface ArcadeGameDefinition {
  gameId: string;
  title: string;
  subtitle: string;
  genreBadge: string;
  description: string;
  controlsSummary: string;
  scoreOrder: 'desc' | 'asc';
  scoreUnit: string;
  minValidScore: number;
  formatScore: (score: number) => string;
  mountPreview: (
    canvas: HTMLCanvasElement,
    options: CabinetPreviewOptions,
  ) => CabinetPreviewController;
  loadModule: () => Promise<ArcadeGameModule>;
}

export interface ComingSoonCabinetConfig {
  id: string;
  title: string;
  genreBadge: string;
  description: string;
}

export const ARCADE_LOBBY_CONFIG: {
  showComingSoonCabinets: boolean;
  comingSoonCabinets: readonly ComingSoonCabinetConfig[];
} = {
  showComingSoonCabinets: true,
  comingSoonCabinets: [
    {
      id: 'coming_soon_2',
      title: 'COMING SOON',
      genreBadge: '調整中',
      description: '第2弾アーケード筐体を準備中です。新ゲーム追加時もArcadeレベルは共通で成長します。',
    },
    {
      id: 'coming_soon_3',
      title: 'COMING SOON',
      genreBadge: '構想中',
      description: '短時間タイムアタックやパズル系など、今後さらに筐体が増設される予定です。',
    },
  ],
};

export const ARCADE_GAMES: readonly ArcadeGameDefinition[] = [
  {
    gameId: 'slope_nashi',
    title: 'Slope:梨 Edition',
    subtitle: 'ENDLESS CYBER PEAR RUNNER',
    genreBadge: '3D RUNNER',
    description:
      '加速し続けるネオンスロープを転がり、赤いブロックや奈落をかわして最長到達距離を競うオリジナル3Dランナー！',
    controlsSummary: 'PC: ←→ / A・D キー ｜ スマホ: 画面左右タッチ押し続け',
    scoreOrder: 'desc',
    scoreUnit: 'm',
    minValidScore: 10,
    formatScore: (score: number) => `${score}m`,
    mountPreview: mountSlopeCabinetPreview,
    // 実際に「プレイする」を押した瞬間だけ Three.js チャンクとゲーム本体を動的読み込みする
    loadModule: () => import('./games/slope/SlopeGame'),
  },
];

export function getArcadeGameDefinition(gameId: string): ArcadeGameDefinition | undefined {
  return ARCADE_GAMES.find((g) => g.gameId === gameId);
}
