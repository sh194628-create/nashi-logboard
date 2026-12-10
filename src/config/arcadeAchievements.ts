// src/config/arcadeAchievements.ts
// 梨Arcade 激ムズ実績（アチーブメント）マスターカタログ（全34種・全件物理理論上達成可能＆最高レア極難）
// ・「速さの⚡韋駄天モード」vs「耐久の🛡️修行モード」の明確な差別化設計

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
  slope_normal: '⚡ タマコロ韋駄天',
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
    description: 'タマコロ（韋駄天＆修行）・ナシパク（スコア＆タイム）・終われまテンの全モードで記録を残す',
  },

  // ⚡ タマコロ韋駄天モード (8種：速さ＆ノーガード精密突破特化)
  {
    id: 'slope_std_3000',
    category: 'slope_normal',
    rarity: 'common',
    icon: '⚡',
    title: '韋駄天の門出',
    description: 'タマコロ（韋駄天モード）で 3,000m に到達する',
  },
  {
    id: 'slope_std_10000',
    category: 'slope_normal',
    rarity: 'rare',
    icon: '🔥',
    title: 'ノーガード一万メートル',
    description: 'シールド無しの韋駄天モードで 10,000m（5桁台）に到達する',
  },
  {
    id: 'slope_std_25000',
    category: 'slope_normal',
    rarity: 'epic',
    icon: '🌌',
    title: '二万五千メートルの修羅',
    description: '韋駄天モードで 25,000m（約10分半ノーミス）に到達する',
  },
  {
    id: 'slope_std_speed_1000',
    category: 'slope_normal',
    rarity: 'rare',
    icon: '💨',
    title: '韋駄天・初段（1km 34.8秒切り）',
    description: '韋駄天モードで 1,000m地点を 34.80秒以内 に通過する（達成後も完走OK）',
  },
  {
    id: 'slope_std_speed_2000',
    category: 'slope_normal',
    rarity: 'epic',
    icon: '⚡',
    title: '韋駄天・中伝（2km 59.0秒切り）',
    description: '韋駄天モードで 2,000m地点を 59.00秒以内 に通過する（達成後も完走OK）',
  },
  {
    id: 'slope_std_speed_5000',
    category: 'slope_normal',
    rarity: 'epic',
    icon: '☄️',
    title: '韋駄天・免許皆伝（5km 2分11.5秒切り）',
    description: '韋駄天モードで 5,000m地点を 2分11.50秒以内 に通過する（達成後も完走OK）',
  },
  {
    id: 'slope_std_speed_10000',
    category: 'slope_normal',
    rarity: 'legendary',
    icon: '🌠',
    title: '韋駄天・神速（10km 4分12秒切り）',
    description: '韋駄天モードで 10,000m地点を 4分12.00秒以内 に通過する（加速パッド必須の極限スピードラン）',
  },
  {
    id: 'slope_std_speed_20000',
    category: 'slope_normal',
    rarity: 'legendary',
    icon: '👑',
    title: '韋駄天覇王（20km 8分14秒切り）',
    description: '韋駄天モードで 20,000m地点を 8分14.00秒以内 に通過する（ノーミス＋加速パッド狙い撃ちの頂点）',
  },

  // 🛡️ タマコロ修行モード (8種：超耐久＆ギミック運用特化)
  {
    id: 'slope_ast_10000',
    category: 'slope_assist',
    rarity: 'common',
    icon: '🛡️',
    title: '修行の門出',
    description: 'タマコロ（修行モード）で 10,000m（5桁台）に到達する',
  },
  {
    id: 'slope_ast_50000',
    category: 'slope_assist',
    rarity: 'rare',
    icon: '🚀',
    title: '五万メートルの試練',
    description: 'タマコロ（修行モード）で 50,000m に到達する',
  },
  {
    id: 'slope_ast_150000',
    category: 'slope_assist',
    rarity: 'epic',
    icon: '🌌',
    title: '十五万メートルの鉄人',
    description: 'タマコロ（修行モード）で 150,000m（6桁台上位）に到達する',
  },
  {
    id: 'slope_ast_300000',
    category: 'slope_assist',
    rarity: 'legendary',
    icon: '🔥',
    title: '三十万メートルの求道者',
    description: 'タマコロ（修行モード）で 300,000m に到達する（約2時間半の超耐久）',
  },
  {
    id: 'slope_ast_500000',
    category: 'slope_assist',
    rarity: 'legendary',
    icon: '👑',
    title: '五十万メートルの超越者',
    description: 'タマコロ（修行モード）で 500,000m に到達する（約4時間の修行極致）',
  },
  {
    id: 'slope_ast_endure_60m',
    category: 'slope_assist',
    rarity: 'epic',
    icon: '⏳',
    title: '一時間耐久の修験者',
    description: '修行モードの1プレイで 60分以上（3,600秒以上） 生き残る',
  },
  {
    id: 'slope_ast_gimmick_15',
    category: 'slope_assist',
    rarity: 'epic',
    icon: '✨',
    title: 'ギミックマスター',
    description: '修行モードの1プレイ中にシールド防御15回以上 ＆ アイスブレーキ15回以上を達成する',
  },
  {
    id: 'slope_ast_gimmick_30',
    category: 'slope_assist',
    rarity: 'legendary',
    icon: '💠',
    title: 'ギミック完全支配者',
    description: '修行モードの1プレイ中にシールド防御30回以上 ＆ アイスブレーキ30回以上を達成する',
  },

  // 🟡 ナシパク (7種)
  {
    id: 'np_score_20000',
    category: 'nashipaku',
    rarity: 'common',
    icon: '🍐',
    title: '迷宮の狩人',
    description: 'ナシパク（スコア）で 20,000pt に到達する',
  },
  {
    id: 'np_score_50000',
    category: 'nashipaku',
    rarity: 'rare',
    icon: '👻',
    title: 'ゴーストバスター',
    description: 'ナシパク（スコア）で 50,000pt に到達する',
  },
  {
    id: 'np_score_100000',
    category: 'nashipaku',
    rarity: 'epic',
    icon: '💀',
    title: '迷宮の悪魔（10万pt）',
    description: 'ナシパク（スコア）で 100,000pt に到達する',
  },
  {
    id: 'np_score_200000',
    category: 'nashipaku',
    rarity: 'legendary',
    icon: '👑',
    title: '黄金のナシパク神（20万pt）',
    description: 'ナシパク（スコア）で 200,000pt に到達する',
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
    id: 'np_time_30s',
    category: 'nashipaku',
    rarity: 'epic',
    icon: '⚡',
    title: '30秒切りの迷宮走者',
    description: 'ナシパク（タイムアタック）を 30.00秒以内でクリアする',
  },
  {
    id: 'np_time_28_8s',
    category: 'nashipaku',
    rarity: 'legendary',
    icon: '🌠',
    title: '理論値への挑戦（28.8秒切り）',
    description: 'ナシパク（タイムアタック）を 28.80秒以内でクリアする（最短級ノンストップルート）',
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
