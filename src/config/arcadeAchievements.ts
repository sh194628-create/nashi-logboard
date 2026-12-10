// src/config/arcadeAchievements.ts
// 梨Arcade 実績（アチーブメント）マスターカタログ（全27種）

export type AchievementCategory =
  | 'overall'
  | 'slope_normal'
  | 'slope_assist'
  | 'nashipaku'
  | 'social';

export type AchievementRarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface ArcadeAchievementDef {
  id: string;
  category: AchievementCategory;
  rarity: AchievementRarity;
  icon: string;
  title: string;
  description: string;
}

export const ACHIEVEMENT_CATEGORY_LABELS: Record<AchievementCategory | 'all', string> = {
  all: 'すべて',
  overall: '🕹️ 総合',
  slope_normal: '🟢 タマコロ通常',
  slope_assist: '🛡️ タマコロ修行',
  nashipaku: '🟡 ナシパク',
  social: '🤝 マルチ・観戦',
};

export const ARCADE_ACHIEVEMENTS: readonly ArcadeAchievementDef[] = [
  // 🕹️ 総合 (8種)
  {
    id: 'arc_first_play',
    category: 'overall',
    rarity: 'common',
    icon: '🕹️',
    title: '初コイン投入',
    description: '梨Arcadeのゲームを初めてプレイして記録を残す',
  },
  {
    id: 'arc_plays_10',
    category: 'overall',
    rarity: 'common',
    icon: '🎮',
    title: '常連ゲーマー',
    description: '梨Arcadeを通算 10回 プレイする',
  },
  {
    id: 'arc_plays_50',
    category: 'overall',
    rarity: 'rare',
    icon: '🔥',
    title: 'ゲーセンの主',
    description: '梨Arcadeを通算 50回 プレイする',
  },
  {
    id: 'arc_plays_100',
    category: 'overall',
    rarity: 'epic',
    icon: '👑',
    title: '100プレイの猛者',
    description: '梨Arcadeを通算 100回 プレイする',
  },
  {
    id: 'arc_lv_10',
    category: 'overall',
    rarity: 'common',
    icon: '🌟',
    title: 'ルーキー卒業',
    description: 'Arcade Lv.10 に到達する',
  },
  {
    id: 'arc_lv_30',
    category: 'overall',
    rarity: 'rare',
    icon: '⚡',
    title: 'ネオンチャレンジャー',
    description: 'Arcade Lv.30 に到達する',
  },
  {
    id: 'arc_lv_50',
    category: 'overall',
    rarity: 'epic',
    icon: '💎',
    title: 'アーケードマスター',
    description: 'Arcade Lv.50 に到達する',
  },
  {
    id: 'arc_all_games',
    category: 'overall',
    rarity: 'rare',
    icon: '🌈',
    title: 'オールラウンダー',
    description: 'タマコロ・ナシパク・終われまテンの全タイトルを遊ぶ',
  },

  // 🟢 タマコロ通常モード (4種)
  {
    id: 'slope_std_100',
    category: 'slope_normal',
    rarity: 'common',
    icon: '🟢',
    title: '転がり始め',
    description: 'タマコロ（通常モード）で 100m に到達する',
  },
  {
    id: 'slope_std_500',
    category: 'slope_normal',
    rarity: 'rare',
    icon: '💨',
    title: 'ネオン疾走',
    description: 'タマコロ（通常モード）で 500m に到達する',
  },
  {
    id: 'slope_std_1000',
    category: 'slope_normal',
    rarity: 'epic',
    icon: '🏆',
    title: '千メートルの壁突破',
    description: 'タマコロ（通常モード）で 1,000m に到達する',
  },
  {
    id: 'slope_std_2000',
    category: 'slope_normal',
    rarity: 'legendary',
    icon: '🌌',
    title: '無限スロープの覇者',
    description: 'タマコロ（通常モード）で 2,000m に到達する',
  },

  // 🛡️ タマコロ修行モード (8種)
  {
    id: 'slope_ast_first',
    category: 'slope_assist',
    rarity: 'common',
    icon: '🛡️',
    title: '修行の始まり',
    description: 'タマコロ（修行モード）をプレイして記録を残す',
  },
  {
    id: 'slope_ast_500',
    category: 'slope_assist',
    rarity: 'common',
    icon: '❄️',
    title: 'クールランナー',
    description: 'タマコロ（修行モード）で 500m に到達する',
  },
  {
    id: 'slope_ast_1500',
    category: 'slope_assist',
    rarity: 'rare',
    icon: '🚀',
    title: '修行エース',
    description: 'タマコロ（修行モード）で 1,500m に到達する',
  },
  {
    id: 'slope_ast_3000',
    category: 'slope_assist',
    rarity: 'rare',
    icon: '🌠',
    title: '修行の極み',
    description: 'タマコロ（修行モード）で 3,000m に到達する',
  },
  {
    id: 'slope_ast_10000',
    category: 'slope_assist',
    rarity: 'epic',
    icon: '🌌',
    title: '一万メートルの境地',
    description: 'タマコロ（修行モード）で 10,000m（5桁台）に到達する',
  },
  {
    id: 'slope_ast_50000',
    category: 'slope_assist',
    rarity: 'epic',
    icon: '⚡',
    title: '音速スロープの求道者',
    description: 'タマコロ（修行モード）で 50,000m に到達する',
  },
  {
    id: 'slope_ast_100000',
    category: 'slope_assist',
    rarity: 'legendary',
    icon: '👑',
    title: '十万メートルの伝説',
    description: 'タマコロ（修行モード）で 100,000m（6桁台）に到達する',
  },
  {
    id: 'slope_ast_gimmick',
    category: 'slope_assist',
    rarity: 'rare',
    icon: '✨',
    title: 'ギミックマスター',
    description: '修行モードの1プレイ中にシールド防御とアイスブレーキの両方を発動する',
  },

  // 🟡 ナシパク (5種)
  {
    id: 'np_score_5000',
    category: 'nashipaku',
    rarity: 'common',
    icon: '🍐',
    title: 'ドットハンター',
    description: 'ナシパク（スコア）で 5,000pt に到達する',
  },
  {
    id: 'np_score_15000',
    category: 'nashipaku',
    rarity: 'rare',
    icon: '👻',
    title: '迷宮スイーパー',
    description: 'ナシパク（スコア）で 15,000pt に到達する',
  },
  {
    id: 'np_score_30000',
    category: 'nashipaku',
    rarity: 'legendary',
    icon: '👑',
    title: '黄金のナシパク王',
    description: 'ナシパク（スコア）で 30,000pt に到達する',
  },
  {
    id: 'np_time_clear',
    category: 'nashipaku',
    rarity: 'common',
    icon: '⏱️',
    title: 'スピードラン初完走',
    description: 'ナシパク（タイムアタック）を初めてクリアする',
  },
  {
    id: 'np_time_35s',
    category: 'nashipaku',
    rarity: 'epic',
    icon: '⚡',
    title: '音速クリア（35秒切り）',
    description: 'ナシパク（タイムアタック）を 35.00秒以内でクリアする',
  },

  // 🤝 マルチ・観戦 (2種)
  {
    id: 'icchi_clear',
    category: 'social',
    rarity: 'rare',
    icon: '🤝',
    title: '奇跡の全員一致',
    description: '『一致するまで終われまテン』で一致クリアを達成する',
  },
  {
    id: 'spectate_cheer',
    category: 'social',
    rarity: 'common',
    icon: '📣',
    title: '熱血サポーター',
    description: 'アーケード観戦画面からスタンプまたは応援コメントを送る',
  },
];

const ACHIEVEMENT_BY_ID = new Map<string, ArcadeAchievementDef>(
  ARCADE_ACHIEVEMENTS.map((a) => [a.id, a]),
);

export function getArcadeAchievementById(id: string): ArcadeAchievementDef | undefined {
  return ACHIEVEMENT_BY_ID.get(id);
}
