import type { PostType, SizeTier } from '../config/gameConfig';
import type { EquippedCosmetics } from '../config/rewards';

export interface UserProfile {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  equipped_cosmetics?: EquippedCosmetics;
  level: number;
  total_xp: number;
  total_login_days: number;
  current_streak: number;
  guild_verified_at: string | null;
  cooldown_remaining: number;
  today_xp_posts: number;
  daily_xp_limit: number;
}

export interface BoardPost {
  id: string;
  user_id: string;
  author_name: string;
  author_avatar_url?: string | null;
  author_cosmetics?: EquippedCosmetics;
  post_type: PostType;
  body_text: string;
  image_path: string | null;
  signed_image_url: string | null;
  size_tier: SizeTier;
  pos_x: number;
  pos_y: number;
  rotation: number;
  deco_id: string;
  z_index: number;
  meta: Record<string, unknown>;
  created_at: string;
}

export interface RecentLogItem {
  id: string;
  author_name: string;
  author_avatar_url?: string | null;
  author_cosmetics?: EquippedCosmetics;
  post_type: PostType;
  excerpt: string;
  created_at: string;
}

export interface RankingEntry {
  user_id: string;
  display_name: string;
  avatar_url?: string | null;
  equipped_cosmetics?: EquippedCosmetics;
  level: number;
  value: number;
  updated_at?: string;
}

export interface RankingsPayload {
  jst_month: string;
  total_xp: RankingEntry[];
  monthly_xp: RankingEntry[];
  total_login_days: RankingEntry[];
  current_streak: RankingEntry[];
}

export interface StorageBucketsBreakdown {
  post_media_bytes: number;
  post_media_count: number;
  board_archives_bytes: number;
  board_archives_count: number;
  icchi_drawings_bytes: number;
  icchi_drawings_count: number;
}

export interface StorageDbCounts {
  posts: number;
  archives: number;
  arcade_scores: number;
}

export interface StorageUsageInfo {
  used_bytes: number;
  limit_bytes: number;
  usage_percent: number;
  buckets?: StorageBucketsBreakdown;
  db_counts?: StorageDbCounts;
}

export interface BoardDataPayload {
  me: UserProfile;
  today_topic: {
    date_jst: string;
    text: string;
  };
  posts: BoardPost[];
  recent_logs: RecentLogItem[];
  rankings: RankingsPayload;
  latest_version: string;
  signed_url_expires_in: number;
  storage_usage?: StorageUsageInfo;
}

export interface ArchiveItem {
  id: string;
  snapshot_date_jst: string;
  storage_path: string;
  signed_url: string | null;
  post_count: number;
  caption: string;
  created_at: string;
}

export interface ChangelogEntry {
  id: string;
  version: string;
  release_date_jst: string;
  title: string;
  items: Array<{ category: string; system?: string; text: string }>;
  created_at: string;
}

export interface PortalSystemSummary {
  level: number;
  total_xp: number;
  sub_metric_label: string;
  sub_metric_value: string;
}

export interface PortalSummaryPayload {
  me: {
    user_id: string;
    display_name: string;
    avatar_url: string | null;
    logboard_level?: number;
    arcade_level?: number;
    live_level?: number;
    equipped_cosmetics?: EquippedCosmetics;
  };
  overall_rank?: number;
  latest_version: string;
  storage_usage?: StorageUsageInfo;
  systems: Record<string, PortalSystemSummary>;
}

export interface ArcadeProfileSummary {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  logboard_level?: number;
  equipped_cosmetics?: EquippedCosmetics;
  arcade_level: number;
  arcade_xp: number;
  total_plays: number;
  daily_xp_earned: number;
  daily_xp_limit: number;
}

export interface ArcadeGameBest {
  best_score: number;
  best_duration_ms?: number;
  play_count: number;
  achieved_at: string;
}

export interface ArcadeRankingEntry {
  user_id: string;
  display_name: string;
  avatar_url?: string | null;
  equipped_cosmetics?: EquippedCosmetics;
  arcade_level: number;
  value: number;
  best_duration_ms?: number;
  achieved_at?: string;
}

export interface ArcadeAchievementUnlock {
  achievement_id: string;
  unlocked_at: string;
}

export interface ArcadeDashboardPayload {
  me: ArcadeProfileSummary;
  my_bests: Record<string, ArcadeGameBest>;
  game_id: string;
  game_ranking: ArcadeRankingEntry[];
  level_ranking: ArcadeRankingEntry[];
  my_achievements?: ArcadeAchievementUnlock[];
  achievement_holders?: Record<string, number>;
}

export interface ArcadeSessionPayload {
  session_id: string;
  game_id: string;
  issued_at: string;
}

export interface ArcadeSubmitResult {
  score: number;
  best_score: number;
  is_new_best: boolean;
  gained_xp: number;
  base_xp: number;
  first_play_bonus_xp: number;
  new_best_bonus_xp: number;
  daily_xp_capped: boolean;
  daily_xp_earned: number;
  daily_xp_limit: number;
  leveled_up: boolean;
  old_level: number;
  new_level: number;
  arcade_xp: number;
}

export type LogboardViewMode = 'normal' | 'setlog' | 'twitter';

export type PostBoardMode = LogboardViewMode | 'setlog_reply';

export interface DraftPost {
  post_type: PostType;
  body_text: string;
  size_tier: SizeTier;
  pos_x: number;
  pos_y: number;
  rotation: number;
  deco_id: string;
  file?: File;
  previewUrl?: string;
  usedPens?: string[];
  boardMode?: PostBoardMode;
  capturedAtIso?: string;
  capturedTimeLabel?: string;
  replyToPostId?: string;
  replyToAuthor?: string;
  setlogTargetUserId?: string;
  setlogDayJst?: string;
  setlogSlotHour?: number;
  returnToMode?: LogboardViewMode;
}

export interface SetlogMemberSummary {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  level: number;
  equipped_cosmetics?: EquippedCosmetics;
}

export interface SetlogSlotMemo {
  id: string;
  user_id: string;
  setlog_day_jst: string;
  slot_hour: number;
  memo_text: string;
  updated_at: string;
}

export type SetlogStampId = 'clap' | 'pear' | 'sparkle' | 'coffee' | 'zzz_moon' | 'fire';

export interface SetlogInteractionItem {
  id: string;
  target_user_id: string;
  setlog_day_jst: string;
  slot_hour: number;
  actor_user_id: string;
  actor_name: string;
  actor_avatar_url: string | null;
  kind: 'stamp' | 'comment';
  stamp_id: SetlogStampId | null;
  comment_text: string;
  created_at: string;
}

export interface SetlogTimetablePayload {
  day_jst: string;
  today_day_jst: string;
  current_slot_hour: number;
  members: SetlogMemberSummary[];
  posts: BoardPost[];
  replies?: BoardPost[];
  memos: SetlogSlotMemo[];
  interactions: SetlogInteractionItem[];
}

export interface PostRewards {
  post_xp: number;
  login_bonus_xp: number;
  total_gained_xp: number;
  daily_xp_capped: boolean;
  today_xp_posts: number;
  daily_xp_limit: number;
  is_first_today: boolean;
  leveled_up: boolean;
  old_level: number;
  new_level: number;
  total_xp: number;
  total_login_days: number;
  current_streak: number;
  cooldown_seconds: number;
}
