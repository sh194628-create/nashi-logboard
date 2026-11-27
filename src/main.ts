import './styles/main.css';
import { isEnvConfigured } from './config/env';
import { getSupabaseClient, signOut } from './api/supabaseClient';
import {
  ApiError,
  createPost,
  fetchBoardData,
  refreshMediaUrls,
  verifyMembership,
} from './api/edgeApi';
import { startBoardRealtime, type BoardRealtimeHandle } from './api/realtime';
import {
  getState,
  hasUnreadChangelog,
  hydrateBoardData,
  resetAppState,
  setState,
  subscribe,
} from './state/store';
import type { BoardPost, DraftPost } from './types/models';
import { clearChildren, el } from './utils/dom';
import { getTheme, initTheme, toggleTheme } from './utils/theme';
import { renderLoginGate } from './features/auth/LoginGate';
import { createBoardCanvas, type BoardCanvasController } from './features/board/BoardCanvas';
import { renderInspectBar } from './features/board/InspectBar';
import { openImageLightboxModal } from './features/board/ImageLightboxModal';
import { openTextPostModal } from './features/composer/TextPostModal';
import { openImagePostModal } from './features/composer/ImagePostModal';
import { openDrawPostModal } from './features/composer/DrawPostModal';
import { createFooterBar, type FooterBarController } from './features/composer/DraftToolbar';
import { renderTopicBanner } from './features/sidebar/TopicBanner';
import { renderStorageAlertBanner } from './features/sidebar/StorageAlertBanner';
import { renderSidebarContent } from './features/sidebar/SidebarContent';
import { openArchiveModal } from './features/archive/ArchiveModal';
import { openChangelogModal } from './features/changelog/ChangelogModal';
import { renderHeaderBar } from './features/layout/HeaderBar';
import { openMobileDrawer } from './features/layout/MobileDrawer';
import { launchConfetti, showToast } from './features/layout/ToastAndConfetti';

// 起動時に保存済みテーマ（ライト / ダーク）を即時適用
initTheme();

const rootEl = document.getElementById('app')!;
let boardCanvas: BoardCanvasController | null = null;
let footerBar: FooterBarController | null = null;
let realtimeHandle: BoardRealtimeHandle | null = null;
let realtimeConnected = false;

let shellMounted = false;
let headerSlot: HTMLElement | null = null;
let topicSlot: HTMLElement | null = null;
let storageAlertSlot: HTMLElement | null = null;
let inspectSlot: HTMLElement | null = null;
let sidebarSlot: HTMLElement | null = null;

let prevHeaderKey = '';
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

function stopRealtimeIfRunning(): void {
  if (realtimeHandle) {
    realtimeHandle.stop();
    realtimeHandle = null;
  }
  realtimeConnected = false;
}

function destroyAuthenticatedShell(): void {
  stopRealtimeIfRunning();
  if (boardCanvas) {
    boardCanvas.destroy();
    boardCanvas = null;
  }
  footerBar = null;
  shellMounted = false;
  headerSlot = null;
  topicSlot = null;
  storageAlertSlot = null;
  inspectSlot = null;
  sidebarSlot = null;
  prevHeaderKey = '';
  prevTopicKey = '';
  prevStorageAlertKey = '';
  prevInspectKey = '';
  prevSidebarKey = '';
}

// 仮配置や操作を邪魔せずに他メンバーの新規投稿をリアルタイム反映する
async function syncBoardSilently(): Promise<void> {
  if (silentSyncInFlight) return;
  if (Date.now() - lastLocalCommitMs < 4000) return;
  const before = getState();
  if (before.auth.status !== 'authenticated' || before.submitting) return;

  silentSyncInFlight = true;
  try {
    const data = await fetchBoardData();
    const cur = getState();
    if (cur.auth.status !== 'authenticated') return;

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
  if (realtimeHandle) return;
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
  if (err.code === 'NOT_GUILD_MEMBER' || err.code === 'ACCESS_DENIED') {
    resetAppState({
      status: 'forbidden',
      reason:
        '対象Discordサーバーへの所属が確認できませんでした。サーバー参加者のみ梨LogBoardを利用できます。',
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

async function loadBoardWithAutoReverify(providerToken?: string | null): Promise<void> {
  try {
    if (providerToken) {
      setState({ auth: { status: 'loading', message: 'Discord サーバー所属を確認しています...' } });
      await verifyMembership(providerToken);
    }
    setState({ auth: { status: 'loading', message: 'ボードを読み込んでいます...' } });
    const data = await fetchBoardData();
    hydrateBoardData(data);
    ensureRealtimeStarted();
  } catch (err) {
    if (err instanceof ApiError) {
      if (
        (err.code === 'MEMBERSHIP_EXPIRED' || err.code === 'MEMBERSHIP_UNVERIFIED') &&
        providerToken
      ) {
        try {
          await verifyMembership(providerToken);
          const retry = await fetchBoardData();
          hydrateBoardData(retry);
          ensureRealtimeStarted();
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

async function handleConfirmDraft(): Promise<void> {
  const st = getState();
  if (!st.draft || st.submitting) return;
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

    // ランキングと直近ログを最新化
    const refreshed = await fetchBoardData().catch(() => null);
    if (refreshed) hydrateBoardData(refreshed);
  } catch (err) {
    setState({ submitting: false });
    if (err instanceof ApiError) {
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
  setState({ draft, inspectedPostId: null });
};

const handleRefresh = async () => {
  try {
    const data = await fetchBoardData();
    hydrateBoardData(data);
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
  stopRealtimeIfRunning();
  await signOut();
  resetAppState({ status: 'unauthenticated', notice: 'ログアウトしました。' });
};

const handleToggleTheme = () => {
  const next = toggleTheme();
  prevHeaderKey = '';
  renderApp();
  return next;
};

function ensureAuthenticatedShell(): void {
  if (shellMounted) return;

  headerSlot = el('div', { className: 'shrink-0' });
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
        openImageLightboxModal(post);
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
      if (me) openTextPostModal(me.level, startDraft);
    },
    onOpenImage: () => {
      const me = getState().me;
      if (me) openImagePostModal(me.level, startDraft);
    },
    onOpenDraw: () => {
      const me = getState().me;
      if (me) openDrawPostModal(me.level, startDraft);
    },
    onUpdateDraft: (patch) => {
      const cur = getState().draft;
      if (cur) setState({ draft: { ...cur, ...patch } });
    },
    onConfirmDraft: () => void handleConfirmDraft(),
    onCancelDraft: () => {
      const cur = getState().draft;
      if (cur?.previewUrl) URL.revokeObjectURL(cur.previewUrl);
      setState({ draft: null });
    },
  });

  const boardColumn = el('section', {
    className:
      'flex-1 min-w-0 min-h-0 flex flex-col items-center justify-between gap-1 px-1 sm:px-3 py-1',
    children: [topicSlot, storageAlertSlot, boardCanvas.stageEl, inspectSlot],
  });

  const shell = el('div', {
    className: 'min-h-dvh lg:h-dvh lg:overflow-hidden flex flex-col bg-beige-100',
    children: [
      headerSlot,
      el('div', {
        className: 'flex-1 min-h-0 flex',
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
  const st = getState();

  // 未認証・検証中・403拒否時はログインゲートのみ描画（ボードDOMを一切生成しない）
  if (st.auth.status !== 'authenticated' || !st.me) {
    destroyAuthenticatedShell();
    clearChildren(rootEl);
    rootEl.appendChild(renderLoginGate(st.auth));
    return;
  }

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
        onToggleTheme: () => void handleToggleTheme(),
        onRefresh: () => void handleRefresh(),
        onOpenArchive: () => void openArchiveModal(),
        onOpenChangelog: () =>
          void openChangelogModal(() => {
            prevHeaderKey = '';
            renderApp();
          }),
        onOpenMobileDrawer: () => {
          const cur = getState();
          if (!cur.me) return;
          openMobileDrawer({
            me: cur.me,
            latestVersion: cur.latestVersion,
            hasUnreadChangelog: hasUnreadChangelog(),
            theme: getTheme(),
            recentLogs: cur.recentLogs,
            rankings: cur.rankings,
            storageUsage: cur.storageUsage,
            sidebarTab: cur.sidebarTab,
            rankingTab: cur.rankingTab,
            onToggleTheme: handleToggleTheme,
            onChangeSidebarTab: (tab) => setState({ sidebarTab: tab }),
            onChangeRankingTab: (tab) => setState({ rankingTab: tab }),
            onRefresh: () => void handleRefresh(),
            onOpenArchive: () => void openArchiveModal(),
            onOpenChangelog: () =>
              void openChangelogModal(() => {
                prevHeaderKey = '';
                renderApp();
              }),
            onLogout: () => void handleLogout(),
          });
        },
        onLogout: () => void handleLogout(),
      }),
    );
  }

  // 2. 今日のお題＆容量警告バナー差分更新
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
        (target) => openImageLightboxModal(target),
      ),
    );
  }

  // 5. PCサイドバー差分更新
  const sidebarKey = `${me.level}|${me.total_xp}|${me.today_xp_posts}|${me.current_streak}|${me.total_login_days}|${st.sidebarTab}|${st.rankingTab}|${st.recentLogs.length}|${st.recentLogs[0]?.id ?? ''}|${st.storageUsage?.used_bytes ?? 0}`;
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

subscribe(renderApp);

async function bootstrap(): Promise<void> {
  if (!isEnvConfigured()) {
    resetAppState({ status: 'unauthenticated' });
    return;
  }

  const searchParams = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const oauthError =
    searchParams.get('error_description') ||
    hashParams.get('error_description') ||
    searchParams.get('error') ||
    hashParams.get('error');

  if (oauthError) {
    window.history.replaceState({}, '', window.location.pathname);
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
      if (window.location.search || window.location.hash) {
        window.history.replaceState({}, '', window.location.pathname);
      }
      await loadBoardWithAutoReverify(providerToken);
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
      stopRealtimeIfRunning();
    }
  });

  const { data } = await supabase.auth.getSession();
  if (data.session) {
    await startWithSession(data.session.provider_token);
  } else if (!hasOAuthCallbackParams) {
    resetAppState({ status: 'unauthenticated' });
  } else {
    window.setTimeout(async () => {
      if (booted || bootInFlight) return;
      const retry = await supabase.auth.getSession();
      if (retry.data.session) {
        await startWithSession(retry.data.session.provider_token);
      } else if (getState().auth.status === 'loading') {
        resetAppState({
          status: 'unauthenticated',
          notice: 'ログインセッションの確立に失敗しました。もう一度お試しください。',
        });
      }
    }, 5000);
  }

  // タブ復帰時に最新投稿と期限切れ署名URLを安全に同期
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const st = getState();
    if (st.auth.status !== 'authenticated') return;
    const elapsedSec = (Date.now() - st.signedUrlFetchedAt) / 1000;
    if (elapsedSec > Math.max(60, st.signedUrlTtlSeconds - 60)) {
      void handleExpiredMediaUrls();
    } else {
      void syncBoardSilently();
    }
  });
}

void bootstrap();
