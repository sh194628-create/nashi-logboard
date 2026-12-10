// src/config/arcadeAchievements.ts
// 梨Arcade 激ムズ実績（アチーブメント）マスターカタログ（全33種）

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
    id: 'arc_plays_50',
    category: 'overall',
    rarity: 'rare',
    icon: '🔥',
    title: 'ゲーセンの常連',
    description: '梨Arcadeを通算 50回 プレイする',
  },
  {
    id: 'arc_plays_200',
    category: 'overall',
    rarity: 'epic',
    icon: '💢',
    title: '200クレジットの狂気',
    description: '梨Arcadeを通算 200回 プレイする',
  },
  {
    id: 'arc_plays_500',
    category: 'overall',
    rarity: 'legendary',
    icon: '💀',
    title: '廃人ゲーマーの境地',
    description: '梨Arcadeを通算 500回 プレイする',
  },
  {
    id: 'arc_lv_25',
    category: 'overall',
    rarity: 'rare',
    icon: '⚡',
    title: 'ネオンの挑戦者',
    description: 'Arcade Lv.25 に到達する',
  },
  {
    id: 'arc_lv_60',
    category: 'overall',
    rarity: 'epic',
    icon: '💎',
    title: 'アーケードの鬼',
    description: 'Arcade Lv.60 に到達する',
  },
  {
    id: 'arc_lv_100',
    category: 'overall',
    rarity: 'legendary',
    icon: '👑',
    title: '梨Arcade 完全制覇',
    description: 'Arcade Lv.100（カンスト）に到達する',
  },
  {
    id: 'arc_all_games',
    category: 'overall',
    rarity: 'epic',
    icon: '🌈',
    title: '全筐体完全制覇',
    description: 'タマコロ（通常＆修行）・ナシパク（スコア＆タイム）・終われまテンの全モードで記録を残す',
  },

  // 🟢 タマコロ通常モード (9種：距離5種＋韋駄天スピードラン4種)
  {
    id: 'slope_std_2500',
    category: 'slope_normal',
    rarity: 'common',
    icon: '🟢',
    title: '二千五百メートルの洗礼',
    description: 'タマコロ（通常モード）で 2,500m に到達する',
  },
  {
    id: 'slope_std_5000',
    category: 'slope_normal',
    rarity: 'rare',
    icon: '💨',
    title: '五千メートルの修羅',
    description: 'タマコロ（通常モード）で 5,000m に到達する',
  },
  {
    id: 'slope_std_10000',
    category: 'slope_normal',
    rarity: 'epic',
    icon: '🔥',
    title: '通常一万メートルの壁',
    description: 'ギミック無しのタマコロ（通常モード）で 10,000m（5桁台）に到達する',
  },
  {
    id: 'slope_std_20000',
    category: 'slope_normal',
    rarity: 'legendary',
    icon: '🌌',
    title: '二万メートルの神域',
    description: 'ギミック無しのタマコロ（通常モード）で 20,000m に到達する',
  },
  {
    id: 'slope_std_30000',
    category: 'slope_normal',
    rarity: 'legendary',
    icon: '👑',
    title: '三万メートルの伝説',
    description: 'ギミック無しのタマコロ（通常モード）で 30,000m に到達する',
  },
  {
    id: 'slope_std_speed_1000',
    category: 'slope_normal',
    rarity: 'rare',
    icon: '⚡',
    title: '韋駄天・初段（1km 34.5秒切り）',
    description: '通常モードで 1,000m地点を 34.50秒以内 に通過する（達成後も完走OK）',
  },
  {
    id: 'slope_std_speed_2000',
    category: 'slope_normal',
    rarity: 'epic',
    icon: '🌩️',
    title: '韋駄天・中伝（2km 58.8秒切り）',
    description: '通常モードで 2,000m地点を 58.80秒以内 に通過する（達成後も完走OK）',
  },
  {
    id: 'slope_std_speed_5000',
    category: 'slope_normal',
    rarity: 'epic',
    icon: '☄️',
    title: '韋駄天・免許皆伝（5km 2分11秒切り）',
    description: '通常モードで 5,000m地点を 2分11.00秒以内 に通過する（達成後も完走OK）',
  },
  {
    id: 'slope_std_speed_10000',
    category: 'slope_normal',
    rarity: 'legendary',
    icon: '🌠',
    title: '韋駄天・神速（10km 4分11.5秒切り）',
    description: '通常モードで 10,000m地点を 4分11.50秒以内 に通過する（加速パッド必須の極限ラン）',
  },

  // 🛡️ タマコロ修行モード (6種)
  {
    id: 'slope_ast_5000',
    category: 'slope_assist',
    rarity: 'common',
    icon: '🛡️',
    title: '修行の門出',
    description: 'タマコロ（修行モード）で 5,000m に到達する',
  },
  {
    id: 'slope_ast_25000',
    category: 'slope_assist',
    rarity: 'rare',
    icon: '🚀',
    title: '二万五千メートルの試練',
    description: 'タマコロ（修行モード）で 25,000m に到達する',
  },
  {
    id: 'slope_ast_100000',
    category: 'slope_assist',
    rarity: 'epic',
    icon: '🌌',
    title: '十万メートルの覇者',
    description: 'タマコロ（修行モード）で 100,000m（6桁台）に到達する',
  },
  {
    id: 'slope_ast_250000',
    category: 'slope_assist',
    rarity: 'legendary',
    icon: '🔥',
    title: '二十五万メートルの鉄人',
    description: 'タマコロ（修行モード）で 250,000m に到達する',
  },
  {
    id: 'slope_ast_500000',
    category: 'slope_assist',
    rarity: 'legendary',
    icon: '👑',
    title: '五十万メートルの超越者',
    description: 'タマコロ（修行モード）で 500,000m に到達する',
  },
  {
    id: 'slope_ast_gimmick_10',
    category: 'slope_assist',
    rarity: 'epic',
    icon: '✨',
    title: 'ギミック完全支配',
    description: '修行モードの1プレイ中にシールド防御10回以上 ＆ アイスブレーキ10回以上を達成する',
  },

  // 🟡 ナシパク (7種)
  {
    id: 'np_score_15000',
    category: 'nashipaku',
    rarity: 'common',
    icon: '🍐',
    title: '迷宮の狩人',
    description: 'ナシパク（スコア）で 15,000pt に到達する',
  },
  {
    id: 'np_score_40000',
    category: 'nashipaku',
    rarity: 'rare',
    icon: '👻',
    title: 'ゴーストバスター',
    description: 'ナシパク（スコア）で 40,000pt に到達する',
  },
  {
    id: 'np_score_80000',
    category: 'nashipaku',
    rarity: 'epic',
    icon: '💀',
    title: '迷宮の悪魔',
    description: 'ナシパク（スコア）で 80,000pt に到達する',
  },
  {
    id: 'np_score_150000',
    category: 'nashipaku',
    rarity: 'legendary',
    icon: '👑',
    title: '黄金のナシパク神',
    description: 'ナシパク（スコア）で 150,000pt に到達する',
  },
  {
    id: 'np_time_32s',
    category: 'nashipaku',
    rarity: 'rare',
    icon: '⏱️',
    title: '32秒の壁突破',
    description: 'ナシパク（タイムアタック）を 32.00秒以内でクリアする',
  },
  {
    id: 'np_time_29s',
    category: 'nashipaku',
    rarity: 'epic',
    icon: '⚡',
    title: '音速の迷宮走者',
    description: 'ナシパク（タイムアタック）を 29.00秒以内でクリアする',
  },
  {
    id: 'np_time_26s',
    category: 'nashipaku',
    rarity: 'legendary',
    icon: '🌠',
    title: '理論値への挑戦（26.5秒切り）',
    description: 'ナシパク（タイムアタック）を 26.50秒以内でクリアする',
  },

  // 🤝 マルチ・観戦 (3種)
  {
    id: 'icchi_clear_3',
    category: 'social',
    rarity: 'rare',
    icon: '🤝',
    title: '奇跡の連続一致',
    description: '『一致するまで終われまテン』で通算 3回 一致クリアを達成する',
  },
  {
    id: 'icchi_clear_10',
    category: 'social',
    rarity: 'epic',
    icon: '🔮',
    title: '読心術の達人',
    description: '『一致するまで終われまテン』で通算 10回 一致クリアを達成する',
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
