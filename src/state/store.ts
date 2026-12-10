import { DISPLAY_VERSION } from '../config/version';
import type {
  BoardDataPayload,
  BoardPost,
  DraftPost,
  LogboardViewMode,
  RankingsPayload,
  RecentLogItem,
  StorageUsageInfo,
  UserProfile,
} from '../types/models';

export type AuthScreenState =
  | { status: 'loading'; message: string }
  | { status: 'unauthenticated'; notice?: string }
  | { status: 'forbidden'; reason: string; allowReauth: boolean }
  | { status: 'authenticated' };

export type RankingTab = 'total_xp' | 'monthly_xp' | 'total_login_days' | 'current_streak';
export type SidebarTab = 'logs' | 'rankings';

export interface AppState {
  auth: AuthScreenState;
  me: UserProfile | null;
  todayTopic: { date_jst: string; text: string } | null;
  posts: BoardPost[];
  recentLogs: RecentLogItem[];
  rankings: RankingsPayload | null;
  storageUsage: StorageUsageInfo | null;
  latestVersion: string;
  inspectedPostId: string | null;
  draft: DraftPost | null;
  boardViewMode: LogboardViewMode;
  sidebarTab: SidebarTab;
  rankingTab: RankingTab;
  cooldownRemaining: number;
  signedUrlFetchedAt: number;
  signedUrlTtlSeconds: number;
  submitting: boolean;
}

type Listener = () => void;

const READ_VERSION_KEY = 'nashi_logboard_last_read_version';

const initialState: AppState = {
  auth: { status: 'loading', message: 'セッションを確認しています...' },
  me: null,
  todayTopic: null,
  posts: [],
  recentLogs: [],
  rankings: null,
  storageUsage: null,
  latestVersion: DISPLAY_VERSION,
  inspectedPostId: null,
  draft: null,
  boardViewMode: 'normal',
  sidebarTab: 'logs',
  rankingTab: 'total_xp',
  cooldownRemaining: 0,
  signedUrlFetchedAt: 0,
  signedUrlTtlSeconds: 600,
  submitting: false,
};

let state: AppState = { ...initialState };
const listeners = new Set<Listener>();

export function getState(): AppState {
  return state;
}

export function setState(patch: Partial<AppState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) {
    listener();
  }
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function hydrateBoardData(data: BoardDataPayload): void {
  setState({
    auth: { status: 'authenticated' },
    me: data.me,
    todayTopic: data.today_topic,
    posts: data.posts,
    recentLogs: data.recent_logs,
    rankings: data.rankings,
    storageUsage: data.storage_usage ?? null,
    latestVersion: data.latest_version,
    cooldownRemaining: data.me.cooldown_remaining,
    signedUrlFetchedAt: Date.now(),
    signedUrlTtlSeconds: data.signed_url_expires_in,
  });
}

export function resetAppState(auth: AuthScreenState): void {
  if (state.draft?.previewUrl) {
    URL.revokeObjectURL(state.draft.previewUrl);
  }
  state = { ...initialState, auth };
  for (const listener of listeners) {
    listener();
  }
}

export function hasUnreadChangelog(): boolean {
  try {
    const readVer = localStorage.getItem(READ_VERSION_KEY);
    return readVer !== state.latestVersion;
  } catch {
    return false;
  }
}

export function markChangelogAsRead(): void {
  try {
    localStorage.setItem(READ_VERSION_KEY, state.latestVersion);
  } catch {
    // localStorage 不可環境では無視
  }
}
