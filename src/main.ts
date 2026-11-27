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
import { renderLoginGate } from './features/auth/LoginGate';
import { createBoardCanvas, type BoardCanvasController } from './features/board/BoardCanvas';
import { renderInspectBar } from './features/board/InspectBar';
import { openTextPostModal } from './features/composer/TextPostModal';
import { openImagePostModal } from './features/composer/ImagePostModal';
import { openDrawPostModal } from './features/composer/DrawPostModal';
import { renderFooterBar } from './features/composer/DraftToolbar';
import { renderTopicBanner } from './features/sidebar/TopicBanner';
import { renderSidebarContent } from './features/sidebar/SidebarContent';
import { openArchiveModal } from './features/archive/ArchiveModal';
import { openChangelogModal } from './features/changelog/ChangelogModal';
import { renderHeaderBar } from './features/layout/HeaderBar';
import { openMobileDrawer } from './features/layout/MobileDrawer';
import { launchConfetti, showToast } from './features/layout/ToastAndConfetti';

const rootEl = document.getElementById('app')!;
let boardCanvas: BoardCanvasController | null = null;
let newlyStampedId: string | null = null;
let lastUrlRefreshMs = 0;

// クールタイム1秒カウントダウン
window.setInterval(() => {
  const st = getState();
  if (st.cooldownRemaining > 0) {
    setState({ cooldownRemaining: st.cooldownRemaining - 1 });
  }
}, 1000);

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
  if (err.code === 'MEMBERSHIP_EXPIRED' || err.code === 'REAUTH_REQUIRED' || err.code === 'MEMBERSHIP_UNVERIFIED') {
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
    const res = await createPost(st.draft);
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

function renderApp(): void {
  const st = getState();

  // 未認証・検証中・403拒否時はログインゲートのみ描画（ボードDOMを一切生成しない）
  if (st.auth.status !== 'authenticated' || !st.me) {
    if (boardCanvas) {
      boardCanvas.destroy();
      boardCanvas = null;
    }
    clearChildren(rootEl);
    rootEl.appendChild(renderLoginGate(st.auth));
    return;
  }

  const me = st.me;
  const inspectedPost: BoardPost | null =
    st.posts.find((p) => p.id === st.inspectedPostId) ?? null;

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
    await signOut();
    resetAppState({ status: 'unauthenticated', notice: 'ログアウトしました。' });
  };

  const header = renderHeaderBar({
    me,
    latestVersion: st.latestVersion,
    hasUnreadChangelog: hasUnreadChangelog(),
    onRefresh: handleRefresh,
    onOpenArchive: () => void openArchiveModal(),
    onOpenChangelog: () => void openChangelogModal(() => renderApp()),
    onOpenMobileDrawer: () => {
      openMobileDrawer({
        me,
        latestVersion: st.latestVersion,
        hasUnreadChangelog: hasUnreadChangelog(),
        recentLogs: st.recentLogs,
        rankings: st.rankings,
        sidebarTab: st.sidebarTab,
        rankingTab: st.rankingTab,
        onChangeSidebarTab: (tab) => setState({ sidebarTab: tab }),
        onChangeRankingTab: (tab) => setState({ rankingTab: tab }),
        onRefresh: handleRefresh,
        onOpenArchive: () => void openArchiveModal(),
        onOpenChangelog: () => void openChangelogModal(() => renderApp()),
        onLogout: () => void handleLogout(),
      });
    },
    onLogout: () => void handleLogout(),
  });

  if (!boardCanvas) {
    boardCanvas = createBoardCanvas({
      onSelectPost: (post) => setState({ inspectedPostId: post ? post.id : null }),
      onDraftMove: (x, y) => {
        const cur = getState().draft;
        if (cur) {
          cur.pos_x = x;
          cur.pos_y = y;
        }
      },
      onImageError: () => void handleExpiredMediaUrls(),
    });
  }

  boardCanvas.update({
    posts: st.posts,
    draft: st.draft,
    inspectedPostId: st.inspectedPostId,
    newlyStampedId,
  });
  newlyStampedId = null;

  const boardColumn = el('section', {
    className: 'flex-1 min-w-0 min-h-0 flex flex-col items-center justify-between gap-1 px-1 sm:px-3 py-1',
    children: [
      renderTopicBanner(st.todayTopic),
      boardCanvas.stageEl,
      renderInspectBar(inspectedPost, () => setState({ inspectedPostId: null })),
    ],
  });

  const pcSidebar = el('aside', {
    className:
      'pc-only w-80 shrink-0 border-l-2 border-beige-300 bg-beige-150/80 p-3 flex-col min-h-0',
    children: [
      renderSidebarContent({
        me,
        recentLogs: st.recentLogs,
        rankings: st.rankings,
        sidebarTab: st.sidebarTab,
        rankingTab: st.rankingTab,
        onChangeSidebarTab: (tab) => setState({ sidebarTab: tab }),
        onChangeRankingTab: (tab) => setState({ rankingTab: tab }),
      }),
    ],
  });

  const footer = renderFooterBar({
    draft: st.draft,
    userLevel: me.level,
    cooldownRemaining: st.cooldownRemaining,
    submitting: st.submitting,
    onOpenText: () => openTextPostModal(me.level, startDraft),
    onOpenImage: () => openImagePostModal(me.level, startDraft),
    onOpenDraw: () => openDrawPostModal(me.level, startDraft),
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

  const shell = el('div', {
    className: 'min-h-dvh lg:h-dvh lg:overflow-hidden flex flex-col bg-beige-100',
    children: [
      header,
      el('div', {
        className: 'flex-1 min-h-0 flex',
        children: [boardColumn, pcSidebar],
      }),
      footer,
    ],
  });

  clearChildren(rootEl);
  rootEl.appendChild(shell);
}

subscribe(renderApp);

async function bootstrap(): Promise<void> {
  if (!isEnvConfigured()) {
    resetAppState({ status: 'unauthenticated' });
    return;
  }

  // OAuthエラー付きで戻ってきた場合は理由を表示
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
    }
  });

  // 既存セッションまたはコールバック完了を確認
  const { data } = await supabase.auth.getSession();
  if (data.session) {
    await startWithSession(data.session.provider_token);
  } else if (!hasOAuthCallbackParams) {
    resetAppState({ status: 'unauthenticated' });
  } else {
    // コールバックパラメータがあるのに一定時間経っても確立しない場合のフォールバック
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

  // タブ復帰時に署名URL期限切れがあれば安全に再取得
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const st = getState();
    if (st.auth.status !== 'authenticated') return;
    const elapsedSec = (Date.now() - st.signedUrlFetchedAt) / 1000;
    if (elapsedSec > Math.max(60, st.signedUrlTtlSeconds - 60)) {
      void handleExpiredMediaUrls();
    }
  });
}

void bootstrap();
