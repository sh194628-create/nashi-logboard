import '@fontsource-variable/noto-sans-jp';
import './styles/main.css';
import './styles/portal-arcade.css';
import {
  captureUrlTargetBeforeAuth,
  getAppDefinition,
  readExplicitAppFromUrl,
  resolveTargetAppFromUrlOrDefault,
  updateHistoryForApp,
  type NashiAppId,
} from './config/apps';
import { isEnvConfigured } from './config/env';
import {
  clearStoredAuthSession,
  getSessionWithTimeout,
  getSupabaseClient,
  signOut,
} from './api/supabaseClient';
import {
  ApiError,
  createPost,
  fetchBoardData,
  refreshMediaUrls,
  verifyMembership,
} from './api/edgeApi';
import { fetchArcadeDashboard, fetchPortalSummary } from './api/portalArcadeApi';
import { startBoardRealtime, type BoardRealtimeHandle } from './api/realtime';
import {
  getState,
  hasUnreadChangelog,
  hydrateBoardData,
  resetAppState,
  setState,
  subscribe,
} from './state/store';
import type {
  ArcadeDashboardPayload,
  BoardPost,
  DraftPost,
  PortalSummaryPayload,
} from './types/models';
import { clearChildren, el } from './utils/dom';
import { ensureBoardFontReady } from './utils/fonts';
import { runViewTransition } from './utils/modernUi';
import { getTheme, initTheme, toggleTheme } from './utils/theme';
import { renderLoginGate } from './features/auth/LoginGate';
import { createBoardCanvas, type BoardCanvasController } from './features/board/BoardCanvas';
import { renderInspectBar } from './features/board/InspectBar';
import { createFooterBar, type FooterBarController } from './features/composer/DraftToolbar';
import { renderTopicBanner } from './features/sidebar/TopicBanner';
import { renderStorageAlertBanner } from './features/sidebar/StorageAlertBanner';
import { renderSidebarContent } from './features/sidebar/SidebarContent';
import { renderHeaderBar } from './features/layout/HeaderBar';
import { launchConfetti, showToast } from './features/layout/ToastAndConfetti';
import {
  notifyServerLatestVersion,
  startAppUpdateWatcher,
} from './features/layout/UpdatePromptBanner';
import { getCachedCosmetics, setCachedCosmetics } from './config/rewards';
import { computeSetlogLogicalContext } from './api/setlogApi';
import { renderModeSwitcherBar } from './features/board-modes/ModeSwitcherBar';
import type { SetlogModeController } from './features/board-modes/SetlogModeView';
import type { TwitterModeController } from './features/board-modes/TwitterModeView';

// 起動時に保存済みテーマ（ライト / ダーク）を即時適用
initTheme();

// 未ログイン状態で ?app=logboard 等からアクセスされた場合もOAuth後に優先復元できるよう一時退避
captureUrlTargetBeforeAuth();

const rootEl = document.getElementById('app')!;

let activeApp: NashiAppId = 'logboard';
let mountedSubScreen: { appId: 'portal' | 'arcade' | 'live'; unmount: () => void } | null = null;
const IS_OBS_OVERLAY_BOOT =
  new URLSearchParams(window.location.search).get('overlay') === 'live';
let pendingInitialPortalSummary: PortalSummaryPayload | null = null;
let pendingInitialArcadeDashboard: ArcadeDashboardPayload | null = null;
let navigationSeq = 0;
let autoChangelogPrompted = false;

let boardCanvas: BoardCanvasController | null = null;
let footerBar: FooterBarController | null = null;
let setlogView: SetlogModeController | null = null;
let setlogLoading = false;
let twitterView: TwitterModeController | null = null;
let twitterLoading = false;
let realtimeHandle: BoardRealtimeHandle | null = null;
let realtimeConnected = false;

let shellMounted = false;
let headerSlot: HTMLElement | null = null;
let modeSwitcherSlot: HTMLElement | null = null;
let normalModeColumnEl: HTMLElement | null = null;
let setlogModeSlot: HTMLElement | null = null;
let twitterModeSlot: HTMLElement | null = null;
let topicSlot: HTMLElement | null = null;
let storageAlertSlot: HTMLElement | null = null;
let inspectSlot: HTMLElement | null = null;
let sidebarSlot: HTMLElement | null = null;

let prevHeaderKey = '';
let prevModeSwitcherKey = '';
let prevTopicKey = '';
let prevStorageAlertKey = '';
let prevInspectKey = '';
let prevSidebarKey = '';

let newlyStampedId: string | null = null;
let lastUrlRefreshMs = 0;
let lastLocalCommitMs = 0;
let silentSyncInFlight = false;

// クールタイム1秒カウントダウン
window.setInterval(() => {
  const st = getState();
  if (st.cooldownRemaining > 0) {
    setState({ cooldownRemaining: st.cooldownRemaining - 1 });
  }
}, 1000);

function updateDocumentTitle(appId: NashiAppId): void {
  const def = getAppDefinition(appId);
  document.title = `${def.name} — 梨Inc.`;
}

function stopRealtimeIfRunning(): void {
  if (realtimeHandle) {
    realtimeHandle.stop();
    realtimeHandle = null;
  }
  realtimeConnected = false;
}

function destroySubScreenIfMounted(): void {
  if (mountedSubScreen) {
    mountedSubScreen.unmount();
    mountedSubScreen = null;
  }
}

function destroyAuthenticatedShell(): void {
  stopRealtimeIfRunning();
  if (boardCanvas) {
    boardCanvas.destroy();
    boardCanvas = null;
  }
  if (setlogView) {
    setlogView.destroy();
    setlogView = null;
  }
  setlogLoading = false;
  if (twitterView) {
    twitterView.destroy();
    twitterView = null;
  }
  twitterLoading = false;
  footerBar = null;
  shellMounted = false;
  headerSlot = null;
  modeSwitcherSlot = null;
  normalModeColumnEl = null;
  setlogModeSlot = null;
  twitterModeSlot = null;
  topicSlot = null;
  storageAlertSlot = null;
  inspectSlot = null;
  sidebarSlot = null;
  prevHeaderKey = '';
  prevModeSwitcherKey = '';
  prevTopicKey = '';
  prevStorageAlertKey = '';
  prevInspectKey = '';
  prevSidebarKey = '';
}

function destroyAllAuthenticatedViews(): void {
  destroySubScreenIfMounted();
  destroyAuthenticatedShell();
}

// 仮配置や操作を邪魔せずに他メンバーの新規投稿をリアルタイム反映する
async function syncBoardSilently(): Promise<void> {
  if (silentSyncInFlight || activeApp !== 'logboard') return;
  if (Date.now() - lastLocalCommitMs < 4000) return;
  const before = getState();
  if (before.auth.status !== 'authenticated' || !before.me || before.submitting) return;

  silentSyncInFlight = true;
  try {
    const data = await fetchBoardData();
    const cur = getState();
    if (cur.auth.status !== 'authenticated' || activeApp !== 'logboard') return;

    const prevIds = new Set(cur.posts.map((p) => p.id));
    const addedPosts = data.posts.filter((p) => !prevIds.has(p.id));

    if (addedPosts.length > 0) {
      const latestAdded = addedPosts[addedPosts.length - 1];
      newlyStampedId = latestAdded.id;
      if (cur.me && latestAdded.user_id !== cur.me.user_id) {
        showToast(`${latestAdded.author_name}さんが新しくボードに貼りました！`, 'info', 2800);
      }
    }

    const postsChanged =
      addedPosts.length > 0 || cur.posts.length !== data.posts.length;

    setState({
      todayTopic: data.today_topic,
      posts: postsChanged ? data.posts : cur.posts,
      recentLogs: data.recent_logs,
      rankings: data.rankings,
      storageUsage: data.storage_usage ?? cur.storageUsage,
      latestVersion: data.latest_version,
      signedUrlFetchedAt: postsChanged ? Date.now() : cur.signedUrlFetchedAt,
      signedUrlTtlSeconds: data.signed_url_expires_in,
    });
  } catch (err) {
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
      handleAuthError(err);
    }
  } finally {
    silentSyncInFlight = false;
  }
}

function ensureRealtimeStarted(): void {
  if (realtimeHandle || activeApp !== 'logboard') return;
  realtimeHandle = startBoardRealtime({
    onRemoteChange: () => void syncBoardSilently(),
    onStatusChange: (connected) => {
      if (realtimeConnected !== connected) {
        realtimeConnected = connected;
        prevHeaderKey = '';
        renderApp();
      }
    },
  });
}

async function handleExpiredMediaUrls(): Promise<void> {
  if (activeApp !== 'logboard') return;
  const now = Date.now();
  if (now - lastUrlRefreshMs < 15_000) return;
  lastUrlRefreshMs = now;

  const st = getState();
  const paths = st.posts
    .map((p) => p.image_path)
    .filter((p): p is string => Boolean(p));
  if (paths.length === 0) return;

  try {
    const res = await refreshMediaUrls(paths, 'post-media');
    const updated = st.posts.map((p) =>
      p.image_path && res.urls[p.image_path]
        ? { ...p, signed_image_url: res.urls[p.image_path] }
        : p,
    );
    setState({
      posts: updated,
      signedUrlFetchedAt: Date.now(),
      signedUrlTtlSeconds: res.expires_in,
    });
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      handleAuthError(err);
    }
  }
}

function handleAuthError(err: ApiError): void {
  destroyAllAuthenticatedViews();
  document.title = '梨LogBoard — 梨Inc.';

  if (err.code === 'NOT_GUILD_MEMBER' || err.code === 'ACCESS_DENIED') {
    resetAppState({
      status: 'forbidden',
      reason:
        '対象Discordサーバーへの所属が確認できませんでした。サーバー参加者のみ梨システムを利用できます。',
      allowReauth: false,
    });
    return;
  }
  if (
    err.code === 'MEMBERSHIP_EXPIRED' ||
    err.code === 'REAUTH_REQUIRED' ||
    err.code === 'MEMBERSHIP_UNVERIFIED'
  ) {
    resetAppState({
      status: 'forbidden',
      reason:
        'メンバー所属確認の有効期限が切れました。セキュリティ保護のため、もう一度Discordでログインして所属を再確認してください。',
      allowReauth: true,
    });
    return;
  }
  if (err.code === 'ORIGIN_NOT_ALLOWED') {
    resetAppState({
      status: 'unauthenticated',
      notice:
        '接続元のURLがサーバー設定（ALLOWED_ORIGINS）で許可されていません。管理者に設定を確認してください。',
    });
    return;
  }
  resetAppState({
    status: 'unauthenticated',
    notice: `ログイン処理に失敗しました（${err.code}）。もう一度ログインしてください。`,
  });
}

function maybeAutoOpenUnreadChangelog(): void {
  if (IS_OBS_OVERLAY_BOOT || autoChangelogPrompted) return;
  if (getState().auth.status !== 'authenticated') return;
  if (!hasUnreadChangelog()) return;
  autoChangelogPrompted = true;
  window.setTimeout(() => {
    if (getState().auth.status !== 'authenticated' || !hasUnreadChangelog()) return;
    void import('./features/changelog/ChangelogModal').then(({ openChangelogModal }) =>
      openChangelogModal(
        () => {
          prevHeaderKey = '';
          renderApp();
        },
        { mode: 'whats_new' },
      ),
    );
  }, 350);
}

/**
 * 初期起動時：対象システムに必要な最小APIのみを呼び出して所属検証と初期表示を完了させる（無料枠節約＆Fail-Closed両立）
 */
async function authenticateAndEnterInitialApp(
  targetApp: NashiAppId,
  providerToken?: string | null,
): Promise<void> {
  const runTargetFetch = async () => {
    if (targetApp === 'logboard') {
      setState({ auth: { status: 'loading', message: 'ボードを読み込んでいます...' } });
      const [data] = await Promise.all([fetchBoardData(), ensureBoardFontReady()]);
      activeApp = 'logboard';
      updateDocumentTitle('logboard');
      updateHistoryForApp('logboard', 'replace');
      hydrateBoardData(data);
      ensureRealtimeStarted();
      return;
    }

    if (targetApp === 'portal') {
      setState({ auth: { status: 'loading', message: '梨Portal を準備しています...' } });
      try {
        const summary = await fetchPortalSummary();
        pendingInitialPortalSummary = summary;
        activeApp = 'portal';
        updateDocumentTitle('portal');
        updateHistoryForApp('portal', 'replace');
        setState({
          auth: { status: 'authenticated' },
          latestVersion: summary.latest_version || getState().latestVersion,
        });
        return;
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          throw err;
        }
        // DBマイグレーション未適用時でも正規メンバー確認だけは get-board-data で担保してPortalを表示
        const fallbackBoard = await fetchBoardData();
        activeApp = 'portal';
        updateDocumentTitle('portal');
        updateHistoryForApp('portal', 'replace');
        hydrateBoardData(fallbackBoard);
        return;
      }
    }

    if (targetApp === 'live') {
      setState({ auth: { status: 'loading', message: '梨Live を準備しています...' } });
      try {
        const summary = await fetchPortalSummary();
        activeApp = 'live';
        updateDocumentTitle('live');
        updateHistoryForApp('live', 'replace');
        setState({
          auth: { status: 'authenticated' },
          latestVersion: summary.latest_version || getState().latestVersion,
        });
        return;
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          throw err;
        }
        const fallbackBoard = await fetchBoardData();
        activeApp = 'live';
        updateDocumentTitle('live');
        updateHistoryForApp('live', 'replace');
        hydrateBoardData(fallbackBoard);
        return;
      }
    }

    // targetApp === 'arcade'
    setState({ auth: { status: 'loading', message: '梨Arcade を準備しています...' } });
    try {
      const dash = await fetchArcadeDashboard('slope_nashi');
      pendingInitialArcadeDashboard = dash;
      activeApp = 'arcade';
      updateDocumentTitle('arcade');
      updateHistoryForApp('arcade', 'replace');
      setState({ auth: { status: 'authenticated' } });
      return;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        throw err;
      }
      const fallbackBoard = await fetchBoardData();
      activeApp = 'arcade';
      updateDocumentTitle('arcade');
      updateHistoryForApp('arcade', 'replace');
      hydrateBoardData(fallbackBoard);
    }
  };

  try {
    if (providerToken) {
      setState({ auth: { status: 'loading', message: 'Discord サーバー所属を確認しています...' } });
      await verifyMembership(providerToken);
    }
    await runTargetFetch();
    maybeAutoOpenUnreadChangelog();
  } catch (err) {
    if (err instanceof ApiError) {
      if (
        (err.code === 'MEMBERSHIP_EXPIRED' || err.code === 'MEMBERSHIP_UNVERIFIED') &&
        providerToken
      ) {
        try {
          await verifyMembership(providerToken);
          await runTargetFetch();
          maybeAutoOpenUnreadChangelog();
          return;
        } catch (retryErr) {
          if (retryErr instanceof ApiError) {
            handleAuthError(retryErr);
            return;
          }
        }
      }
      handleAuthError(err);
      return;
    }
    resetAppState({
      status: 'unauthenticated',
      notice: '通信エラーが発生しました。時間をおいて再度お試しください。',
    });
  }
}

/**
 * 認証済み状態で梨Portal / 梨LogBoard / 梨Arcade間を安全に切り替える（前画面のイベント・WebGL完全解放）
 */
async function navigateToApp(
  nextApp: NashiAppId,
  historyMode: 'push' | 'replace' = 'push',
): Promise<void> {
  const st = getState();
  if (st.auth.status !== 'authenticated') return;

  // 仮配置中のプレビューURLがあれば安全に解放
  if (st.draft?.previewUrl) {
    URL.revokeObjectURL(st.draft.previewUrl);
    setState({ draft: null });
  }

  const seq = ++navigationSeq;
  activeApp = nextApp;
  updateDocumentTitle(nextApp);
  updateHistoryForApp(nextApp, historyMode);

  if (nextApp === 'logboard') {
    destroySubScreenIfMounted();
    // まだ一度もボードデータを取得していなければオンデマンド取得
    if (!getState().me) {
      clearChildren(rootEl);
      rootEl.appendChild(
        renderLoginGate({ status: 'loading', message: '梨LogBoard を読み込んでいます...' }),
      );
      try {
        const [data] = await Promise.all([fetchBoardData(), ensureBoardFontReady()]);
        if (seq !== navigationSeq) return;
        hydrateBoardData(data);
        ensureRealtimeStarted();
      } catch (err) {
        if (err instanceof ApiError) {
          handleAuthError(err);
        } else {
          showToast('ボードの読み込みに失敗しました。', 'error');
        }
      }
      return;
    }

    renderApp();
    ensureRealtimeStarted();
    void syncBoardSilently();
    return;
  }

  // Portal または Arcade へ移動する際は LogBoard のシェル＆Realtimeを完全停止
  destroyAuthenticatedShell();
  destroySubScreenIfMounted();

  if (nextApp === 'portal') {
    const mod = await import('./features/portal/PortalScreen');
    if (seq !== navigationSeq || getState().auth.status !== 'authenticated') return;
    const initSummary = pendingInitialPortalSummary;
    pendingInitialPortalSummary = null;
    const handle = mod.mountPortalScreen(
      rootEl,
      {
        onNavigateApp: (target) => void navigateToApp(target, 'push'),
        onAuthError: handleAuthError,
        onLogout: () => void handleLogout(),
      },
      initSummary,
    );
    mountedSubScreen = { appId: 'portal', unmount: handle.unmount };
    return;
  }

  if (nextApp === 'arcade') {
    const mod = await import('./features/arcade/ArcadeScreen');
    if (seq !== navigationSeq || getState().auth.status !== 'authenticated') return;
    const initDash = pendingInitialArcadeDashboard;
    pendingInitialArcadeDashboard = null;
    const handle = mod.mountArcadeScreen(
      rootEl,
      {
        onBackToPortal: () => void navigateToApp('portal', 'push'),
        onAuthError: handleAuthError,
      },
      initDash,
    );
    mountedSubScreen = { appId: 'arcade', unmount: handle.unmount };
    return;
  }

  if (nextApp === 'live') {
    const mod = await import('./features/live/LiveScreen');
    if (seq !== navigationSeq || getState().auth.status !== 'authenticated') return;
    const handle = mod.mountLiveScreen(rootEl, {
      onBackToPortal: () => void navigateToApp('portal', 'push'),
      onAuthError: handleAuthError,
      onLogout: () => void handleLogout(),
    });
    mountedSubScreen = { appId: 'live', unmount: handle.unmount };
  }
}

async function handleConfirmDraft(): Promise<void> {
  const st = getState();
  if (!st.draft || st.submitting) return;
  const returnToMode = st.draft.returnToMode ?? 'normal';
  setState({ submitting: true });

  try {
    lastLocalCommitMs = Date.now();
    const res = await createPost(st.draft);
    lastLocalCommitMs = Date.now();
    if (st.draft.previewUrl) URL.revokeObjectURL(st.draft.previewUrl);
    newlyStampedId = res.post.id;

    setState({
      draft: null,
      submitting: false,
      boardViewMode: returnToMode,
      posts: [...st.posts, res.post],
      cooldownRemaining: res.rewards.cooldown_seconds,
      me: st.me
        ? {
            ...st.me,
            level: res.rewards.new_level,
            total_xp: res.rewards.total_xp,
            total_login_days: res.rewards.total_login_days,
            current_streak: res.rewards.current_streak,
            today_xp_posts: res.rewards.today_xp_posts,
            cooldown_remaining: res.rewards.cooldown_seconds,
          }
        : null,
    });

    if (res.rewards.leveled_up) {
      launchConfetti();
      showToast(`レベルアップ！ Lv.${res.rewards.new_level} になりました！`, 'success', 5000);
      void import('./features/rewards/RewardsModal').then(({ openLevelUpRewardsModal }) => {
        openLevelUpRewardsModal({
          track: 'logboard',
          oldLevel: res.rewards.old_level,
          newLevel: res.rewards.new_level,
          equippedCosmetics: getState().me?.equipped_cosmetics ?? getCachedCosmetics(),
          onCosmeticsUpdated: (next) => {
            const curMe = getState().me;
            if (curMe) setState({ me: { ...curMe, equipped_cosmetics: next } });
            prevSidebarKey = '';
            renderApp();
          },
        });
      });
    } else if (res.rewards.is_first_today) {
      showToast(
        `投稿完了！ +${res.rewards.post_xp}pt ＋ 初投稿ボーナス +${res.rewards.login_bonus_xp}pt`,
        'success',
      );
    } else if (res.rewards.daily_xp_capped) {
      showToast('投稿しました！（本日の経験値獲得上限 10回に達しています）', 'info');
    } else {
      showToast(`ボードに貼りました！（+${res.rewards.post_xp}pt）`, 'success');
    }

    if (returnToMode === 'setlog') {
      setlogView?.reload();
    }

    // ランキングと直近ログを最新化
    const refreshed = await fetchBoardData().catch(() => null);
    if (refreshed) hydrateBoardData(refreshed);
  } catch (err) {
    setState({ submitting: false });
    if (err instanceof ApiError) {
      if (err.code === 'SETLOG_SLOT_ALREADY_POSTED') {
        showToast('この時間帯枠はすでに撮影・投稿済みです（1時間枠につき1回まで）。', 'error');
        return;
      }
      if (err.code === 'SETLOG_PAST_SLOT_FORBIDDEN') {
        showToast('撮影から時間が経過しすぎたため時間枠が終了しました。もう一度撮影してください。', 'error');
        return;
      }
      if (err.code === 'COOLDOWN_ACTIVE') {
        const rem = Number(err.extra?.remaining_seconds ?? 60);
        setState({ cooldownRemaining: rem });
        showToast(`クールタイム中です。あと ${rem} 秒お待ちください。`, 'error');
        return;
      }
      if (err.status === 401 || err.status === 403) {
        handleAuthError(err);
        return;
      }
      showToast(`投稿に失敗しました（${err.code}）`, 'error');
      return;
    }
    showToast('投稿の送信中にエラーが発生しました。', 'error');
  }
}

const startDraft = (draft: DraftPost) => {
  const current = getState().draft;
  if (current?.previewUrl) URL.revokeObjectURL(current.previewUrl);
  // セットログ・Twitterモードからの投稿も、必ず通常モードの1200x1200キャンバス上で手動配置して確定させる
  setState({ draft, boardViewMode: 'normal', inspectedPostId: null });
};

const handleRefresh = async () => {
  try {
    const data = await fetchBoardData();
    hydrateBoardData(data);
    setlogView?.reload();
    showToast('ボードを最新に更新しました。', 'info', 2000);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
      handleAuthError(err);
    } else {
      showToast('更新に失敗しました。', 'error');
    }
  }
};

const handleLogout = async () => {
  autoChangelogPrompted = false;
  destroyAllAuthenticatedViews();
  await signOut();
  resetAppState({ status: 'unauthenticated', notice: 'ログアウトしました。' });
};

const handleToggleTheme = () => {
  const next = toggleTheme();
  prevHeaderKey = '';
  renderApp();
  return next;
};

function openLogboardRewardsModal(): void {
  const cur = getState();
  if (!cur.me) return;
  if (cur.me.equipped_cosmetics) {
    setCachedCosmetics(cur.me.equipped_cosmetics);
  }
  const meSnap = cur.me;
  void import('./features/rewards/RewardsModal').then(({ openRewardsModal }) => {
    openRewardsModal({
      displayName: meSnap.display_name,
      avatarUrl: meSnap.avatar_url,
      logboardLevel: meSnap.level,
      logboardXp: meSnap.total_xp,
      arcadeLevel: 1,
      arcadeXp: 0,
      equippedCosmetics: meSnap.equipped_cosmetics ?? getCachedCosmetics(),
      initialTrack: 'logboard',
      onCosmeticsUpdated: (next) => {
        const m = getState().me;
        if (m) setState({ me: { ...m, equipped_cosmetics: next } });
        prevSidebarKey = '';
        renderApp();
      },
    });
  });
}

function ensureAuthenticatedShell(): void {
  if (shellMounted) return;

  headerSlot = el('div', { className: 'shrink-0' });
  modeSwitcherSlot = el('div', { className: 'w-full shrink-0' });
  topicSlot = el('div', { className: 'w-full shrink-0' });
  storageAlertSlot = el('div', { className: 'w-full shrink-0' });
  inspectSlot = el('div', { className: 'w-full shrink-0' });
  sidebarSlot = el('aside', {
    className:
      'pc-only w-80 shrink-0 border-l-2 border-beige-300 bg-beige-150/80 p-3 flex-col min-h-0',
  });

  boardCanvas = createBoardCanvas({
    onSelectPost: (post) => {
      if (!post) {
        setState({ inspectedPostId: null });
        return;
      }
      const cur = getState();
      // 仕様A: 選択中の画像・手書き投稿をもう一度タップしたら拡大モーダルを開く
      if (
        cur.inspectedPostId === post.id &&
        (post.post_type === 'image' || post.post_type === 'draw') &&
        post.signed_image_url
      ) {
        void import('./features/board/ImageLightboxModal').then(({ openImageLightboxModal }) => {
          openImageLightboxModal(post);
        });
        return;
      }
      setState({ inspectedPostId: post.id });
    },
    onDraftMove: (x, y) => {
      const cur = getState().draft;
      if (cur) {
        cur.pos_x = x;
        cur.pos_y = y;
      }
    },
    onImageError: () => void handleExpiredMediaUrls(),
  });

  footerBar = createFooterBar({
    onOpenText: () => {
      const me = getState().me;
      if (me) {
        void import('./features/composer/TextPostModal').then(({ openTextPostModal }) => {
          openTextPostModal(me.level, startDraft);
        });
      }
    },
    onOpenImage: () => {
      const me = getState().me;
      if (me) {
        void import('./features/composer/ImagePostModal').then(({ openImagePostModal }) => {
          openImagePostModal(me.level, startDraft);
        });
      }
    },
    onOpenDraw: () => {
      const me = getState().me;
      if (me) {
        void import('./features/composer/DrawPostModal').then(({ openDrawPostModal }) => {
          openDrawPostModal(me.level, startDraft);
        });
      }
    },
    onUpdateDraft: (patch) => {
      const cur = getState().draft;
      if (cur) setState({ draft: { ...cur, ...patch } });
    },
    onConfirmDraft: () => void handleConfirmDraft(),
    onCancelDraft: () => {
      const cur = getState().draft;
      const returnTo = cur?.returnToMode ?? 'normal';
      if (cur?.previewUrl) URL.revokeObjectURL(cur.previewUrl);
      setState({ draft: null, boardViewMode: returnTo });
    },
  });

  normalModeColumnEl = el('div', {
    className: 'flex-1 min-h-0 w-full flex flex-col items-center justify-between gap-1.5',
    children: [topicSlot, boardCanvas.stageEl, inspectSlot],
  });

  setlogModeSlot = el('div', {
    className: 'hidden flex-1 min-h-0 w-full flex flex-col overflow-hidden',
  });

  twitterModeSlot = el('div', {
    className: 'hidden flex-1 min-h-0 w-full flex flex-col overflow-hidden',
  });

  const modePanelsHost = el('div', {
    className: 'flex-1 min-h-0 w-full flex flex-col overflow-hidden',
    children: [normalModeColumnEl, setlogModeSlot, twitterModeSlot],
  });
  modePanelsHost.dataset.modeStage = 'true';

  const boardColumn = el('section', {
    className:
      'flex-1 min-w-0 min-h-0 flex flex-col items-center gap-1 px-1 sm:px-3 py-1 overflow-hidden',
    children: [
      modeSwitcherSlot,
      storageAlertSlot,
      modePanelsHost,
    ],
  });

  const shell = el('div', {
    className: 'min-h-screen min-h-dvh lg:h-dvh lg:overflow-hidden flex flex-col bg-beige-100',
    children: [
      headerSlot,
      el('div', {
        className: 'flex-1 min-h-0 flex overflow-hidden',
        children: [boardColumn, sidebarSlot],
      }),
      footerBar.footerEl,
    ],
  });

  clearChildren(rootEl);
  rootEl.appendChild(shell);
  shellMounted = true;
}

function renderApp(): void {
  if (IS_OBS_OVERLAY_BOOT) return;
  const st = getState();
  notifyServerLatestVersion(st.latestVersion);

  // 未認証・検証中・403拒否時はログインゲートのみ描画（いかなるシステムDOMも生成しない）
  if (st.auth.status !== 'authenticated') {
    destroyAllAuthenticatedViews();
    clearChildren(rootEl);
    rootEl.appendChild(renderLoginGate(st.auth));
    return;
  }

  // Portal または Arcade がアクティブな場合、未マウントならマウントして以降の LogBoard 描画はスキップ
  if (activeApp !== 'logboard') {
    if (!mountedSubScreen || mountedSubScreen.appId !== activeApp) {
      void navigateToApp(activeApp, 'replace');
    }
    return;
  }

  if (!st.me) {
    return;
  }

  destroySubScreenIfMounted();
  ensureAuthenticatedShell();

  const me = st.me;
  const unread = hasUnreadChangelog();
  const theme = getTheme();

  // 1. ヘッダー差分更新
  const headerKey = `${me.display_name}|${me.level}|${st.latestVersion}|${unread}|${theme}|${realtimeConnected}`;
  if (headerSlot && headerKey !== prevHeaderKey) {
    prevHeaderKey = headerKey;
    clearChildren(headerSlot);
    headerSlot.appendChild(
      renderHeaderBar({
        me,
        latestVersion: st.latestVersion,
        hasUnreadChangelog: unread,
        theme,
        realtimeConnected,
        onOpenPortal: () => void navigateToApp('portal', 'push'),
        onToggleTheme: () => void handleToggleTheme(),
        onRefresh: () => void handleRefresh(),
        onOpenArchive: () => {
          void import('./features/archive/ArchiveModal').then(({ openArchiveModal }) =>
            openArchiveModal(),
          );
        },
        onOpenChangelog: () => {
          void import('./features/changelog/ChangelogModal').then(({ openChangelogModal }) =>
            openChangelogModal(() => {
              prevHeaderKey = '';
              renderApp();
            }),
          );
        },
        onOpenMobileDrawer: () => {
          const cur = getState();
          if (!cur.me) return;
          void import('./features/layout/MobileDrawer').then(({ openMobileDrawer }) => {
            const latest = getState();
            if (!latest.me) return;
            openMobileDrawer({
              me: latest.me,
              latestVersion: latest.latestVersion,
              hasUnreadChangelog: hasUnreadChangelog(),
              theme: getTheme(),
              recentLogs: latest.recentLogs,
              rankings: latest.rankings,
              storageUsage: latest.storageUsage,
              sidebarTab: latest.sidebarTab,
              rankingTab: latest.rankingTab,
              onOpenPortal: () => void navigateToApp('portal', 'push'),
              onOpenRewards: () => openLogboardRewardsModal(),
              onToggleTheme: handleToggleTheme,
              onChangeSidebarTab: (tab) => setState({ sidebarTab: tab }),
              onChangeRankingTab: (tab) => setState({ rankingTab: tab }),
              onRefresh: () => void handleRefresh(),
              onOpenArchive: () => {
                void import('./features/archive/ArchiveModal').then(({ openArchiveModal }) =>
                  openArchiveModal(),
                );
              },
              onOpenChangelog: () => {
                void import('./features/changelog/ChangelogModal').then(({ openChangelogModal }) =>
                  openChangelogModal(() => {
                    prevHeaderKey = '';
                    renderApp();
                  }),
                );
              },
              onLogout: () => void handleLogout(),
            });
          });
        },
        onLogout: () => void handleLogout(),
      }),
    );
  }

  // 2. 3モード切替バー（通常モード / セットログ / Twitterモード）＆手動配置案内
  const effectiveMode = st.draft ? 'normal' : st.boardViewMode;
  const logicalToday = computeSetlogLogicalContext().dayJst;
  const setlogTodayCount = st.posts.filter(
    (p) => p.meta?.board_mode === 'setlog' && p.meta?.setlog_day_jst === logicalToday,
  ).length;
  const twitterCount = st.posts.filter((p) => p.meta?.board_mode === 'twitter').length;
  const switcherKey = `${effectiveMode}|${Boolean(st.draft)}|${st.draft?.boardMode ?? ''}|${st.draft?.capturedTimeLabel ?? ''}|${st.draft?.replyToAuthor ?? ''}|${st.posts.length}|${setlogTodayCount}|${twitterCount}`;
  if (modeSwitcherSlot && switcherKey !== prevModeSwitcherKey) {
    prevModeSwitcherKey = switcherKey;
    clearChildren(modeSwitcherSlot);
    modeSwitcherSlot.appendChild(
      renderModeSwitcherBar({
        activeMode: effectiveMode,
        draft: st.draft,
        totalCount: st.posts.length,
        setlogTodayCount,
        twitterCount,
        onSelectMode: (nextMode) =>
          runViewTransition(
            () => setState({ boardViewMode: nextMode, inspectedPostId: null }),
            document.querySelector<HTMLElement>('[data-mode-stage="true"]'),
          ),
      }),
    );
  }

  // モード別メイン表示切替（仮配置中は必ず通常ボード＋下部配置ツールバーを表示）
  const showNormal = effectiveMode === 'normal';
  const showSetlog = effectiveMode === 'setlog';
  const showTwitter = effectiveMode === 'twitter';

  normalModeColumnEl?.classList.toggle('hidden', !showNormal);
  setlogModeSlot?.classList.toggle('hidden', !showSetlog);
  twitterModeSlot?.classList.toggle('hidden', !showTwitter);
  footerBar?.footerEl.classList.toggle('hidden', !showNormal);

  if (showSetlog && setlogModeSlot) {
    if (!setlogView && !setlogLoading) {
      setlogLoading = true;
      clearChildren(setlogModeSlot);
      setlogModeSlot.appendChild(
        el('div', {
          className: 'flex-1 flex items-center justify-center text-xs font-bold text-beige-700',
          text: 'セットログモードを読み込んでいます...',
        }),
      );
      void import('./features/board-modes/SetlogModeView')
        .then(({ createSetlogModeView }) => {
          setlogLoading = false;
          if (!shellMounted || !setlogModeSlot || activeApp !== 'logboard') return;
          const latest = getState();
          if (!latest.me) return;
          setlogView = createSetlogModeView({
            me: latest.me,
            initialBoardPosts: latest.posts,
            cooldownRemaining: latest.cooldownRemaining,
            onStartBoardPlacement: startDraft,
            onLocateOnBoard: (postId) =>
              setState({ boardViewMode: 'normal', inspectedPostId: postId }),
            onAuthError: handleAuthError,
          });
          clearChildren(setlogModeSlot);
          setlogModeSlot.appendChild(setlogView.rootEl);
        })
        .catch(() => {
          setlogLoading = false;
        });
    } else if (setlogView) {
      setlogView.syncFromBoardPosts(st.posts, me, st.cooldownRemaining);
    }
  }

  if (showTwitter && twitterModeSlot) {
    if (!twitterView && !twitterLoading) {
      twitterLoading = true;
      clearChildren(twitterModeSlot);
      twitterModeSlot.appendChild(
        el('div', {
          className: 'flex-1 flex items-center justify-center text-xs font-bold text-beige-700',
          text: 'Twitterモードを読み込んでいます...',
        }),
      );
      void import('./features/board-modes/TwitterModeView')
        .then(({ createTwitterModeView }) => {
          twitterLoading = false;
          if (!shellMounted || !twitterModeSlot || activeApp !== 'logboard') return;
          const latest = getState();
          if (!latest.me) return;
          twitterView = createTwitterModeView({
            me: latest.me,
            initialPosts: latest.posts,
            cooldownRemaining: latest.cooldownRemaining,
            onStartBoardPlacement: startDraft,
            onLocateOnBoard: (postId) =>
              setState({ boardViewMode: 'normal', inspectedPostId: postId }),
          });
          clearChildren(twitterModeSlot);
          twitterModeSlot.appendChild(twitterView.rootEl);
        })
        .catch(() => {
          twitterLoading = false;
        });
    } else if (twitterView) {
      twitterView.update({
        posts: st.posts,
        me,
        cooldownRemaining: st.cooldownRemaining,
      });
    }
  }

  // 2b. 今日のお題＆容量警告バナー差分更新
  const topicKey = st.todayTopic ? `${st.todayTopic.date_jst}|${st.todayTopic.text}` : '';
  if (topicSlot && topicKey !== prevTopicKey) {
    prevTopicKey = topicKey;
    clearChildren(topicSlot);
    topicSlot.appendChild(renderTopicBanner(st.todayTopic));
  }

  const storageAlertKey = st.storageUsage
    ? `${st.storageUsage.used_bytes}|${st.storageUsage.usage_percent}`
    : '';
  if (storageAlertSlot && storageAlertKey !== prevStorageAlertKey) {
    prevStorageAlertKey = storageAlertKey;
    clearChildren(storageAlertSlot);
    storageAlertSlot.appendChild(renderStorageAlertBanner(st.storageUsage));
  }

  // 3. ボード描画
  boardCanvas?.update({
    posts: st.posts,
    draft: st.draft,
    inspectedPostId: st.inspectedPostId,
    newlyStampedId,
  });
  newlyStampedId = null;

  // 4. 下部確認バー差分更新（拡大ボタン付き）
  const inspectedPost: BoardPost | null =
    st.posts.find((p) => p.id === st.inspectedPostId) ?? null;
  const inspectKey = `${st.inspectedPostId ?? ''}|${inspectedPost?.signed_image_url ?? ''}`;
  if (inspectSlot && inspectKey !== prevInspectKey) {
    prevInspectKey = inspectKey;
    clearChildren(inspectSlot);
    inspectSlot.appendChild(
      renderInspectBar(
        inspectedPost,
        () => setState({ inspectedPostId: null }),
        (target) => {
          void import('./features/board/ImageLightboxModal').then(({ openImageLightboxModal }) => {
            openImageLightboxModal(target);
          });
        },
      ),
    );
  }

  // 5. PCサイドバー差分更新
  const cosmeticsKey = JSON.stringify(me.equipped_cosmetics ?? {});
  const sidebarKey = `${me.level}|${me.total_xp}|${me.today_xp_posts}|${me.current_streak}|${me.total_login_days}|${cosmeticsKey}|${st.sidebarTab}|${st.rankingTab}|${st.recentLogs.length}|${st.recentLogs[0]?.id ?? ''}|${st.storageUsage?.used_bytes ?? 0}`;
  if (sidebarSlot && sidebarKey !== prevSidebarKey) {
    prevSidebarKey = sidebarKey;
    clearChildren(sidebarSlot);
    sidebarSlot.appendChild(
      renderSidebarContent({
        me,
        recentLogs: st.recentLogs,
        rankings: st.rankings,
        storageUsage: st.storageUsage,
        sidebarTab: st.sidebarTab,
        rankingTab: st.rankingTab,
        onChangeSidebarTab: (tab) => setState({ sidebarTab: tab }),
        onChangeRankingTab: (tab) => setState({ rankingTab: tab }),
        onOpenRewards: () => openLogboardRewardsModal(),
      }),
    );
  }

  // 6. フッターバー差分更新
  footerBar?.update({
    draft: st.draft,
    userLevel: me.level,
    cooldownRemaining: st.cooldownRemaining,
    submitting: st.submitting,
  });
}

function safeReplaceHistory(url: string): void {
  try {
    window.history.replaceState({}, '', url);
  } catch {
    // iOS WKWebView / 制限環境では履歴書き換え例外を安全に無視
  }
}

subscribe(renderApp);

// 起動直後に初期状態（読み込みカード）を即時描画し、例外発生時でも真っ白画面を防ぐ
if (!IS_OBS_OVERLAY_BOOT) {
  renderApp();
}

// ブラウザの戻る・進むボタンでシステム間を自然に移動
window.addEventListener('popstate', () => {
  if (getState().auth.status !== 'authenticated') return;
  const target = readExplicitAppFromUrl() ?? resolveTargetAppFromUrlOrDefault();
  if (target !== activeApp) {
    void navigateToApp(target, 'replace');
  }
});

// iOS Safari の BFCache（戻る・Discord認証キャンセル復帰等）から復元された際の操作不能・ボタン固着を解消
window.addEventListener('pageshow', (event) => {
  if (!event.persisted || IS_OBS_OVERLAY_BOOT) return;
  const st = getState();
  if (st.auth.status === 'unauthenticated' || st.auth.status === 'forbidden') {
    renderApp();
    return;
  }
  if (st.auth.status === 'authenticated' && activeApp === 'logboard' && st.me) {
    const elapsedSec = (Date.now() - st.signedUrlFetchedAt) / 1000;
    if (elapsedSec > Math.max(60, st.signedUrlTtlSeconds - 60)) {
      void handleExpiredMediaUrls();
    } else {
      void syncBoardSilently();
    }
  }
});

// 起動ローディング中に予期せぬ例外が起きた場合でも永久フリーズせずログイン画面へ復帰させる安全網
const recoverFromStartupFailure = (ev?: ErrorEvent | PromiseRejectionEvent) => {
  if (IS_OBS_OVERLAY_BOOT) return;
  if (ev && 'message' in ev && typeof ev.message === 'string' && ev.message.includes('ResizeObserver')) {
    return;
  }
  if (getState().auth.status === 'loading') {
    resetAppState({
      status: 'unauthenticated',
      notice: 'ページの読み込み中にエラーが発生しました。もう一度ログインをお試しください。',
    });
  }
};
window.addEventListener('error', recoverFromStartupFailure);
window.addEventListener('unhandledrejection', recoverFromStartupFailure);

async function bootstrap(): Promise<void> {
  startAppUpdateWatcher({ isObsOverlay: IS_OBS_OVERLAY_BOOT });

  if (!isEnvConfigured()) {
    resetAppState({ status: 'unauthenticated' });
    return;
  }

  const searchParams = new URLSearchParams(window.location.search);

  // 例外ルート: OBS等配信ソフト向け透過オーバーレイ (?overlay=live&token=...)
  // ログイン不要・256bit暗号トークン検証のみで閲覧専用データのみを描画し、他のいかなるコンテンツデータも取得しない
  if (searchParams.get('overlay') === 'live') {
    const overlayToken = searchParams.get('token') ?? '';
    const mod = await import('./features/live/overlay/LiveOverlayScreen');
    mod.mountLiveOverlayScreen(rootEl, overlayToken);
    return;
  }

  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const oauthError =
    searchParams.get('error_description') ||
    hashParams.get('error_description') ||
    searchParams.get('error') ||
    hashParams.get('error');

  if (oauthError) {
    safeReplaceHistory(window.location.pathname);
    resetAppState({
      status: 'unauthenticated',
      notice: `Discord認証エラー: ${oauthError}`,
    });
    return;
  }

  const hasOAuthCallbackParams =
    searchParams.has('code') ||
    hashParams.has('access_token') ||
    hashParams.has('refresh_token');

  if (hasOAuthCallbackParams) {
    setState({ auth: { status: 'loading', message: 'Discord ログインを完了しています...' } });
  }

  const supabase = getSupabaseClient();
  let bootInFlight = false;
  let booted = false;

  const startWithSession = async (providerToken?: string | null) => {
    if (bootInFlight || booted) return;
    bootInFlight = true;
    try {
      // URLの ?app= 指定（またはOAuth前に退避した指定）を最優先し、無ければ端末の初期表示ページ設定を参照
      const targetApp = resolveTargetAppFromUrlOrDefault();
      if (window.location.search || window.location.hash) {
        safeReplaceHistory(window.location.pathname);
      }
      await authenticateAndEnterInitialApp(targetApp, providerToken);
      if (getState().auth.status === 'authenticated') {
        booted = true;
      }
    } finally {
      bootInFlight = false;
    }
  };

  supabase.auth.onAuthStateChange((event, session) => {
    if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && session) {
      void startWithSession(session.provider_token);
    } else if (event === 'INITIAL_SESSION' && !session && !hasOAuthCallbackParams) {
      resetAppState({ status: 'unauthenticated' });
    } else if (event === 'SIGNED_OUT') {
      booted = false;
      destroyAllAuthenticatedViews();
    }
  });

  const initialSessionRes = await getSessionWithTimeout(10_000);
  if (initialSessionRes.timedOut) {
    clearStoredAuthSession();
    resetAppState({
      status: 'unauthenticated',
      notice: 'セッション確認がタイムアウトしました。もう一度 Discord でログインしてください。',
    });
  } else if (initialSessionRes.session) {
    await startWithSession(initialSessionRes.session.provider_token);
  } else if (!hasOAuthCallbackParams) {
    resetAppState({ status: 'unauthenticated' });
  } else {
    window.setTimeout(async () => {
      if (booted || bootInFlight) return;
      const retry = await getSessionWithTimeout(6_000);
      if (retry.session) {
        await startWithSession(retry.session.provider_token);
      } else if (getState().auth.status === 'loading') {
        resetAppState({
          status: 'unauthenticated',
          notice: 'ログインセッションの確立に失敗しました。もう一度お試しください。',
        });
      }
    }, 5000);
  }

  // タブ復帰時：梨LogBoard 表示中のみ最新投稿と期限切れ署名URLを安全に同期
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const st = getState();
    if (st.auth.status !== 'authenticated' || activeApp !== 'logboard' || !st.me) return;
    const elapsedSec = (Date.now() - st.signedUrlFetchedAt) / 1000;
    if (elapsedSec > Math.max(60, st.signedUrlTtlSeconds - 60)) {
      void handleExpiredMediaUrls();
    } else {
      void syncBoardSilently();
    }
  });
}

void bootstrap().catch(() => {
  recoverFromStartupFailure();
});
