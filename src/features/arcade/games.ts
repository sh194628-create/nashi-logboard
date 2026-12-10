// src/features/arcade/games.ts
// 梨Arcade ゲームレジストリ＆共通インターフェース（『タマコロ』『一致するまで終われまテン』『ナシパク』の3筐体体制）
// ※重要: ロビー画面の初期表示を軽量に保つため、ここでは Three.js を絶対に静的インポートしないこと

import type { ApiError } from '../../api/edgeApi';
import type { EquippedCosmetics } from '../../config/rewards';
import type { ArcadeDashboardPayload, ArcadeGameBest } from '../../types/models';
import { mountIcchiCabinetPreview } from './previews/IcchiCabinetPreview';
import { mountNashipakuCabinetPreview } from './previews/NashipakuCabinetPreview';
import {
  mountSlopeCabinetPreview,
  type CabinetPreviewController,
  type CabinetPreviewOptions,
} from './previews/SlopeCabinetPreview';

export interface ArcadeGameMountContext {
  container: HTMLElement;
  myUserId?: string;
  logboardLevel?: number;
  equippedCosmetics?: EquippedCosmetics;
  allBests?: Record<string, ArcadeGameBest>;
  initialBestScore: number;
  initialArcadeLevel: number;
  initialArcadeXp: number;
  dailyXpEarned: number;
  dailyXpLimit: number;
  onDashboardUpdated: (dashboard: ArcadeDashboardPayload) => void;
  onCosmeticsUpdated?: (next: EquippedCosmetics) => void;
  onBestOrXpUpdated: (patch: {
    gameId?: string;
    bestScore?: number;
    bestDurationMs?: number;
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

export interface ArcadeLeaderboardModeSpec {
  gameId: string;
  label: string;
  scoreOrder: 'desc' | 'asc';
  formatScore: (score: number) => string;
}

export interface ArcadeGameDefinition {
  gameId: string;
  title: string;
  subtitle: string;
  genreBadge: string;
  description: string;
  controlsSummary: string;
  isMultiplayerParty?: boolean;
  scoreOrder: 'desc' | 'asc';
  scoreUnit: string;
  minValidScore: number;
  formatScore: (score: number) => string;
  leaderboardModes?: readonly ArcadeLeaderboardModeSpec[];
  mountPreview: (
    canvas: HTMLCanvasElement,
    options: ArcadePreviewOptionsAlias,
  ) => CabinetPreviewController;
  loadModule: () => Promise<ArcadeGameModule>;
}

type ArcadePreviewOptionsAlias = CabinetPreviewOptions;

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
  // 3台の稼働筐体が揃ったためデフォルトは false（将来4台目予告を出す際は true に切替可）
  showComingSoonCabinets: false,
  comingSoonCabinets: [
    {
      id: 'coming_soon_4',
      title: 'COMING SOON',
      genreBadge: '構想中',
      description: '第4弾アーケード筐体を構想中です。全ゲームのXPは共通のArcadeレベルに合流します。',
    },
  ],
};

export const ARCADE_GAMES: readonly ArcadeGameDefinition[] = [
  {
    gameId: 'slope_nashi',
    title: 'タマコロ',
    subtitle: 'ENDLESS 3D BALL RUNNER',
    genreBadge: '3D RUNNER',
    description:
      '加速し続けるネオンスロープを転がる3Dランナー！速さ勝負の「⚡ 韋駄天モード（従来ギミックのみ）」と、耐久勝負の「🛡️ 修行モード（シールド＆減速マット付き）」の2モード搭載！',
    controlsSummary: 'PC: ←→ / A・D / クリック ｜ スマホ: 画面左右タッチ押し続け',
    scoreOrder: 'desc',
    scoreUnit: 'm',
    minValidScore: 10,
    formatScore: (score: number) => `${score}m`,
    leaderboardModes: [
      {
        gameId: 'slope_nashi',
        label: '⚡ タマコロ（韋駄天）',
        scoreOrder: 'desc',
        formatScore: (s) => `${s}m`,
      },
      {
        gameId: 'slope_nashi_assist',
        label: '🛡️ タマコロ（修行）',
        scoreOrder: 'desc',
        formatScore: (s) => `${s}m`,
      },
    ],
    mountPreview: mountSlopeCabinetPreview,
    // タマコロ起動時のみ Three.js チャンクとゲーム本体を動的読み込み
    loadModule: () => import('./games/slope/SlopeGame'),
  },
  {
    gameId: 'icchi_owarematen',
    title: '一致するまで終われまテン',
    subtitle: '2-20 PLAYERS LIVE PARTY',
    genreBadge: 'MULTI PARTY',
    description:
      '2〜最大20人で同時参加！260問超のお題にテキストまたは手書きイラストで答え、全員ピタリ一致を目指すパーティーゲーム！',
    controlsSummary: 'PC・スマホ対応：ワンタップ部屋合流 ／ テキスト＆手書きキャンバス回答',
    isMultiplayerParty: true,
    scoreOrder: 'desc',
    scoreUnit: '問',
    minValidScore: 1,
    formatScore: (score: number) => `${score}問`,
    mountPreview: mountIcchiCabinetPreview,
    loadModule: () => import('./games/icchi/IcchiGame'),
  },
  {
    gameId: 'nashipaku_score',
    title: 'ナシパク',
    subtitle: 'DOT-EAT MAZE ACTION',
    genreBadge: '2D ACTION',
    description:
      '4体の個性派ライバルを避けつつ迷路の梨ドットを食べ尽くす2Dアクション！スコアアタックと1面最速タイムアタックの2モード搭載！',
    controlsSummary: 'PC: 矢印 / WASD（先行入力対応） ｜ スマホ: スワイプ＆仮想十字パッド',
    scoreOrder: 'desc',
    scoreUnit: 'pt',
    minValidScore: 100,
    formatScore: (score: number) => `${score}pt`,
    leaderboardModes: [
      {
        gameId: 'nashipaku_score',
        label: '🎯 ナシパク（スコア）',
        scoreOrder: 'desc',
        formatScore: (s) => `${s}pt`,
      },
      {
        gameId: 'nashipaku_time',
        label: '⏱️ ナシパク（タイム）',
        scoreOrder: 'asc',
        formatScore: (ms) => `${(ms / 1000).toFixed(2)}秒`,
      },
    ],
    mountPreview: mountNashipakuCabinetPreview,
    loadModule: () => import('./games/nashipaku/NashipakuGame'),
  },
];

export const ALL_LEADERBOARD_MODES: readonly ArcadeLeaderboardModeSpec[] = ARCADE_GAMES.flatMap(
  (g) => g.leaderboardModes ?? [],
);

export function getArcadeGameDefinition(gameId: string): ArcadeGameDefinition | undefined {
  return ARCADE_GAMES.find((g) => g.gameId === gameId);
}
