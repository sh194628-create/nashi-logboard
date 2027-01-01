// src/features/arcade/games/icchi/IcchiGame.ts
// 『一致するまで終われまテン』（2〜最大20人リアルタイムマルチプレイ）本体
// ・テキスト回答＆400x240ミニ手書き回答（80KB以下WebP圧縮・レベル報酬ペン色対応）
// ・「せーの…オープン！」一斉カード展開、表記ゆれ自動一致アシスト、参加者投票＆ホスト判定、20人進行保護機能完備

import { ApiError } from '../../../../api/edgeApi';
import {
  castIcchiVote,
  createIcchiRoom,
  fetchIcchiLobby,
  fetchIcchiRoomDetail,
  finishIcchiGame,
  forceRevealIcchiRound,
  joinIcchiRoom,
  judgeIcchiRound,
  kickIcchiPlayer,
  leaveIcchiRoom,
  startIcchiRound,
  submitIcchiDrawingAnswer,
  submitIcchiTextAnswer,
  subscribeIcchiLobby,
  subscribeIcchiRoom,
  type IcchiLobbyRoomItem,
  type IcchiPlayerInfo,
  type IcchiRevealedAnswer,
  type IcchiRoomDetailPayload,
} from '../../../../api/icchiApi';
import { GAME_CONFIG, type PenDeco } from '../../../../config/gameConfig';
import { getCachedCosmetics, getRewardById } from '../../../../config/rewards';
import { getState } from '../../../../state/store';
import {
  renderStyledDisplayName,
  renderUserAvatar,
  renderUserTitleBadge,
} from '../../../../utils/avatar';
import { createNativeDialog, nextUiId } from '../../../../utils/modernUi';
import { clearChildren, el } from '../../../../utils/dom';
import { countChars } from '../../../../utils/emoji';
import { launchConfetti, showToast } from '../../../layout/ToastAndConfetti';
import { openLevelUpRewardsModal } from '../../../rewards/RewardsModal';
import type { ArcadeGameInstance, ArcadeGameMountContext } from '../../games';
import { SlopeAudio } from '../slope/SlopeAudio';
import { createPlayerWatchBroadcaster } from '../../../../api/arcadeSpectateApi';
import { createPlayerReactionBar } from '../../spectate/PlayerReactionBar';

const DRAW_W = 400;
const DRAW_H = 240;
const MAX_DRAW_BYTES = 81920; // 80KB

const DEFAULT_GENRES = [
  '食べ物・飲み物',
  '生き物・自然',
  '学校・日常あるある',
  'エンタメ・遊び',
  '色・モノ・連想',
  'もしも・シチュエーション',
  '季節・イベント',
  'ちょっと難問・センス',
];

const BRUSH_PRESETS = [
  { label: '細', w: 3.5 },
  { label: '中', w: 6.5 },
  { label: '太', w: 11 },
] as const;

interface DrawStroke {
  penId: string;
  isEraser: boolean;
  width: number;
  points: Array<{ x: number; y: number }>;
}

function normalizeForTally(raw: string): string {
  return raw
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60))
    .replace(/[\s!！?？。、・ー\-~〜「」『』()（）]/g, '');
}

function computeRemainingSec(deadlineIso: string | null): number | null {
  if (!deadlineIso) return null;
  const ms = new Date(deadlineIso).getTime();
  if (Number.isNaN(ms)) return null;
  return Math.max(0, Math.ceil((ms - Date.now()) / 1000));
}

function applyTimerBadgeStyle(badge: HTMLElement, remSec: number): void {
  badge.textContent = `⏱ 残り ${remSec}秒`;
  if (remSec <= 10) {
    badge.className =
      'rounded-xl bg-[#4C111E] border-2 border-[#FB7185] px-3 py-1 text-xs sm:text-sm font-black text-[#FFE4E6] animate-pulse';
  } else {
    badge.className =
      'rounded-xl bg-[#2E1318] border border-[#FB7185] px-3 py-1 text-xs sm:text-sm font-black text-[#FECDD3]';
  }
}

function formatRuleShort(
  winMode: 'total' | 'streak' | 'endless',
  targetClears: number,
  timeLimitSec: number,
): string {
  const modeStr =
    winMode === 'endless'
      ? 'エンドレス'
      : winMode === 'streak'
        ? `連続${targetClears}問一致`
        : `累計${targetClears}問一致`;
  const timeStr = timeLimitSec > 0 ? `制限${timeLimitSec}秒` : '制限なし';
  return `${modeStr} / ${timeStr}`;
}

async function compressCanvasUnder80KB(canvas: HTMLCanvasElement): Promise<File> {
  const tryBlob = (type: string, quality?: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

  for (const q of [0.72, 0.55, 0.4]) {
    const webp = await tryBlob('image/webp', q);
    if (webp && webp.size > 0 && webp.size <= MAX_DRAW_BYTES && webp.type === 'image/webp') {
      return new File([webp], 'answer.webp', { type: 'image/webp' });
    }
  }

  const png = await tryBlob('image/png');
  if (png && png.size <= MAX_DRAW_BYTES) {
    return new File([png], 'answer.png', { type: 'image/png' });
  }

  // 万一PNGで80KBを超えた場合は縮小一時キャンバスで確実に80KB以下へ収める
  const small = document.createElement('canvas');
  small.width = 280;
  small.height = 168;
  const sctx = small.getContext('2d')!;
  sctx.fillStyle = '#FFFFFF';
  sctx.fillRect(0, 0, small.width, small.height);
  sctx.drawImage(canvas, 0, 0, small.width, small.height);
  const fallbackBlob = (await new Promise<Blob | null>((r) =>
    small.toBlob(r, 'image/png'),
  ))!;
  return new File([fallbackBlob], 'answer.png', { type: 'image/png' });
}

function openAnswerZoomModal(player: IcchiPlayerInfo, ans: IcchiRevealedAnswer): void {
  const titleId = nextUiId('icchi-answer-zoom-title');
  const dlg = createNativeDialog({
    className: 'max-w-lg',
    closedby: 'any',
    labelledBy: titleId,
  });
  const close = () => dlg.close('dismiss');

  const closeBtn = el('button', {
    className: 'arcade-nav-btn nashi-touch-target shrink-0',
    text: '✕ 閉じる',
    attrs: { type: 'button', 'aria-label': '回答拡大モーダルを閉じる' },
  });
  closeBtn.addEventListener('click', close);

  const content =
    ans.answer_type === 'draw' && ans.signed_drawing_url
      ? el('img', {
          className:
            'w-full max-w-md mx-auto rounded-2xl bg-white border-2 border-[#85C850] object-contain p-1',
          attrs: { src: ans.signed_drawing_url, alt: `${player.display_name}の手書き回答` },
        })
      : el('div', {
          className:
            'w-full rounded-2xl bg-[#0B1F14] border-2 border-[#85C850] p-6 text-center text-2xl sm:text-3xl font-black text-white break-words leading-snug',
          text: ans.answer_text || '（未回答）',
        });

  dlg.dialog.appendChild(
    el('div', {
      className: 'dark-surface-ctx slope-dialog max-w-lg',
      children: [
        el('div', {
          className: 'flex items-center justify-between gap-2',
          children: [
            el('div', {
              className: 'flex items-center gap-2 min-w-0',
              children: [
                renderUserAvatar(
                  player.display_name,
                  player.avatar_url,
                  'w-8 h-8 text-xs',
                  player.equipped_cosmetics,
                ),
                el('h2', {
                  className: 'text-sm sm:text-base font-black text-white truncate',
                  attrs: { id: titleId },
                  children: [
                    renderStyledDisplayName(
                      player.display_name,
                      player.equipped_cosmetics,
                      'text-sm sm:text-base font-black text-white truncate',
                    ),
                  ],
                }),
              ],
            }),
            closeBtn,
          ],
        }),
        content,
      ],
    }),
  );
  dlg.show();
}

export function mountGame(ctx: ArcadeGameMountContext): ArcadeGameInstance {
  let destroyed = false;
  const audio = new SlopeAudio();

  const myUserId = ctx.myUserId || getState().me?.user_id || '';
  const maxUnlockLevel = Math.max(ctx.logboardLevel ?? 1, ctx.initialArcadeLevel ?? 1);

  const reactionBar = createPlayerReactionBar();
  let watchBroadcaster: ReturnType<typeof createPlayerWatchBroadcaster> | null = null;
  const ensureWatchBroadcaster = () => {
    if (!watchBroadcaster) {
      watchBroadcaster = createPlayerWatchBroadcaster({
        myUserId,
        onReaction: (ev) => reactionBar.pushReaction(ev),
        onSpectatorCountChange: (cnt) => reactionBar.setSpectatorCount(cnt),
      });
    }
    return watchBroadcaster;
  };
  const stopWatchBroadcaster = () => {
    if (watchBroadcaster) {
      watchBroadcaster.stop();
      watchBroadcaster = null;
    }
  };

  let availableGenres: string[] = [...DEFAULT_GENRES];
  let lobbyRooms: IcchiLobbyRoomItem[] = [];
  let lobbyLoading = true;
  let lobbySub: { stop: () => void } | null = null;
  let showCreateForm = false;

  // 新規部屋作成フォーム状態
  let formTitle = '';
  const formGenres = new Set<string>(); // 空 = 全ジャンルおまかせ
  let formWinMode: 'total' | 'streak' | 'endless' = 'total';
  let formTargetClears = 10;
  let formTimeLimitSec = 45;

  // 現在入室中のルーム状態
  let roomDetail: IcchiRoomDetailPayload | null = null;
  let roomSub: { stop: () => void } | null = null;
  let actionBusy = false;

  // 回答入力状態（ラウンドが変わったら自動リセット）
  let activeAnswerRound = -1;
  let answerTab: 'text' | 'draw' = 'text';
  let draftText = '';
  let drawStrokes: DrawStroke[] = [];
  let selectedPen: PenDeco = GAME_CONFIG.decorations.pen[0];
  let isEraser = false;
  let brushWidth: number = BRUSH_PRESETS[1].w; // 初期値「中」(6.5)に正しく一致させる
  let localSubmittedThisRound = false;
  let lastSubmittedSummary: { type: 'text'; text: string } | { type: 'draw' } | null = null;

  // ホスト除外ボタンの2段階確認（誤タップ防止）
  let pendingKickUserId: string | null = null;
  let pendingKickTimer: number | null = null;

  // 演出管理
  let lastRevealedRoundAnimated = -1;
  let revealCountdownActive = false;
  let lastCelebratedClearCount = 0;

  // 専用クラス .icchi-stage により、縦スクロール＆iOSテキスト入力選択＆暗背景コントラストを確実に両立
  const stageEl = el('div', {
    className: 'icchi-stage dark-surface-ctx flex flex-col',
  });

  clearChildren(ctx.container);
  ctx.container.appendChild(stageEl);

  const clearPendingKick = () => {
    pendingKickUserId = null;
    if (pendingKickTimer !== null) {
      window.clearTimeout(pendingKickTimer);
      pendingKickTimer = null;
    }
  };

  const stopRealtime = () => {
    if (roomSub) {
      roomSub.stop();
      roomSub = null;
    }
  };

  const stopLobbyRealtime = () => {
    if (lobbySub) {
      lobbySub.stop();
      lobbySub = null;
    }
  };

  const startLobbyRealtime = () => {
    if (lobbySub || destroyed || roomDetail) return;
    try {
      lobbySub = subscribeIcchiLobby(() => {
        if (!destroyed && !roomDetail) {
          void loadLobby(true);
        }
      });
    } catch {
      // Realtime未接続環境でもロビー表示を維持
    }
  };

  // 制限時間カウントダウン用タイマー（500ms更新）
  let deadlineTriggeredForRound = -1;
  const timerInterval = window.setInterval(() => {
    if (destroyed || !roomDetail) return;
    const rm = roomDetail.room;
    if (rm.status !== 'answering' || !rm.round_deadline_at) return;

    const remSec = computeRemainingSec(rm.round_deadline_at);
    if (remSec === null) return;
    const badge = document.getElementById('icchi-timer-badge');
    if (badge) {
      applyTimerBadgeStyle(badge, remSec);
    }

    if (remSec <= 0 && deadlineTriggeredForRound !== rm.round_number) {
      deadlineTriggeredForRound = rm.round_number;
      void forceRevealIcchiRound(rm.id)
        .then((d) => applyRoomDetail(d))
        .catch(() => {});
    }
  }, 500);

  // WebSocket 切断時の軽いバックアップ同期（18秒間隔・入室中かつタブ表示中のみ）
  const backupSyncInterval = window.setInterval(() => {
    if (destroyed || !roomDetail || document.visibilityState !== 'visible') return;
    void refreshCurrentRoomSilently();
  }, 18_000);

  async function loadLobby(silent = false): Promise<void> {
    if (!silent) {
      lobbyLoading = true;
      render();
    }
    try {
      const res = await fetchIcchiLobby();
      if (destroyed) return;
      if (res.genres?.length) availableGenres = res.genres;
      lobbyRooms = res.rooms ?? [];
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        ctx.onAuthError(err);
        return;
      }
      if (!silent) {
        showToast(
          'ルーム一覧の取得に失敗しました。通信状況をご確認のうえ再読み込みしてください。',
          'error',
        );
      }
    } finally {
      lobbyLoading = false;
      if (!destroyed && !roomDetail) {
        startLobbyRealtime();
        render();
      }
    }
  }

  async function refreshCurrentRoomSilently(): Promise<void> {
    if (!roomDetail) return;
    try {
      const latest = await fetchIcchiRoomDetail(roomDetail.room.id);
      if (destroyed || !roomDetail) return;
      applyRoomDetail(latest);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        stopRealtime();
        roomDetail = null;
        showToast('部屋が解散されました。', 'info');
        void loadLobby();
      }
    }
  }

  function renderStatusChipsInto(container: HTMLElement, detail: IcchiRoomDetailPayload): void {
    clearChildren(container);
    const rm = detail.room;
    const isHost = rm.host_user_id === myUserId;

    for (const p of detail.players) {
      const isMe = p.user_id === myUserId;
      const isConfirmingKick = pendingKickUserId === p.user_id;

      const kickBtn =
        isHost && !isMe
          ? el('button', {
              className: isConfirmingKick
                ? 'ml-auto rounded-lg bg-[#9F1239] border border-[#FDA4AF] px-2 py-0.5 text-[11px] font-black text-white shrink-0'
                : 'ml-auto rounded-lg bg-[#2A1318] hover:bg-[#4C1D24] border border-[#7F1D1D] px-2 py-0.5 text-[11px] font-bold text-[#FECDD3] shrink-0',
              text: isConfirmingKick ? '本当に除外？' : '除外',
              attrs: {
                type: 'button',
                title: isConfirmingKick
                  ? 'もう一度押すとこのメンバーを退室させます'
                  : '離席中のプレイヤーを退室させます（2回タップで確定）',
              },
            })
          : null;

      kickBtn?.addEventListener('click', async () => {
        if (pendingKickUserId !== p.user_id) {
          clearPendingKick();
          pendingKickUserId = p.user_id;
          pendingKickTimer = window.setTimeout(() => {
            pendingKickUserId = null;
            if (roomDetail) {
              const slot = document.getElementById('icchi-status-chips');
              if (slot) renderStatusChipsInto(slot, roomDetail);
            }
          }, 4000);
          renderStatusChipsInto(container, detail);
          return;
        }
        clearPendingKick();
        const updated = await kickIcchiPlayer(rm.id, p.user_id).catch(() => null);
        if (updated) applyRoomDetail(updated);
      });

      const statusBadge = p.has_answered
        ? el('span', {
            className:
              'shrink-0 rounded-full bg-[#166534] border border-[#4ADE80] px-2 py-0.5 text-[10px] font-black text-[#DCFCE7]',
            text: '✓ 回答済',
          })
        : el('span', {
            className:
              'shrink-0 rounded-full bg-[#2B2618] border border-[#78716C] px-2 py-0.5 text-[10px] font-bold text-[#E7E5E4]',
            text: '入力中…',
          });

      container.appendChild(
        el('div', {
          className: p.has_answered
            ? 'rounded-xl bg-[#11311E] border-2 border-[#4ADE80] px-2.5 py-2 flex items-center gap-2 min-w-0'
            : 'rounded-xl bg-[#0D1A13] border border-[#355A42] px-2.5 py-2 flex items-center gap-2 min-w-0',
          children: [
            renderUserAvatar(
              p.display_name,
              p.avatar_url,
              'w-7 h-7 text-[11px]',
              p.equipped_cosmetics,
            ),
            el('div', {
              className: 'min-w-0 flex-1 flex flex-col gap-0.5',
              children: [
                el('span', {
                  className: 'text-xs font-black text-white truncate',
                  text: `${p.display_name}${isMe ? ' (あなた)' : ''}`,
                }),
                el('div', {
                  className: 'flex items-center gap-1',
                  children: [statusBadge],
                }),
              ],
            }),
            kickBtn,
          ],
        }),
      );
    }
  }

  /**
   * 回答フェーズ中に同じラウンドの人数・回答者ステータスが更新された際、
   * テキスト入力フォーカスや手書きキャンバスを一切リセットせずに該当DOMのみ差分更新する
   */
  function syncAnsweringLiveDom(detail: IcchiRoomDetailPayload): void {
    const rm = detail.room;
    const cntEl = document.getElementById('icchi-answered-counter');
    if (cntEl) {
      cntEl.textContent = `回答済み ${rm.answered_count} / ${rm.player_count}人`;
    }
    const barEl = document.getElementById('icchi-answered-progress');
    if (barEl) {
      const pct =
        rm.player_count > 0 ? Math.min(100, Math.round((rm.answered_count / rm.player_count) * 100)) : 0;
      barEl.style.width = `${pct}%`;
    }
    const forceBtn = document.getElementById('icchi-force-reveal-btn') as HTMLButtonElement | null;
    if (forceBtn) {
      forceBtn.textContent = `⚡ 今の回答者だけで一斉オープン (${rm.answered_count}/${rm.player_count}人)`;
      forceBtn.disabled = actionBusy || rm.answered_count === 0;
    }
    const chipsEl = document.getElementById('icchi-status-chips');
    if (chipsEl) {
      renderStatusChipsInto(chipsEl, detail);
    }
  }

  function connectRoomRealtime(roomId: string): void {
    stopRealtime();
    roomSub = subscribeIcchiRoom({
      roomId,
      onRoomRowUpdated: (nextRow) => {
        if (destroyed || !roomDetail) return;
        const prevStatus = roomDetail.room.status;
        const prevRound = roomDetail.room.round_number;
        const nextStatus = nextRow.status ?? prevStatus;
        const nextRound = nextRow.round_number ?? prevRound;

        // 回答フェーズ中のカウント変化は入力欄を壊さず即座に数字だけ反映しつつ、回答者バッジも差分更新
        if (
          prevStatus === 'answering' &&
          nextStatus === 'answering' &&
          prevRound === nextRound
        ) {
          roomDetail.room.answered_count =
            nextRow.answered_count ?? roomDetail.room.answered_count;
          roomDetail.room.player_count =
            nextRow.player_count ?? roomDetail.room.player_count;
          syncAnsweringLiveDom(roomDetail);
          return;
        }

        // フェーズ遷移または新ラウンド開始時は詳細（公開時は全員の回答＆署名URL）を1回取得
        void refreshCurrentRoomSilently();
      },
      onPlayersChanged: () => {
        if (destroyed || !roomDetail) return;
        // 回答フェーズ中も誰が回答済みになったかを入力欄を壊さずライブ反映する
        void refreshCurrentRoomSilently();
      },
    });
  }

  function applyRoomDetail(next: IcchiRoomDetailPayload, forceFullRender = false): void {
    const prevRoom = roomDetail?.room ?? null;
    const prevClear = prevRoom?.clear_count ?? next.room.clear_count;
    const sameAnsweringRound =
      !forceFullRender &&
      prevRoom !== null &&
      prevRoom.id === next.room.id &&
      prevRoom.status === 'answering' &&
      next.room.status === 'answering' &&
      prevRoom.round_number === next.room.round_number &&
      prevRoom.host_user_id === next.room.host_user_id;

    roomDetail = next;

    // 同じ回答ラウンド内の定期同期・他メンバー回答通知は、入力フォーカス＆手書き線を壊さないよう部分更新のみ実行
    if (sameAnsweringRound) {
      localSubmittedThisRound = localSubmittedThisRound || next.my_submitted;
      syncAnsweringLiveDom(next);
      return;
    }

    clearPendingKick();

    // 新しいラウンドに入ったらローカル回答欄を初期化
    if (next.room.status === 'answering' && next.room.round_number !== activeAnswerRound) {
      activeAnswerRound = next.room.round_number;
      draftText = '';
      drawStrokes = [];
      localSubmittedThisRound = next.my_submitted;
      lastSubmittedSummary = null;

      if (next.room.clear_count > prevClear && next.room.clear_count > lastCelebratedClearCount) {
        lastCelebratedClearCount = next.room.clear_count;
        audio.playMilestone();
        launchConfetti();
        const eq = ctx.equippedCosmetics ?? getCachedCosmetics();
        const fx = getRewardById(eq.icchiEffectId);
        showToast(
          `${fx?.stampText || '⭕ 全員一致！'} クリア ${next.room.clear_count} 問目！`,
          'success',
          3200,
        );
      }
    }

    // 一斉オープン演出（「せーの…オープン！！」）
    if (
      next.room.status === 'revealing' &&
      next.room.round_number !== lastRevealedRoundAnimated
    ) {
      lastRevealedRoundAnimated = next.room.round_number;
      revealCountdownActive = true;
      audio.playStart();
      render();
      window.setTimeout(() => {
        if (destroyed) return;
        revealCountdownActive = false;
        if (roomDetail?.room.auto_matched) {
          audio.playMilestone();
          launchConfetti();
        }
        render();
      }, 950);
      return;
    }

    // ゲーム達成終了時のXP・レベルアップ反映
    if (next.room.status === 'finished' && next.my_xp_result) {
      const xpRes = next.my_xp_result;
      ctx.onBestOrXpUpdated({
        arcadeLevel: xpRes.new_level,
        arcadeXp: xpRes.arcade_xp,
        dailyXpEarned: xpRes.daily_xp_earned,
      });
      if (xpRes.leveled_up) {
        audio.playLevelUp();
        launchConfetti();
        openLevelUpRewardsModal({
          track: 'arcade',
          oldLevel: xpRes.old_level,
          newLevel: xpRes.new_level,
          equippedCosmetics: ctx.equippedCosmetics ?? getCachedCosmetics(),
          onCosmeticsUpdated: (c) => ctx.onCosmeticsUpdated?.(c),
        });
      } else {
        launchConfetti();
      }
    }

    render();
  }

  async function enterRoom(detail: IcchiRoomDetailPayload): Promise<void> {
    stopLobbyRealtime();
    lastCelebratedClearCount = detail.room.clear_count;
    activeAnswerRound = -1;
    applyRoomDetail(detail, true);
    connectRoomRealtime(detail.room.id);
  }

  async function handleExitCurrentRoom(): Promise<void> {
    clearPendingKick();
    if (!roomDetail) {
      ctx.onExitToLobby();
      return;
    }
    const rid = roomDetail.room.id;
    stopRealtime();
    stopWatchBroadcaster();
    roomDetail = null;
    await leaveIcchiRoom(rid);
    if (!destroyed) {
      void loadLobby();
    }
  }

  // =========================================================================
  // 画面レンダリング（1: 部屋一覧ロビー / 2: ルーム内各フェーズ）
  // =========================================================================
  function render(): void {
    if (destroyed) return;
    clearChildren(stageEl);

    if (!roomDetail) {
      renderRoomLobby();
      return;
    }

    renderActiveRoom(roomDetail);
  }

  function renderRoomLobby(): void {
    const backBtn = el('button', {
      className: 'arcade-nav-btn',
      text: '← 梨Arcade ロビーへ戻る',
      attrs: { type: 'button' },
    });
    backBtn.addEventListener('click', () => ctx.onExitToLobby());

    const refreshBtn = el('button', {
      className: 'arcade-nav-btn',
      text: '↻ 部屋一覧を更新',
      attrs: { type: 'button' },
    });
    refreshBtn.addEventListener('click', () => void loadLobby());

    const toggleCreateBtn = el('button', {
      className: 'arcade-play-btn sm:w-auto px-5 py-2.5 text-sm',
      text: showCreateForm ? '✕ 作成フォームを閉じる' : '＋ 新しい部屋をつくる',
      attrs: { type: 'button' },
    });
    toggleCreateBtn.addEventListener('click', () => {
      showCreateForm = !showCreateForm;
      render();
    });

    const header = el('header', {
      className:
        'arcade-header px-3 sm:px-6 py-3 flex items-center justify-between gap-2 flex-wrap shrink-0',
      children: [
        el('div', {
          className: 'flex items-center gap-2.5',
          children: [
            el('span', {
              className:
                'rounded-lg bg-[#183D26] border border-[#85C850] px-2.5 py-1 text-xs font-black text-[#D9F99D]',
              text: '2〜20人マルチ',
            }),
            el('h1', {
              className: 'text-base sm:text-xl font-black arcade-neon-sign',
              text: '一致するまで終われまテン',
            }),
          ],
        }),
        el('div', {
          className: 'flex items-center gap-2 flex-wrap',
          children: [refreshBtn, backBtn],
        }),
      ],
    });

    const main = el('main', {
      className: 'w-full max-w-4xl mx-auto p-3 sm:p-6 pb-16 flex flex-col gap-4',
    });

    // ルール説明＆部屋作成ボタンバー
    main.appendChild(
      el('section', {
        className:
          'arcade-status-banner flex items-center justify-between gap-3 flex-wrap',
        children: [
          el('div', {
            className: 'flex flex-col gap-1.5',
            children: [
              el('p', {
                className: 'text-sm sm:text-base font-black text-[#F2FFE6] leading-snug',
                text: 'お題に対して参加者全員の答え（テキスト または 手書き）が一致するまで挑戦！',
              }),
              el('p', {
                className: 'text-xs font-bold text-[#B8DFC2]',
                text: '合言葉不要で1タップ合流OK（最大20人同時プレイ・目標達成で全員にArcade XP付与）',
              }),
            ],
          }),
          toggleCreateBtn,
        ],
      }),
    );

    // 部屋作成フォーム
    if (showCreateForm) {
      const titleInput = el('input', {
        className:
          'w-full rounded-xl border-2 border-[#4CA35B] px-3.5 py-2.5 text-sm sm:text-base font-bold focus:border-[#A3E635] focus:outline-none',
        attrs: {
          type: 'text',
          maxlength: '28',
          placeholder: '部屋名（空欄なら「〇〇の部屋」になります）',
          value: formTitle,
        },
      });
      titleInput.addEventListener('input', () => {
        formTitle = titleInput.value;
      });

      const genreChips = el('div', { className: 'flex flex-wrap gap-2' });
      const allGenreBtn = el('button', {
        className:
          formGenres.size === 0
            ? 'rounded-full bg-[#2E723C] border-2 border-[#A3E635] text-white px-3.5 py-1.5 text-xs font-black'
            : 'rounded-full bg-[#0A1811] border border-[#356345] text-[#C4E6CC] px-3.5 py-1.5 text-xs font-bold',
        text: '🎲 全ジャンルおまかせ',
        attrs: { type: 'button' },
      });
      allGenreBtn.addEventListener('click', () => {
        formGenres.clear();
        render();
      });
      genreChips.appendChild(allGenreBtn);

      for (const g of availableGenres) {
        const selected = formGenres.has(g);
        const gb = el('button', {
          className: selected
            ? 'rounded-full bg-[#2E723C] border-2 border-[#A3E635] text-white px-3.5 py-1.5 text-xs font-black'
            : 'rounded-full bg-[#0A1811] border border-[#356345] text-[#C4E6CC] px-3.5 py-1.5 text-xs font-bold',
          text: selected ? `✓ ${g}` : g,
          attrs: { type: 'button' },
        });
        gb.addEventListener('click', () => {
          if (formGenres.has(g)) formGenres.delete(g);
          else formGenres.add(g);
          render();
        });
        genreChips.appendChild(gb);
      }

      const modePresets: Array<{
        label: string;
        winMode: 'total' | 'streak' | 'endless';
        target: number;
      }> = [
        { label: '累計 5問一致', winMode: 'total', target: 5 },
        { label: '累計 10問一致（定番）', winMode: 'total', target: 10 },
        { label: '連続 3問一致', winMode: 'streak', target: 3 },
        { label: '連続 5問一致', winMode: 'streak', target: 5 },
        { label: 'エンドレス', winMode: 'endless', target: 10 },
      ];

      const modeWrap = el('div', { className: 'flex flex-wrap gap-2' });
      for (const mp of modePresets) {
        const active = formWinMode === mp.winMode && formTargetClears === mp.target;
        const b = el('button', {
          className: active
            ? 'rounded-xl bg-[#2E723C] border-2 border-[#A3E635] text-white px-3.5 py-2 text-xs font-black'
            : 'rounded-xl bg-[#0A1811] border border-[#356345] text-[#C4E6CC] px-3.5 py-2 text-xs font-bold',
          text: mp.label,
          attrs: { type: 'button' },
        });
        b.addEventListener('click', () => {
          formWinMode = mp.winMode;
          formTargetClears = mp.target;
          render();
        });
        modeWrap.appendChild(b);
      }

      const timerWrap = el('div', { className: 'flex flex-wrap gap-2' });
      for (const sec of [0, 30, 45, 60]) {
        const active = formTimeLimitSec === sec;
        const b = el('button', {
          className: active
            ? 'rounded-xl bg-[#2E723C] border-2 border-[#A3E635] text-white px-3.5 py-2 text-xs font-black'
            : 'rounded-xl bg-[#0A1811] border border-[#356345] text-[#C4E6CC] px-3.5 py-2 text-xs font-bold',
          text: sec === 0 ? '制限なし' : `${sec}秒`,
          attrs: { type: 'button' },
        });
        b.addEventListener('click', () => {
          formTimeLimitSec = sec;
          render();
        });
        timerWrap.appendChild(b);
      }

      const handleCreateSubmit = async () => {
        if (actionBusy) return;
        actionBusy = true;
        render();
        try {
          const created = await createIcchiRoom({
            roomTitle: formTitle,
            selectedGenres: Array.from(formGenres),
            winMode: formWinMode,
            targetClears: formTargetClears,
            timeLimitSec: formTimeLimitSec,
          });
          showCreateForm = false;
          await enterRoom(created);
        } catch (err) {
          if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
            ctx.onAuthError(err);
            return;
          }
          showToast('部屋の作成に失敗しました。', 'error');
        } finally {
          actionBusy = false;
          render();
        }
      };

      titleInput.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && !ev.isComposing) {
          ev.preventDefault();
          void handleCreateSubmit();
        }
      });

      const createSubmitBtn = el('button', {
        className: 'arcade-play-btn py-3 text-sm sm:text-base',
        text: actionBusy ? '部屋を作成中...' : '🚪 この設定で部屋を立てる',
        attrs: { type: 'button' },
      });
      if (actionBusy) createSubmitBtn.disabled = true;
      createSubmitBtn.addEventListener('click', () => void handleCreateSubmit());

      main.appendChild(
        el('section', {
          className:
            'rounded-3xl bg-[#0C1D13] border-2 border-[#4CA35B] p-4 sm:p-5 flex flex-col gap-4',
          children: [
            el('h2', {
              className: 'text-base font-black text-[#F2FFE6]',
              text: '✨ 新しい部屋の設定',
            }),
            el('div', {
              className: 'flex flex-col gap-1.5',
              children: [
                el('label', {
                  className: 'text-xs font-black text-[#C4E6CC]',
                  text: '部屋の名前（任意）',
                }),
                titleInput,
              ],
            }),
            el('div', {
              className: 'flex flex-col gap-1.5',
              children: [
                el('span', {
                  className: 'text-xs font-black text-[#C4E6CC]',
                  text:
                    formGenres.size === 0
                      ? '出題ジャンル：全8ジャンルおまかせ（全264問）'
                      : `出題ジャンル：${formGenres.size}ジャンル選択中（複数選択OK）`,
                }),
                genreChips,
              ],
            }),
            el('div', {
              className: 'flex flex-col gap-1.5',
              children: [
                el('span', {
                  className: 'text-xs font-black text-[#C4E6CC]',
                  text: 'クリア目標ルール',
                }),
                modeWrap,
              ],
            }),
            el('div', {
              className: 'flex flex-col gap-1.5',
              children: [
                el('span', {
                  className: 'text-xs font-black text-[#C4E6CC]',
                  text: '1問あたりの回答制限時間',
                }),
                timerWrap,
              ],
            }),
            createSubmitBtn,
          ],
        }),
      );
    }

    // 現在開いている部屋一覧
    const roomsList = el('div', { className: 'grid grid-cols-1 sm:grid-cols-2 gap-3' });
    if (lobbyLoading) {
      roomsList.appendChild(
        el('p', {
          className: 'sm:col-span-2 py-10 text-center text-sm font-bold text-[#B8DFC2]',
          text: '参加可能な部屋を探しています...',
        }),
      );
    } else if (lobbyRooms.length === 0) {
      roomsList.appendChild(
        el('div', {
          className:
            'sm:col-span-2 rounded-2xl bg-[#0B1911] border border-[#2F593D] p-8 text-center flex flex-col gap-2',
          children: [
            el('p', {
              className: 'text-base font-black text-white',
              text: '現在開いている部屋はありません',
            }),
            el('p', {
              className: 'text-xs sm:text-sm font-bold text-[#B0D9BC]',
              text: '上の「＋ 新しい部屋をつくる」から部屋を立てると、他のメンバーがワンタップで合流できます！',
            }),
          ],
        }),
      );
    } else {
      for (const r of lobbyRooms) {
        const isFull = r.player_count >= 20;
        const statusLabel =
          r.status === 'waiting'
            ? '🟢 参加受付中'
            : `🟡 第${r.round_number}問 進行中（クリア${r.clear_count}・途中合流OK）`;
        const ruleLabel = formatRuleShort(r.win_mode, r.target_clears, r.time_limit_sec);

        const joinBtn = el('button', {
          className: isFull
            ? 'rounded-xl bg-[#1A261E] text-[#8AA694] px-4 py-2.5 text-xs sm:text-sm font-black cursor-not-allowed'
            : 'arcade-play-btn py-2.5 text-sm',
          text: isFull ? '満員 (20/20)' : '▶ ワンタップで合流する',
          attrs: { type: 'button' },
        });
        if (isFull || actionBusy) joinBtn.disabled = true;
        joinBtn.addEventListener('click', async () => {
          if (actionBusy) return;
          actionBusy = true;
          render();
          try {
            const joined = await joinIcchiRoom(r.id);
            await enterRoom(joined);
          } catch (err) {
            if (err instanceof ApiError && err.code === 'ROOM_FULL') {
              showToast('部屋が満員（20人）になりました。', 'error');
            } else {
              showToast('入室に失敗しました。', 'error');
            }
            void loadLobby();
          } finally {
            actionBusy = false;
          }
        });

        roomsList.appendChild(
          el('article', {
            className:
              'rounded-2xl bg-[#0D1F15] border-2 border-[#3C7A4E] p-4 flex flex-col justify-between gap-3 shadow-md',
            children: [
              el('div', {
                className: 'flex flex-col gap-2',
                children: [
                  el('div', {
                    className: 'flex items-center justify-between gap-2 flex-wrap',
                    children: [
                      el('span', {
                        className: 'text-xs font-black text-[#D9F99D]',
                        text: statusLabel,
                      }),
                      el('span', {
                        className:
                          'rounded-full bg-[#153321] border border-[#4FA35E] px-2.5 py-0.5 text-xs font-black text-[#FDE047]',
                        text: `${r.player_count} / 20人`,
                      }),
                    ],
                  }),
                  el('h3', {
                    className: 'text-base sm:text-lg font-black text-white truncate',
                    text: r.room_title,
                  }),
                  el('div', {
                    className: 'flex items-center gap-2 text-xs font-bold text-[#C4E6CC] flex-wrap',
                    children: [
                      renderUserAvatar(r.host_name, r.host_avatar_url, 'w-6 h-6 text-[10px]'),
                      el('span', { text: `ホスト: ${r.host_name}` }),
                      el('span', {
                        className:
                          'rounded-md bg-[#112B1C] border border-[#2F5E3F] px-2 py-0.5 text-[11px] font-bold text-[#DCFCE7]',
                        text: ruleLabel,
                      }),
                    ],
                  }),
                ],
              }),
              joinBtn,
            ],
          }),
        );
      }
    }

    main.appendChild(
      el('section', {
        className: 'flex flex-col gap-2.5',
        children: [
          el('h2', {
            className: 'text-sm sm:text-base font-black arcade-neon-sign px-1',
            text: '🚪 現在開いているルーム一覧',
          }),
          roomsList,
        ],
      }),
    );

    stageEl.appendChild(header);
    stageEl.appendChild(main);
  }

  function renderActiveRoom(detail: IcchiRoomDetailPayload): void {
    const rm = detail.room;
    const isHost = rm.host_user_id === myUserId;
    const hostPlayer = detail.players.find((p) => p.user_id === rm.host_user_id);
    const hostName = hostPlayer?.display_name ?? 'ホスト';

    const goalText =
      rm.win_mode === 'endless'
        ? `累計一致 ${rm.clear_count}回（エンドレス）`
        : rm.win_mode === 'streak'
          ? `連続 ${rm.streak_count} / ${rm.target_clears}問 クリア`
          : `クリア ${rm.clear_count} / ${rm.target_clears}問`;

    const leaveBtn = el('button', {
      className: 'arcade-nav-btn',
      text: '🚪 部屋を出る',
      attrs: { type: 'button' },
    });
    leaveBtn.addEventListener('click', () => void handleExitCurrentRoom());

    const timerBadgeEl =
      rm.status === 'answering' && rm.round_deadline_at
        ? (() => {
            const b = el('span', { attrs: { id: 'icchi-timer-badge' } });
            const rem = computeRemainingSec(rm.round_deadline_at);
            applyTimerBadgeStyle(b, rem ?? rm.time_limit_sec);
            return b;
          })()
        : null;

    // 進行カウント常時表示ヘッダーバー
    const topHud = el('header', {
      className:
        'arcade-header px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2 flex-wrap shrink-0',
      children: [
        el('div', {
          className: 'flex items-center gap-2 flex-wrap',
          children: [
            el('span', {
              className:
                'rounded-xl bg-[#2E723C] border border-[#85C850] px-3 py-1 text-xs sm:text-sm font-black text-white',
              text: rm.round_number > 0 ? `第 ${rm.round_number} 問` : '待機室',
            }),
            el('span', {
              className:
                'rounded-xl bg-[#2C2307] border border-[#FACC15] px-3 py-1 text-xs sm:text-sm font-black text-[#FEF08A]',
              text: goalText,
            }),
            el('span', {
              attrs: { id: 'icchi-answered-counter' },
              className:
                'rounded-xl bg-[#0F2A1B] border border-[#4CA35B] px-3 py-1 text-xs sm:text-sm font-black text-[#DCFCE7]',
              text:
                rm.status === 'waiting'
                  ? `参加中 ${rm.player_count} / 20人`
                  : `回答済み ${rm.answered_count} / ${rm.player_count}人`,
            }),
            timerBadgeEl,
          ],
        }),
        el('div', {
          className: 'flex items-center gap-2',
          children: [
            reactionBar.toggleBtnEl,
            el('span', {
              className: 'hidden md:inline text-xs font-bold text-[#B8DFC2] truncate max-w-[180px]',
              text: rm.room_title,
            }),
            leaveBtn,
          ],
        }),
      ],
    });

    const body = el('main', {
      className: 'w-full max-w-5xl mx-auto p-3 sm:p-5 flex flex-col gap-4 pb-20',
    });

    // =========================================================================
    // 1. 待機室フェーズ
    // =========================================================================
    if (rm.status === 'waiting') {
      const canStart = detail.players.length >= 2;
      const startBtn = isHost
        ? el('button', {
            className: canStart
              ? 'arcade-play-btn max-w-md mx-auto py-3.5 text-base'
              : 'w-full max-w-md mx-auto rounded-xl bg-[#18291E] border border-[#3B664A] py-3.5 px-4 text-sm font-black text-[#B8DFC2] cursor-not-allowed',
            text: actionBusy
              ? 'ゲームを開始しています...'
              : canStart
                ? `▶ このメンバー（${detail.players.length}人）でスタート！`
                : 'あと1人以上参加すると開始できます（2〜20人）',
            attrs: { type: 'button' },
          })
        : el('div', {
            className:
              'rounded-2xl bg-[#10291A] border border-[#4CA35B] px-4 py-3 text-center text-sm font-black text-[#DCFCE7]',
            text: `👑 ${hostName} さんがゲームを開始するのを待っています…`,
          });

      if (isHost && startBtn instanceof HTMLButtonElement) {
        if (!canStart || actionBusy) startBtn.disabled = true;
        startBtn.addEventListener('click', async () => {
          actionBusy = true;
          render();
          try {
            const started = await startIcchiRound(rm.id);
            applyRoomDetail(started, true);
          } catch {
            showToast('開始に失敗しました。2人以上揃っているか確認してください。', 'error');
          } finally {
            actionBusy = false;
            render();
          }
        });
      }

      const playersGrid = el('div', {
        className: 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5',
      });
      for (const p of detail.players) {
        const badge = renderUserTitleBadge(p.equipped_cosmetics, true);
        const isRoomHost = p.user_id === rm.host_user_id;
        const isMe = p.user_id === myUserId;
        playersGrid.appendChild(
          el('div', {
            className: isMe
              ? 'rounded-2xl bg-[#133320] border-2 border-[#85C850] p-3 flex items-center gap-2.5 min-w-0'
              : 'rounded-2xl bg-[#0D1E15] border border-[#3C7A4E] p-3 flex items-center gap-2.5 min-w-0',
            children: [
              renderUserAvatar(
                p.display_name,
                p.avatar_url,
                'w-9 h-9 text-xs',
                p.equipped_cosmetics,
              ),
              el('div', {
                className: 'min-w-0 flex-1 flex flex-col gap-0.5',
                children: [
                  el('div', {
                    className: 'flex items-center gap-1.5 min-w-0',
                    children: [
                      renderStyledDisplayName(
                        `${isRoomHost ? '👑 ' : ''}${p.display_name}`,
                        p.equipped_cosmetics,
                        'text-sm font-black text-white truncate',
                      ),
                      isMe
                        ? el('span', {
                            className:
                              'shrink-0 rounded-full bg-[#2E723C] px-1.5 py-0.5 text-[10px] font-black text-white',
                            text: 'あなた',
                          })
                        : null,
                    ],
                  }),
                  badge,
                ],
              }),
            ],
          }),
        );
      }

      body.appendChild(
        el('section', {
          className:
            'rounded-3xl bg-[#0A1911] border-2 border-[#4CA35B] p-5 sm:p-6 flex flex-col gap-5',
          children: [
            el('div', {
              className: 'text-center flex flex-col items-center gap-2',
              children: [
                el('h2', {
                  className: 'text-xl sm:text-2xl font-black text-white',
                  text: `🚪 ${rm.room_title}（${detail.players.length} / 20人）`,
                }),
                el('div', {
                  className: 'flex flex-wrap items-center justify-center gap-2',
                  children: [
                    el('span', {
                      className:
                        'rounded-full bg-[#153522] border border-[#4CA35B] px-3 py-1 text-xs font-black text-[#DCFCE7]',
                      text: `ルール：${formatRuleShort(rm.win_mode, rm.target_clears, rm.time_limit_sec)}`,
                    }),
                    el('span', {
                      className:
                        'rounded-full bg-[#11261B] border border-[#356345] px-3 py-1 text-xs font-bold text-[#C4E6CC]',
                      text:
                        rm.selected_genres.length > 0
                          ? `ジャンル：${rm.selected_genres.join('・')}`
                          : 'ジャンル：全8ジャンルおまかせ（264問）',
                    }),
                  ],
                }),
                el('p', {
                  className: 'text-xs font-bold text-[#B0D9BC]',
                  text: '他のメンバーは梨Arcadeの『一致するまで終われまテン』部屋一覧から1タップで参加できます',
                }),
              ],
            }),
            playersGrid,
            startBtn,
          ],
        }),
      );
    }

    // =========================================================================
    // 2. 回答入力フェーズ（テキスト ＆ 400x240手書き両対応）
    // =========================================================================
    if (rm.status === 'answering') {
      const pct =
        rm.player_count > 0
          ? Math.min(100, Math.round((rm.answered_count / rm.player_count) * 100))
          : 0;
      const progressFill = el('div', {
        attrs: { id: 'icchi-answered-progress' },
        className:
          'h-full rounded-full bg-gradient-to-r from-[#2E723C] via-[#85C850] to-[#FACC15] transition-all duration-300',
      });
      progressFill.style.width = `${pct}%`;

      // お題カード（視認性最優先・大きな文字＋進捗バー）
      body.appendChild(
        el('section', {
          className:
            'rounded-3xl bg-gradient-to-br from-[#133823] to-[#0A1D12] border-2 border-[#FACC15] p-5 sm:p-6 text-center shadow-xl flex flex-col gap-2.5',
          children: [
            el('div', {
              className: 'flex items-center justify-center gap-2 flex-wrap',
              children: [
                el('span', {
                  className:
                    'rounded-full bg-[#091A10] border border-[#85C850] px-3.5 py-0.5 text-xs sm:text-sm font-black text-[#D9F99D]',
                  text: `ジャンル：${rm.current_prompt_genre || 'おまかせ'}`,
                }),
                el('span', {
                  className: 'text-xs font-bold text-[#FEF08A]',
                  text: 'みんなが思い浮かべそうな答えを書こう！',
                }),
              ],
            }),
            el('h2', {
              className: 'text-xl sm:text-3xl font-black text-white leading-snug break-words',
              text: `Q. ${rm.current_prompt_text}`,
            }),
            el('div', {
              className: 'w-full max-w-md mx-auto h-2 rounded-full bg-white/15 overflow-hidden mt-1',
              children: [progressFill],
            }),
          ],
        }),
      );

      // タブ切替（テキスト回答 / 手書き回答）
      const tabTextBtn = el('button', {
        className:
          answerTab === 'text'
            ? 'flex-1 rounded-xl bg-[#2E723C] border-2 border-[#A3E635] py-2.5 px-3 text-sm font-black text-white shadow'
            : 'flex-1 rounded-xl bg-[#0D1E15] border border-[#356345] py-2.5 px-3 text-sm font-bold text-[#C4E6CC] hover:bg-[#142C1E]',
        text: '⌨️ テキストで回答',
        attrs: { type: 'button', 'aria-pressed': answerTab === 'text' ? 'true' : 'false' },
      });
      tabTextBtn.addEventListener('click', () => {
        if (answerTab === 'text') return;
        answerTab = 'text';
        render();
      });

      const tabDrawBtn = el('button', {
        className:
          answerTab === 'draw'
            ? 'flex-1 rounded-xl bg-[#2E723C] border-2 border-[#A3E635] py-2.5 px-3 text-sm font-black text-white shadow'
            : 'flex-1 rounded-xl bg-[#0D1E15] border border-[#356345] py-2.5 px-3 text-sm font-bold text-[#C4E6CC] hover:bg-[#142C1E]',
        text: '🎨 手書きイラストで回答',
        attrs: { type: 'button', 'aria-pressed': answerTab === 'draw' ? 'true' : 'false' },
      });
      tabDrawBtn.addEventListener('click', () => {
        if (answerTab === 'draw') return;
        answerTab = 'draw';
        render();
      });

      const answerBox = el('section', {
        className:
          'rounded-3xl bg-[#0B1B12] border-2 border-[#3C7A4E] p-4 sm:p-5 flex flex-col gap-3.5',
        children: [
          el('div', {
            className: 'flex gap-2',
            children: [tabTextBtn, tabDrawBtn],
          }),
        ],
      });

      if (localSubmittedThisRound) {
        const submittedLabel =
          lastSubmittedSummary?.type === 'text'
            ? `✅ 提出済み：「${lastSubmittedSummary.text}」`
            : lastSubmittedSummary?.type === 'draw'
              ? '✅ 提出済み（手書きイラスト）'
              : '✅ あなたの回答は提出済みです！';
        answerBox.appendChild(
          el('div', {
            className:
              'rounded-2xl bg-[#143B23] border-2 border-[#4ADE80] px-4 py-2.5 text-center flex flex-col gap-0.5',
            children: [
              el('p', {
                className: 'text-sm font-black text-[#ECFCCB] break-words',
                text: submittedLabel,
              }),
              el('p', {
                className: 'text-xs font-bold text-[#BBF7D0]',
                text: '他のメンバーの回答を待っています（オープン前なら下から書き直して再提出できます）',
              }),
            ],
          }),
        );
      }

      if (answerTab === 'text') {
        const input = el('input', {
          className:
            'w-full rounded-2xl border-2 border-[#4CA35B] px-4 py-3.5 text-lg font-black focus:border-[#A3E635] focus:outline-none',
          attrs: {
            type: 'text',
            maxlength: '80',
            enterkeyhint: 'send',
            autocomplete: 'off',
            placeholder: 'ここに答えを入力！（最大40文字・Enterで提出）',
            value: draftText,
          },
        });

        const counter = el('span', {
          className: 'text-xs font-black text-[#C4E6CC] tabular-nums',
        });

        const submitTextBtn = el('button', {
          className: 'arcade-play-btn py-3 text-sm sm:text-base disabled:opacity-45 disabled:cursor-not-allowed',
          attrs: { type: 'button' },
        });

        const syncTextControls = () => {
          const trimmed = draftText.trim();
          const len = countChars(trimmed);
          const over = len > 40;
          counter.textContent = `${len} / 40文字`;
          counter.className = over
            ? 'text-xs font-black text-[#FDA4AF] tabular-nums'
            : 'text-xs font-black text-[#C4E6CC] tabular-nums';
          submitTextBtn.disabled = actionBusy || len === 0 || over;
          submitTextBtn.textContent = actionBusy
            ? '送信中...'
            : localSubmittedThisRound
              ? '↻ このテキストで上書き提出する'
              : '✓ このテキストで回答を提出！';
        };
        syncTextControls();

        const handleSubmitText = async () => {
          const trimmed = draftText.trim();
          const len = countChars(trimmed);
          if (len === 0 || len > 40 || actionBusy) {
            if (len === 0 || len > 40) {
              showToast('1〜40文字で入力してください。', 'error');
            }
            return;
          }
          actionBusy = true;
          syncTextControls();
          try {
            const updated = await submitIcchiTextAnswer(rm.id, trimmed);
            localSubmittedThisRound = true;
            lastSubmittedSummary = { type: 'text', text: trimmed };
            showToast('回答を提出しました！', 'success', 1800);
            applyRoomDetail(updated, true);
          } catch {
            showToast('回答の送信に失敗しました。もう一度お試しください。', 'error');
          } finally {
            actionBusy = false;
            syncTextControls();
          }
        };

        input.addEventListener('input', () => {
          draftText = input.value;
          syncTextControls();
        });
        input.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' && !ev.isComposing) {
            ev.preventDefault();
            void handleSubmitText();
          }
        });
        submitTextBtn.addEventListener('click', () => void handleSubmitText());

        answerBox.appendChild(input);
        answerBox.appendChild(
          el('div', {
            className: 'flex items-center justify-between gap-2 flex-wrap px-0.5',
            children: [
              el('span', {
                className: 'text-xs font-bold text-[#A5D4B3]',
                text: '🔒 全員がオープンするまで他の人には一切見えません',
              }),
              counter,
            ],
          }),
        );
        answerBox.appendChild(submitTextBtn);
      } else {
        // 400x240 ミニ手書きキャンバス（ツール切替時に画面全体を再描画しないスムーズ実装）
        const activeToolLabel = el('div', {
          className:
            'flex items-center justify-between gap-2 flex-wrap px-1 text-xs font-black text-[#DCFCE7]',
        });

        const drawCanvas = el('canvas', {
          className:
            'w-full max-w-[440px] aspect-[5/3] mx-auto rounded-2xl bg-white border-2 border-[#85C850] touch-none cursor-crosshair shadow-inner',
          attrs: { width: String(DRAW_W), height: String(DRAW_H) },
        });
        const dctx = drawCanvas.getContext('2d')!;

        const undoBtn = el('button', {
          className:
            'rounded-xl bg-[#163120] hover:bg-[#1F442D] border border-[#3C7A4E] px-3 py-2 text-xs font-black text-white disabled:opacity-40 disabled:cursor-not-allowed',
          text: '↩ 1手戻す',
          attrs: { type: 'button' },
        });

        const clearBtn = el('button', {
          className:
            'rounded-xl bg-[#38141C] hover:bg-[#4F1D28] border border-[#FB7185]/60 px-3 py-2 text-xs font-black text-[#FFE4E6] disabled:opacity-40 disabled:cursor-not-allowed',
          text: '🗑 全消し',
          attrs: { type: 'button' },
        });

        const submitDrawBtn = el('button', {
          className:
            'arcade-play-btn py-3 text-sm sm:text-base disabled:opacity-45 disabled:cursor-not-allowed',
          attrs: { type: 'button' },
        });

        const penButtons: Array<{ pen: PenDeco; btn: HTMLButtonElement }> = [];
        const widthButtons: Array<{ w: number; label: string; btn: HTMLButtonElement }> = [];
        const eraserBtn = el('button', {
          text: '🧽 消しゴム',
          attrs: { type: 'button' },
        });

        const syncDrawToolbarUi = () => {
          const widthMeta = BRUSH_PRESETS.find((p) => p.w === brushWidth) ?? BRUSH_PRESETS[1];
          clearChildren(activeToolLabel);
          activeToolLabel.append(
            el('span', {
              text: isEraser
                ? `🧽 消しゴム使用中（太さ：${widthMeta.label}）`
                : `🖊 ペン：${selectedPen.label}（太さ：${widthMeta.label}）`,
            }),
            el('span', {
              className: 'text-[11px] font-bold text-[#A5D4B3]',
              text:
                drawStrokes.length > 0
                  ? `${drawStrokes.length}画 描画済み`
                  : '白い枠の中に指やマウスで描いてください',
            }),
          );

          for (const { pen, btn } of penButtons) {
            const active = !isEraser && selectedPen.id === pen.id;
            btn.className = active
              ? 'w-8 h-8 rounded-full border-2 border-white ring-2 ring-[#A3E635] scale-110 transition shrink-0'
              : 'w-8 h-8 rounded-full border-2 border-[#355E43] opacity-90 hover:opacity-100 hover:scale-105 transition shrink-0';
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
          }

          for (const { w, btn } of widthButtons) {
            const active = brushWidth === w;
            btn.className = active
              ? 'rounded-xl bg-[#2E723C] border-2 border-[#A3E635] text-white px-3 py-2 text-xs font-black'
              : 'rounded-xl bg-[#0F2418] border border-[#356345] text-[#C4E6CC] px-3 py-2 text-xs font-bold';
          }

          eraserBtn.className = isEraser
            ? 'rounded-xl bg-[#2E723C] border-2 border-[#A3E635] text-white px-3 py-2 text-xs font-black'
            : 'rounded-xl bg-[#0F2418] border border-[#356345] text-[#C4E6CC] px-3 py-2 text-xs font-bold';

          const empty = drawStrokes.length === 0;
          undoBtn.disabled = empty || actionBusy;
          clearBtn.disabled = empty || actionBusy;
          submitDrawBtn.disabled = empty || actionBusy;
          submitDrawBtn.textContent = actionBusy
            ? 'イラストを送信中...'
            : localSubmittedThisRound
              ? '↻ イラストを上書き提出する'
              : '🎨 この手書きイラストで回答を提出！';
        };

        const redrawMini = () => {
          dctx.fillStyle = '#FFFFFF';
          dctx.fillRect(0, 0, DRAW_W, DRAW_H);
          for (const st of drawStrokes) {
            if (st.points.length < 2) continue;
            dctx.save();
            dctx.lineCap = 'round';
            dctx.lineJoin = 'round';
            dctx.lineWidth = st.width;
            if (st.isEraser) {
              dctx.strokeStyle = '#FFFFFF';
            } else {
              const pen = GAME_CONFIG.decorations.pen.find((p) => p.id === st.penId);
              if (pen?.isGradient && pen.gradientStops) {
                const g = dctx.createLinearGradient(0, 0, DRAW_W, DRAW_H);
                g.addColorStop(0, pen.gradientStops[0]);
                g.addColorStop(0.5, pen.gradientStops[1] ?? pen.gradientStops[0]);
                g.addColorStop(1, pen.gradientStops[2] ?? pen.gradientStops[0]);
                dctx.strokeStyle = g;
              } else {
                dctx.strokeStyle = pen?.color ?? '#1B4D2E';
              }
            }
            dctx.beginPath();
            dctx.moveTo(st.points[0].x, st.points[0].y);
            for (let i = 1; i < st.points.length; i++) {
              dctx.lineTo(st.points[i].x, st.points[i].y);
            }
            dctx.stroke();
            dctx.restore();
          }
        };
        redrawMini();

        let curStroke: DrawStroke | null = null;
        const ptFromEv = (ev: PointerEvent) => {
          const r = drawCanvas.getBoundingClientRect();
          return {
            x: ((ev.clientX - r.left) / r.width) * DRAW_W,
            y: ((ev.clientY - r.top) / r.height) * DRAW_H,
          };
        };

        const blockTouch = (ev: Event) => ev.preventDefault();
        drawCanvas.addEventListener('touchstart', blockTouch, { passive: false });
        drawCanvas.addEventListener('touchmove', blockTouch, { passive: false });
        drawCanvas.addEventListener('pointerdown', (ev) => {
          ev.preventDefault();
          drawCanvas.setPointerCapture(ev.pointerId);
          const p = ptFromEv(ev);
          curStroke = {
            penId: selectedPen.id,
            isEraser,
            width: isEraser ? brushWidth * 2.2 : brushWidth,
            points: [p, { x: p.x + 0.1, y: p.y + 0.1 }],
          };
          drawStrokes.push(curStroke);
          redrawMini();
          syncDrawToolbarUi();
        });
        drawCanvas.addEventListener('pointermove', (ev) => {
          if (!curStroke) return;
          ev.preventDefault();
          curStroke.points.push(ptFromEv(ev));
          redrawMini();
        });
        const finishStroke = (ev: PointerEvent) => {
          curStroke = null;
          if (drawCanvas.hasPointerCapture(ev.pointerId)) {
            drawCanvas.releasePointerCapture(ev.pointerId);
          }
        };
        drawCanvas.addEventListener('pointerup', finishStroke);
        drawCanvas.addEventListener('pointercancel', finishStroke);

        // コンパクトな円形カラーパレット（解放済みペン色すべてをスッキリ配置）
        const unlockedPens = GAME_CONFIG.decorations.pen.filter(
          (p) => p.requiredLevel <= maxUnlockLevel,
        );
        const penBar = el('div', {
          className:
            'flex flex-wrap gap-2 justify-center items-center rounded-2xl bg-[#08130D] border border-[#264A32] p-2.5',
        });
        for (const p of unlockedPens) {
          const b = el('button', {
            attrs: {
              type: 'button',
              title: p.label,
              'aria-label': `ペン色：${p.label}`,
            },
          });
          b.style.background =
            p.isGradient && p.gradientStops
              ? `linear-gradient(135deg, ${p.gradientStops.join(', ')})`
              : p.color;
          b.addEventListener('click', () => {
            isEraser = false;
            selectedPen = p;
            syncDrawToolbarUi();
          });
          penButtons.push({ pen: p, btn: b });
          penBar.appendChild(b);
        }

        const utilBar = el('div', { className: 'flex flex-wrap gap-2 justify-center items-center' });
        for (const preset of BRUSH_PRESETS) {
          const wb = el('button', {
            text: preset.label,
            attrs: { type: 'button', title: `太さ：${preset.label}` },
          });
          wb.addEventListener('click', () => {
            brushWidth = preset.w;
            syncDrawToolbarUi();
          });
          widthButtons.push({ w: preset.w, label: preset.label, btn: wb });
          utilBar.appendChild(wb);
        }

        eraserBtn.addEventListener('click', () => {
          isEraser = !isEraser;
          syncDrawToolbarUi();
        });

        undoBtn.addEventListener('click', () => {
          if (drawStrokes.length === 0) return;
          drawStrokes.pop();
          redrawMini();
          syncDrawToolbarUi();
        });

        clearBtn.addEventListener('click', () => {
          if (drawStrokes.length === 0) return;
          drawStrokes = [];
          redrawMini();
          syncDrawToolbarUi();
        });

        utilBar.append(eraserBtn, undoBtn, clearBtn);

        submitDrawBtn.addEventListener('click', async () => {
          if (drawStrokes.length === 0 || actionBusy) {
            if (drawStrokes.length === 0) {
              showToast('イラストを描いてから提出してください。', 'error');
            }
            return;
          }
          actionBusy = true;
          syncDrawToolbarUi();
          try {
            const compressed = await compressCanvasUnder80KB(drawCanvas);
            const updated = await submitIcchiDrawingAnswer(rm.id, compressed);
            localSubmittedThisRound = true;
            lastSubmittedSummary = { type: 'draw' };
            showToast('手書きイラストを提出しました！', 'success', 1800);
            applyRoomDetail(updated, true);
          } catch {
            showToast('手書き回答のアップロードに失敗しました。', 'error');
          } finally {
            actionBusy = false;
            syncDrawToolbarUi();
          }
        });

        syncDrawToolbarUi();
        answerBox.append(activeToolLabel, drawCanvas, penBar, utilBar, submitDrawBtn);
      }

      body.appendChild(answerBox);

      // 参加者ステータス＆ホスト進行保護メニュー（強制オープン・2段階確認除外）
      const statusChips = el('div', {
        attrs: { id: 'icchi-status-chips' },
        className: 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2',
      });
      renderStatusChipsInto(statusChips, detail);

      const hostForceRevealBtn = isHost
        ? el('button', {
            attrs: { id: 'icchi-force-reveal-btn', type: 'button' },
            className:
              'arcade-rank-btn sm:w-auto px-4 py-2 disabled:opacity-45 disabled:cursor-not-allowed',
            text: `⚡ 今の回答者だけで一斉オープン (${rm.answered_count}/${rm.player_count}人)`,
          })
        : null;
      if (hostForceRevealBtn) {
        hostForceRevealBtn.disabled = actionBusy || rm.answered_count === 0;
        hostForceRevealBtn.addEventListener('click', async () => {
          if (actionBusy || rm.answered_count === 0) return;
          actionBusy = true;
          hostForceRevealBtn.disabled = true;
          hostForceRevealBtn.textContent = 'オープン中...';
          try {
            const updated = await forceRevealIcchiRound(rm.id);
            applyRoomDetail(updated, true);
          } catch {
            showToast('一斉オープンに失敗しました。', 'error');
          } finally {
            actionBusy = false;
          }
        });
      }

      body.appendChild(
        el('section', {
          className: 'flex flex-col gap-2.5',
          children: [
            el('div', {
              className: 'flex items-center justify-between gap-2 flex-wrap',
              children: [
                el('span', {
                  className: 'text-xs sm:text-sm font-black text-[#C4E6CC]',
                  text: '👥 みんなの回答状況（オープンまで中身は秘密）',
                }),
                hostForceRevealBtn,
              ],
            }),
            statusChips,
          ],
        }),
      );
    }

    // =========================================================================
    // 3. 一斉オープン＆一致判定フェーズ
    // =========================================================================
    if (rm.status === 'revealing') {
      if (revealCountdownActive) {
        body.appendChild(
          el('div', {
            className:
              'my-10 rounded-3xl bg-[#0E2919] border-2 border-[#FACC15] p-10 text-center flex flex-col gap-3 shadow-2xl',
            children: [
              el('p', {
                className: 'text-sm sm:text-base font-black text-[#FEF08A] tracking-widest',
                text: 'みんなの回答が出揃いました！',
              }),
              el('h2', {
                className: 'text-3xl sm:text-5xl font-black arcade-neon-sign',
                text: 'せーの……オープン！！',
              }),
            ],
          }),
        );
      } else {
        const ansByUser = new Map<string, IcchiRevealedAnswer>(
          detail.revealed_answers.map((a) => [a.user_id, a]),
        );

        // テキスト回答の最多一致サマリー（大人数でも一目で傾向が分かる）
        const textTally = new Map<string, { sample: string; count: number }>();
        for (const a of detail.revealed_answers) {
          if (a.answer_type !== 'text') continue;
          const key = normalizeForTally(a.answer_text);
          if (!key) continue;
          const cur = textTally.get(key);
          if (cur) cur.count += 1;
          else textTally.set(key, { sample: a.answer_text.trim(), count: 1 });
        }
        const topTextGroup = Array.from(textTally.values()).sort((a, b) => b.count - a.count)[0];

        const summaryBadge = rm.auto_matched
          ? el('span', {
              className:
                'rounded-full bg-[#FEF08A] text-[#422006] px-3.5 py-1 text-xs sm:text-sm font-black shadow',
              text: '🎉 自動判定：テキスト全員一致！',
            })
          : topTextGroup && topTextGroup.count >= 2
            ? el('span', {
                className:
                  'rounded-full bg-[#153824] border border-[#85C850] text-[#ECFCCB] px-3 py-1 text-xs font-black',
                text: `最多回答：「${topTextGroup.sample}」（${topTextGroup.count}人）`,
              })
            : null;

        body.appendChild(
          el('section', {
            className:
              'rounded-2xl bg-[#102C1C] border-2 border-[#FACC15] px-4 py-3.5 flex items-center justify-between gap-2.5 flex-wrap',
            children: [
              el('div', {
                className: 'flex flex-col gap-0.5 min-w-0',
                children: [
                  el('span', {
                    className: 'text-[11px] font-black text-[#D9F99D]',
                    text: `第 ${rm.round_number} 問のお題`,
                  }),
                  el('p', {
                    className: 'text-base sm:text-xl font-black text-white leading-snug break-words',
                    text: `Q. ${rm.current_prompt_text}`,
                  }),
                ],
              }),
              summaryBadge,
            ],
          }),
        );

        const cardsGrid = el('div', {
          className:
            detail.players.length > 8
              ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3'
              : 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5',
        });

        for (const p of detail.players) {
          const ans = ansByUser.get(p.user_id);
          const isMe = p.user_id === myUserId;
          const cardReward = getRewardById(p.equipped_cosmetics?.icchiCardFrameId);
          const titleBadge = renderUserTitleBadge(p.equipped_cosmetics, true);

          const cardEl = el('article', {
            className:
              'rounded-2xl overflow-hidden flex flex-col justify-between transition shadow-md',
          });
          if (ans) {
            cardEl.classList.add('cursor-pointer', 'hover:scale-[1.015]');
          }
          cardEl.style.backgroundColor = cardReward?.cardBg || '#0E2217';
          cardEl.style.border = `2px solid ${cardReward?.cardBorder || (isMe ? '#A3E635' : '#4CA35B')}`;
          if (cardReward?.glow) cardEl.style.boxShadow = cardReward.glow;

          const votePill = p.vote
            ? el('span', {
                className:
                  p.vote === 'ok'
                    ? 'shrink-0 rounded-full bg-[#166534] border border-[#4ADE80] px-2 py-0.5 text-[10px] font-black text-[#DCFCE7]'
                    : 'shrink-0 rounded-full bg-[#7F1D1D] border border-[#FDA4AF] px-2 py-0.5 text-[10px] font-black text-[#FFE4E6]',
                text: p.vote === 'ok' ? '⭕ 一致' : '❌ 不一致',
              })
            : null;

          const cardHeader = el('div', {
            className: 'px-3 py-2 flex flex-col gap-1',
            children: [
              el('div', {
                className: 'flex items-center justify-between gap-1.5',
                children: [
                  el('div', {
                    className: 'flex items-center gap-1.5 min-w-0',
                    children: [
                      renderUserAvatar(
                        p.display_name,
                        p.avatar_url,
                        'w-6 h-6 text-[10px]',
                        p.equipped_cosmetics,
                      ),
                      renderStyledDisplayName(
                        p.display_name,
                        p.equipped_cosmetics,
                        'text-xs sm:text-sm font-black text-white truncate',
                      ),
                      isMe
                        ? el('span', {
                            className:
                              'shrink-0 rounded-full bg-black/40 border border-white/30 px-1.5 py-0.2 text-[9px] font-black text-[#ECFCCB]',
                            text: 'あなた',
                          })
                        : null,
                    ],
                  }),
                  votePill,
                ],
              }),
              titleBadge
                ? el('div', { className: 'flex items-center', children: [titleBadge] })
                : null,
            ],
          });
          cardHeader.style.backgroundColor = cardReward?.headerBg || '#153824';

          let answerView: HTMLElement;
          if (!ans) {
            answerView = el('div', {
              className:
                'p-6 min-h-[96px] flex items-center justify-center text-center text-sm font-bold text-[#B9D9C4]',
              text: '（未回答）',
            });
          } else if (ans.answer_type === 'draw' && ans.signed_drawing_url) {
            answerView = el('div', {
              className: 'p-2 flex flex-col gap-1 flex-1 justify-between',
              children: [
                el('div', {
                  className: 'rounded-xl bg-white p-1.5 flex items-center justify-center',
                  children: [
                    el('img', {
                      className: 'w-full aspect-[5/3] object-contain',
                      attrs: { src: ans.signed_drawing_url, alt: `${p.display_name}の手書き回答` },
                    }),
                  ],
                }),
                el('span', {
                  className: 'text-center text-[10px] font-bold text-[#B8DFC2]',
                  text: '🔍 タップで拡大',
                }),
              ],
            });
          } else {
            const charLen = countChars(ans.answer_text);
            const sizeCls =
              charLen <= 8
                ? 'text-2xl sm:text-3xl'
                : charLen <= 18
                  ? 'text-lg sm:text-xl'
                  : 'text-sm sm:text-base';
            answerView = el('div', {
              className: 'p-4 min-h-[104px] flex-1 flex flex-col items-center justify-center gap-1.5',
              children: [
                el('p', {
                  className: `${sizeCls} font-black text-white text-center break-words leading-snug w-full`,
                  text: ans.answer_text,
                }),
                el('span', {
                  className: 'text-[10px] font-bold text-[#A5D4B3]/85',
                  text: '🔍 タップで拡大',
                }),
              ],
            });
          }

          if (ans) {
            cardEl.addEventListener('click', () => openAnswerZoomModal(p, ans));
          }

          cardEl.append(cardHeader, answerView);
          cardsGrid.appendChild(cardEl);
        }

        // 投票＆ホスト確定パネル
        const myPlayer = detail.players.find((p) => p.user_id === myUserId);
        const okVotes = detail.players.filter((p) => p.vote === 'ok').length;
        const ngVotes = detail.players.filter((p) => p.vote === 'ng').length;

        const voteOkBtn = el('button', {
          className:
            myPlayer?.vote === 'ok'
              ? 'rounded-xl bg-[#1F6B3B] border-2 border-[#A3E635] px-4 py-2 text-xs sm:text-sm font-black text-white shadow'
              : 'rounded-xl bg-[#123320] hover:bg-[#1B4A2F] border border-[#4ADE80] px-4 py-2 text-xs sm:text-sm font-black text-[#DCFCE7]',
          text: `${myPlayer?.vote === 'ok' ? '✓ ' : ''}⭕ 一致に投票 (${okVotes})`,
          attrs: { type: 'button', 'aria-pressed': myPlayer?.vote === 'ok' ? 'true' : 'false' },
        });
        voteOkBtn.addEventListener('click', async () => {
          const d = await castIcchiVote(rm.id, 'ok').catch(() => null);
          if (d) applyRoomDetail(d, true);
        });

        const voteNgBtn = el('button', {
          className:
            myPlayer?.vote === 'ng'
              ? 'rounded-xl bg-[#881337] border-2 border-[#FDA4AF] px-4 py-2 text-xs sm:text-sm font-black text-white shadow'
              : 'rounded-xl bg-[#33131A] hover:bg-[#4D1D27] border border-[#FB7185] px-4 py-2 text-xs sm:text-sm font-black text-[#FFE4E6]',
          text: `${myPlayer?.vote === 'ng' ? '✓ ' : ''}❌ 不一致に投票 (${ngVotes})`,
          attrs: { type: 'button', 'aria-pressed': myPlayer?.vote === 'ng' ? 'true' : 'false' },
        });
        voteNgBtn.addEventListener('click', async () => {
          const d = await castIcchiVote(rm.id, 'ng').catch(() => null);
          if (d) applyRoomDetail(d, true);
        });

        const makeJudgeBtn = (
          cls: string,
          label: string,
          onRun: () => Promise<IcchiRoomDetailPayload>,
        ): HTMLButtonElement => {
          const b = el('button', {
            className: `${cls} disabled:opacity-45 disabled:cursor-not-allowed`,
            text: actionBusy ? '処理中...' : label,
            attrs: { type: 'button' },
          });
          if (actionBusy) b.disabled = true;
          b.addEventListener('click', async () => {
            if (actionBusy) return;
            actionBusy = true;
            render();
            try {
              const d = await onRun();
              applyRoomDetail(d, true);
            } catch {
              showToast('判定の送信に失敗しました。もう一度お試しください。', 'error');
            } finally {
              actionBusy = false;
              render();
            }
          });
          return b;
        };

        const hostJudgeSection = isHost
          ? el('div', {
              className: 'flex flex-col gap-2.5 pt-3 border-t border-[#2C593D]',
              children: [
                el('span', {
                  className: 'text-xs font-black text-[#FEF08A]',
                  text: '👑 ホスト最終判定（押すと次の問題へ進みます）',
                }),
                el('div', {
                  className: 'grid grid-cols-1 sm:grid-cols-3 gap-2.5',
                  children: [
                    makeJudgeBtn('arcade-play-btn py-3 text-sm', '⭕ 全員一致！（クリア +1）', () =>
                      judgeIcchiRound(rm.id, 'matched'),
                    ),
                    makeJudgeBtn(
                      'rounded-xl bg-[#4A1520] hover:bg-[#611C2A] border-2 border-[#FB7185] py-3 px-3 text-sm font-black text-white',
                      '❌ 不一致…（次のお題へ）',
                      () => judgeIcchiRound(rm.id, 'unmatched'),
                    ),
                    makeJudgeBtn(
                      'arcade-rank-btn py-3 text-sm',
                      '🔁 同じお題でもう1回！',
                      () => judgeIcchiRound(rm.id, 'retry_same'),
                    ),
                  ],
                }),
                rm.win_mode === 'endless' && rm.clear_count > 0
                  ? makeJudgeBtn(
                      'rounded-xl bg-[#423209] hover:bg-[#59440D] border-2 border-[#FACC15] py-2.5 px-4 text-sm font-black text-[#FEF08A]',
                      `🏁 エンドレスを終了してXPを受け取る（現在 ${rm.clear_count} 問一致）`,
                      () => finishIcchiGame(rm.id),
                    )
                  : null,
              ],
            })
          : el('p', {
              className:
                'rounded-xl bg-[#0F2418] border border-[#2C593D] px-3.5 py-2.5 text-center text-xs sm:text-sm font-bold text-[#DCFCE7]',
              text: `投票を押しつつ、👑 ${hostName} さんの最終判定をお待ちください（カードタップで拡大できます）`,
            });

        body.appendChild(cardsGrid);

        body.appendChild(
          el('section', {
            className:
              'rounded-3xl bg-[#0B1C13] border-2 border-[#4CA35B] p-4 sm:p-5 flex flex-col gap-3',
            children: [
              el('div', {
                className: 'flex items-center justify-between gap-2.5 flex-wrap',
                children: [
                  el('span', {
                    className: 'text-sm font-black text-[#F2FFE6]',
                    text: '🗳️ みんなの一致リアクション投票',
                  }),
                  el('div', {
                    className: 'flex items-center gap-2 flex-wrap',
                    children: [voteOkBtn, voteNgBtn],
                  }),
                ],
              }),
              hostJudgeSection,
            ],
          }),
        );
      }
    }

    // =========================================================================
    // 4. 目標達成クリアリザルト画面
    // =========================================================================
    if (rm.status === 'finished') {
      const meRow = detail.players.find((p) => p.user_id === myUserId);
      const gainedXp =
        detail.my_xp_result?.gained_xp ?? meRow?.reward_xp_granted ?? 0;

      const replayBtn = isHost
        ? el('button', {
            className: 'arcade-play-btn py-3 text-base disabled:opacity-45',
            text: actionBusy ? '新しいゲームを準備中...' : '↻ 同じメンバーでもう1ゲーム遊ぶ！',
            attrs: { type: 'button' },
          })
        : el('p', {
            className: 'text-xs sm:text-sm font-bold text-[#C4E6CC]',
            text: `👑 ${hostName} さんが再戦を開始するとそのまま次のゲームが始まります`,
          });

      if (isHost && replayBtn instanceof HTMLButtonElement) {
        if (actionBusy) replayBtn.disabled = true;
        replayBtn.addEventListener('click', async () => {
          if (actionBusy) return;
          actionBusy = true;
          render();
          try {
            const started = await startIcchiRound(rm.id);
            applyRoomDetail(started, true);
          } catch {
            showToast('再戦の開始に失敗しました。', 'error');
          } finally {
            actionBusy = false;
            render();
          }
        });
      }

      const backToRoomsBtn = el('button', {
        className: 'arcade-rank-btn py-2.5 text-sm',
        text: '🚪 部屋を抜けてルーム一覧へ戻る',
        attrs: { type: 'button' },
      });
      backToRoomsBtn.addEventListener('click', () => void handleExitCurrentRoom());

      const memberStrip = el('div', {
        className: 'flex flex-wrap items-center justify-center gap-2 pt-1',
      });
      for (const p of detail.players) {
        memberStrip.appendChild(
          el('div', {
            className:
              'rounded-full bg-[#0F2619] border border-[#3C7A4E] pl-1.5 pr-3 py-1 flex items-center gap-1.5',
            children: [
              renderUserAvatar(
                p.display_name,
                p.avatar_url,
                'w-6 h-6 text-[10px]',
                p.equipped_cosmetics,
              ),
              el('span', {
                className: 'text-xs font-black text-white',
                text: p.display_name,
              }),
            ],
          }),
        );
      }

      body.appendChild(
        el('section', {
          className:
            'my-4 rounded-3xl bg-gradient-to-b from-[#163822] to-[#0A1811] border-2 border-[#FACC15] p-6 text-center flex flex-col gap-4 shadow-2xl max-w-xl mx-auto w-full',
          children: [
            el('span', {
              className:
                'self-center rounded-full bg-[#FEF08A] text-[#422006] px-4 py-1 text-xs font-black',
              text: '🎉 CONGRATULATIONS! クリア達成！',
            }),
            el('h2', {
              className: 'text-2xl sm:text-3xl font-black arcade-neon-sign',
              text: `全 ${rm.round_number} 問挑戦で ${rm.clear_count} 問一致クリア！`,
            }),
            el('p', {
              className: 'text-sm sm:text-base font-black text-[#DCFCE7]',
              text:
                gainedXp > 0
                  ? `参加報酬として Arcade XP +${gainedXp}pt を獲得しました！`
                  : 'クリア達成！（本日の獲得XP上限到達済み、または付与済みです）',
            }),
            memberStrip,
            replayBtn,
            backToRoomsBtn,
          ],
        }),
      );
    }

    ensureWatchBroadcaster().publishState(
      {
        kind: 'icchi',
        roomTitle: rm.room_title,
        status: rm.status,
        roundNumber: rm.round_number,
        clearCount: rm.clear_count,
        streakCount: rm.streak_count,
        promptGenre: rm.current_prompt_genre,
        promptText: rm.current_prompt_text,
        playerCount: rm.player_count,
        answeredCount: rm.answered_count,
        lastJudgment: rm.last_judgment,
      },
      {
        gameId: 'icchi_owarematen',
        gameTitle: '一致するまで終われまテン',
        status: 'playing',
        scoreLabel: `第${rm.round_number}問 / 一致${rm.clear_count}`,
        stageLabel: rm.room_title,
      },
    );

    stageEl.appendChild(topHud);
    stageEl.appendChild(reactionBar.outerBarEl);
    stageEl.appendChild(body);
  }

  void loadLobby();

  return {
    unmount: () => {
      destroyed = true;
      clearPendingKick();
      stopLobbyRealtime();
      stopWatchBroadcaster();
      reactionBar.destroy();
      window.clearInterval(timerInterval);
      window.clearInterval(backupSyncInterval);
      stopRealtime();
      if (roomDetail) {
        void leaveIcchiRoom(roomDetail.room.id);
        roomDetail = null;
      }
      audio.dispose();
      clearChildren(ctx.container);
    },
  };
}
