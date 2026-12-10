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

interface DrawStroke {
  penId: string;
  isEraser: boolean;
  width: number;
  points: Array<{ x: number; y: number }>;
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
  const overlay = el('div', {
    className:
      'fixed inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4',
  });
  const close = () => overlay.remove();

  const closeBtn = el('button', {
    className: 'arcade-nav-btn',
    text: '閉じる',
    attrs: { type: 'button' },
  });
  closeBtn.addEventListener('click', close);

  const content =
    ans.answer_type === 'draw' && ans.signed_drawing_url
      ? el('img', {
          className: 'w-full max-w-md rounded-2xl bg-white border-2 border-[#85C850] object-contain',
          attrs: { src: ans.signed_drawing_url, alt: `${player.display_name}の手書き回答` },
        })
      : el('div', {
          className:
            'w-full rounded-2xl bg-[#0B1F14] border-2 border-[#85C850] p-6 text-center text-2xl sm:text-3xl font-black text-[#E8FFAE] break-words',
          text: ans.answer_text || '（未回答）',
        });

  overlay.appendChild(
    el('div', {
      className: 'slope-dialog max-w-lg',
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
                renderStyledDisplayName(
                  player.display_name,
                  player.equipped_cosmetics,
                  'text-sm font-black text-white truncate',
                ),
              ],
            }),
            closeBtn,
          ],
        }),
        content,
      ],
    }),
  );
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  document.body.appendChild(overlay);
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
  let brushWidth = 6;
  let localSubmittedThisRound = false;

  // 演出管理
  let lastRevealedRoundAnimated = -1;
  let revealCountdownActive = false;
  let lastCelebratedClearCount = 0;

  const stageEl = el('div', {
    className:
      'slope-stage overflow-y-auto flex flex-col bg-[#060E0A] text-[#EAF7EC]',
  });
  stageEl.style.touchAction = 'pan-y';

  clearChildren(ctx.container);
  ctx.container.appendChild(stageEl);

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
    lobbySub = subscribeIcchiLobby(() => {
      if (!destroyed && !roomDetail) {
        void loadLobby(true);
      }
    });
  };

  // 制限時間カウントダウン用1秒タイマー
  let deadlineTriggeredForRound = -1;
  const timerInterval = window.setInterval(() => {
    if (destroyed || !roomDetail) return;
    const rm = roomDetail.room;
    if (rm.status !== 'answering' || !rm.round_deadline_at) return;

    const remSec = Math.max(
      0,
      Math.ceil((new Date(rm.round_deadline_at).getTime() - Date.now()) / 1000),
    );
    const badge = document.getElementById('icchi-timer-badge');
    if (badge) {
      badge.textContent = `⏱ 残り ${remSec}秒`;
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
          'ルーム一覧の取得に失敗しました（DBマイグレーション 0015 未適用の可能性があります）。',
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

        // 回答フェーズ中の人数カウント変化だけなら再フェッチせずそのまま即時反映（20人負荷ゼロ化！）
        if (
          prevStatus === 'answering' &&
          nextStatus === 'answering' &&
          prevRound === nextRound
        ) {
          roomDetail.room.answered_count =
            nextRow.answered_count ?? roomDetail.room.answered_count;
          roomDetail.room.player_count =
            nextRow.player_count ?? roomDetail.room.player_count;
          const cntEl = document.getElementById('icchi-answered-counter');
          if (cntEl) {
            cntEl.textContent = `回答済み ${roomDetail.room.answered_count} / ${roomDetail.room.player_count}人`;
          }
          return;
        }

        // フェーズ遷移または新ラウンド開始時は詳細（公開時は全員の回答＆署名URL）を1回取得
        void refreshCurrentRoomSilently();
      },
      onPlayersChanged: () => {
        if (destroyed || !roomDetail) return;
        // 待機室・公開中の投票・メンバー出入りを反映
        if (roomDetail.room.status !== 'answering') {
          void refreshCurrentRoomSilently();
        }
      },
    });
  }

  function applyRoomDetail(next: IcchiRoomDetailPayload): void {
    const prevClear = roomDetail?.room.clear_count ?? next.room.clear_count;
    roomDetail = next;

    // 新しいラウンドに入ったらローカル回答欄を初期化
    if (next.room.status === 'answering' && next.room.round_number !== activeAnswerRound) {
      activeAnswerRound = next.room.round_number;
      draftText = '';
      drawStrokes = [];
      localSubmittedThisRound = next.my_submitted;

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

    // 一斉オープン演出（「せーの…ドン！」）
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
    applyRoomDetail(detail);
    connectRoomRealtime(detail.room.id);
  }

  async function handleExitCurrentRoom(): Promise<void> {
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
      className: 'arcade-play-btn sm:w-auto px-5 py-2 text-xs sm:text-sm',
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
                'rounded-lg bg-[#183D26] border border-[#85C850] px-2.5 py-1 text-xs font-black text-[#C7F99B]',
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
      className: 'w-full max-w-4xl mx-auto p-3 sm:p-6 flex flex-col gap-4',
    });

    // ルール説明＆部屋作成ボタンバー
    main.appendChild(
      el('section', {
        className:
          'arcade-status-banner flex items-center justify-between gap-3 flex-wrap',
        children: [
          el('div', {
            className: 'flex flex-col gap-1',
            children: [
              el('p', {
                className: 'text-xs sm:text-sm font-black text-[#E8FFAE]',
                text: 'お題に対して参加者全員の答え（テキスト または 手書きイラスト）がピタリ一致するまで挑戦！',
              }),
              el('p', {
                className: 'text-[11px] font-bold text-[#9BC6A5]',
                text: '合言葉不要でワンタップ参加OK（最大20人同時プレイ・目標達成で全員にArcade XP付与）',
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
          'w-full rounded-xl bg-[#07120C] border border-[#386B48] px-3 py-2 text-sm text-white focus:border-[#85C850] focus:outline-none',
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

      const genreChips = el('div', { className: 'flex flex-wrap gap-1.5' });
      const allGenreBtn = el('button', {
        className:
          formGenres.size === 0
            ? 'rounded-full bg-[#2E723C] border border-[#85C850] text-white px-3 py-1 text-xs font-black'
            : 'rounded-full bg-[#0A1610] border border-[#2C5238] text-[#A9D4B5] px-3 py-1 text-xs font-bold',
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
            ? 'rounded-full bg-[#2E723C] border border-[#85C850] text-white px-3 py-1 text-xs font-black'
            : 'rounded-full bg-[#0A1610] border border-[#2C5238] text-[#A9D4B5] px-3 py-1 text-xs font-bold',
          text: g,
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

      const modeWrap = el('div', { className: 'flex flex-wrap gap-1.5' });
      for (const mp of modePresets) {
        const active = formWinMode === mp.winMode && formTargetClears === mp.target;
        const b = el('button', {
          className: active
            ? 'rounded-xl bg-[#2E723C] border border-[#85C850] text-white px-3 py-1.5 text-xs font-black'
            : 'rounded-xl bg-[#0A1610] border border-[#2C5238] text-[#A9D4B5] px-3 py-1.5 text-xs font-bold',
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

      const timerWrap = el('div', { className: 'flex flex-wrap gap-1.5' });
      for (const sec of [0, 30, 45, 60]) {
        const active = formTimeLimitSec === sec;
        const b = el('button', {
          className: active
            ? 'rounded-xl bg-[#2E723C] border border-[#85C850] text-white px-3 py-1.5 text-xs font-black'
            : 'rounded-xl bg-[#0A1610] border border-[#2C5238] text-[#A9D4B5] px-3 py-1.5 text-xs font-bold',
          text: sec === 0 ? '制限なし' : `${sec}秒`,
          attrs: { type: 'button' },
        });
        b.addEventListener('click', () => {
          formTimeLimitSec = sec;
          render();
        });
        timerWrap.appendChild(b);
      }

      const createSubmitBtn = el('button', {
        className: 'arcade-play-btn py-2.5 text-sm',
        text: actionBusy ? '部屋を作成中...' : '🚪 この設定で部屋を立てる',
        attrs: { type: 'button' },
      });
      if (actionBusy) createSubmitBtn.disabled = true;
      createSubmitBtn.addEventListener('click', async () => {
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
      });

      main.appendChild(
        el('section', {
          className:
            'rounded-3xl bg-[#0C1B12] border-2 border-[#4CA35B] p-4 sm:p-5 flex flex-col gap-3',
          children: [
            el('h2', {
              className: 'text-sm font-black text-[#E8FFAE]',
              text: '✨ 新しい部屋の設定',
            }),
            titleInput,
            el('div', {
              className: 'flex flex-col gap-1',
              children: [
                el('span', {
                  className: 'text-xs font-bold text-[#A5CEAF]',
                  text: '出題ジャンル（複数選択OK・全264問）',
                }),
                genreChips,
              ],
            }),
            el('div', {
              className: 'flex flex-col gap-1',
              children: [
                el('span', {
                  className: 'text-xs font-bold text-[#A5CEAF]',
                  text: 'クリア目標ルール',
                }),
                modeWrap,
              ],
            }),
            el('div', {
              className: 'flex flex-col gap-1',
              children: [
                el('span', {
                  className: 'text-xs font-bold text-[#A5CEAF]',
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
          className: 'sm:col-span-2 py-10 text-center text-xs font-bold text-[#9BC6A5]',
          text: '参加可能な部屋を探しています...',
        }),
      );
    } else if (lobbyRooms.length === 0) {
      roomsList.appendChild(
        el('div', {
          className:
            'sm:col-span-2 rounded-2xl bg-[#0B1710] border border-[#244530] p-8 text-center flex flex-col gap-2',
          children: [
            el('p', {
              className: 'text-sm font-black text-[#D4EFE0]',
              text: '現在開いている部屋はありません',
            }),
            el('p', {
              className: 'text-xs text-[#8EC29B]',
              text: '右上の「＋ 新しい部屋をつくる」から部屋を立てると、他のメンバーがワンタップで合流できます！',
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
            : `🟡 第${r.round_number}問 進行中（途中合流OK）`;
        const ruleLabel =
          r.win_mode === 'endless'
            ? 'エンドレス'
            : r.win_mode === 'streak'
              ? `連続${r.target_clears}問クリア目標`
              : `累計${r.target_clears}問クリア目標`;

        const joinBtn = el('button', {
          className: isFull
            ? 'rounded-xl bg-[#1A261E] text-[#6A8573] px-4 py-2 text-xs font-black cursor-not-allowed'
            : 'arcade-play-btn py-2 text-xs',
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
              'rounded-2xl bg-[#0D1E15] border-2 border-[#356945] p-4 flex flex-col justify-between gap-3',
            children: [
              el('div', {
                className: 'flex flex-col gap-1.5',
                children: [
                  el('div', {
                    className: 'flex items-center justify-between gap-2',
                    children: [
                      el('span', {
                        className: 'text-[11px] font-black text-[#C7F99B]',
                        text: statusLabel,
                      }),
                      el('span', {
                        className:
                          'rounded-full bg-[#153321] border border-[#4FA35E] px-2.5 py-0.5 text-xs font-black text-[#F4C95D]',
                        text: `${r.player_count} / 20人`,
                      }),
                    ],
                  }),
                  el('h3', {
                    className: 'text-base font-black text-white truncate',
                    text: r.room_title,
                  }),
                  el('div', {
                    className: 'flex items-center gap-2 text-xs font-bold text-[#A5CEAF]',
                    children: [
                      renderUserAvatar(r.host_name, r.host_avatar_url, 'w-5 h-5 text-[10px]'),
                      el('span', { text: `ホスト: ${r.host_name} ｜ ${ruleLabel}` }),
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
        className: 'flex flex-col gap-2',
        children: [
          el('h2', {
            className: 'text-sm font-black arcade-neon-sign px-1',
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

    const goalText =
      rm.win_mode === 'endless'
        ? `累計一致 ${rm.clear_count}回（エンドレス）`
        : rm.win_mode === 'streak'
          ? `連続 ${rm.streak_count} / ${rm.target_clears}問 クリア`
          : `${rm.clear_count} / ${rm.target_clears}問 クリア`;

    const leaveBtn = el('button', {
      className: 'arcade-nav-btn',
      text: '🚪 部屋を出る',
      attrs: { type: 'button' },
    });
    leaveBtn.addEventListener('click', () => void handleExitCurrentRoom());

    // 本家風カウント常時表示ヘッダーバー
    const topHud = el('header', {
      className:
        'arcade-header px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2 flex-wrap shrink-0',
      children: [
        el('div', {
          className: 'flex items-center gap-2 flex-wrap',
          children: [
            el('span', {
              className:
                'rounded-lg bg-[#2E723C] border border-[#85C850] px-2.5 py-1 text-xs sm:text-sm font-black text-white',
              text: rm.round_number > 0 ? `第 ${rm.round_number} 問` : '待機中',
            }),
            el('span', {
              className:
                'rounded-lg bg-[#261E08] border border-[#F4C95D] px-2.5 py-1 text-xs sm:text-sm font-black text-[#F4C95D]',
              text: goalText,
            }),
            el('span', {
              attrs: { id: 'icchi-answered-counter' },
              className:
                'rounded-lg bg-[#0E2418] border border-[#4CA35B] px-2.5 py-1 text-xs font-black text-[#C7F99B]',
              text:
                rm.status === 'waiting'
                  ? `参加中 ${rm.player_count} / 20人`
                  : `回答済み ${rm.answered_count} / ${rm.player_count}人`,
            }),
            rm.status === 'answering' && rm.round_deadline_at
              ? el('span', {
                  attrs: { id: 'icchi-timer-badge' },
                  className:
                    'rounded-lg bg-[#2E1318] border border-[#FB7185] px-2.5 py-1 text-xs font-black text-[#FECDD3]',
                  text: '⏱ 計測中',
                })
              : null,
          ],
        }),
        el('div', {
          className: 'flex items-center gap-2',
          children: [
            reactionBar.toggleBtnEl,
            el('span', {
              className: 'hidden sm:inline text-xs font-bold text-[#9BC6A5] truncate max-w-[180px]',
              text: rm.room_title,
            }),
            leaveBtn,
          ],
        }),
      ],
    });

    const body = el('main', {
      className: 'w-full max-w-5xl mx-auto p-3 sm:p-5 flex flex-col gap-4 pb-14',
    });

    // 1. 待機室フェーズ
    if (rm.status === 'waiting') {
      const canStart = detail.players.length >= 2;
      const startBtn = isHost
        ? el('button', {
            className: canStart
              ? 'arcade-play-btn max-w-sm mx-auto py-3 text-base'
              : 'w-full max-w-sm mx-auto rounded-xl bg-[#18291E] border border-[#2F523B] py-3 text-xs font-black text-[#7BA388] cursor-not-allowed',
            text: canStart
              ? `▶ このメンバー（${detail.players.length}人）でスタート！`
              : 'あと1人以上参加すると開始できます（2〜20人用）',
            attrs: { type: 'button' },
          })
        : el('p', {
            className: 'text-center text-sm font-black text-[#C7F99B]',
            text: 'ホストがゲームを開始するのを待っています...',
          });

      if (isHost && startBtn instanceof HTMLButtonElement) {
        if (!canStart || actionBusy) startBtn.disabled = true;
        startBtn.addEventListener('click', async () => {
          actionBusy = true;
          render();
          try {
            const started = await startIcchiRound(rm.id);
            applyRoomDetail(started);
          } catch {
            showToast('開始に失敗しました。2人以上揃っているか確認してください。', 'error');
          } finally {
            actionBusy = false;
            render();
          }
        });
      }

      const playersGrid = el('div', {
        className: 'grid grid-cols-2 sm:grid-cols-4 gap-2.5',
      });
      for (const p of detail.players) {
        const badge = renderUserTitleBadge(p.equipped_cosmetics, true);
        const isRoomHost = p.user_id === rm.host_user_id;
        playersGrid.appendChild(
          el('div', {
            className:
              'rounded-2xl bg-[#0D1E15] border border-[#356945] p-2.5 flex items-center gap-2 min-w-0',
            children: [
              renderUserAvatar(
                p.display_name,
                p.avatar_url,
                'w-8 h-8 text-xs',
                p.equipped_cosmetics,
              ),
              el('div', {
                className: 'min-w-0 flex flex-col',
                children: [
                  renderStyledDisplayName(
                    `${isRoomHost ? '👑 ' : ''}${p.display_name}`,
                    p.equipped_cosmetics,
                    'text-xs font-black text-white truncate',
                  ),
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
            'rounded-3xl bg-[#0A1811] border-2 border-[#3C7A4E] p-5 flex flex-col gap-4',
          children: [
            el('div', {
              className: 'text-center flex flex-col gap-1',
              children: [
                el('h2', {
                  className: 'text-lg sm:text-xl font-black text-[#E8FFAE]',
                  text: `🚪 ${rm.room_title}（${detail.players.length} / 20人）`,
                }),
                el('p', {
                  className: 'text-xs font-bold text-[#9BC6A5]',
                  text:
                    rm.selected_genres.length > 0
                      ? `選択ジャンル: ${rm.selected_genres.join('・')}`
                      : '出題ジャンル: 全8ジャンルおまかせ（264問）',
                }),
              ],
            }),
            playersGrid,
            startBtn,
          ],
        }),
      );
    }

    // 2. 回答入力フェーズ（テキスト ＆ 400x240手書き両対応）
    if (rm.status === 'answering') {
      body.appendChild(
        el('section', {
          className:
            'rounded-3xl bg-gradient-to-br from-[#123320] to-[#091910] border-2 border-[#F4C95D] p-4 sm:p-6 text-center shadow-xl flex flex-col gap-1.5',
          children: [
            el('span', {
              className:
                'self-center rounded-full bg-[#091A10] border border-[#85C850] px-3 py-0.5 text-xs font-black text-[#C7F99B]',
              text: `ジャンル：${rm.current_prompt_genre || 'おまかせ'}`,
            }),
            el('h2', {
              className: 'text-lg sm:text-2xl font-black text-[#FAFFE8] mt-1 leading-snug',
              text: `Q. ${rm.current_prompt_text}`,
            }),
          ],
        }),
      );

      // タブ切替（テキスト回答 / 手書き回答）
      const tabTextBtn = el('button', {
        className:
          answerTab === 'text'
            ? 'flex-1 rounded-xl bg-[#2E723C] border-2 border-[#85C850] py-2 text-xs sm:text-sm font-black text-white'
            : 'flex-1 rounded-xl bg-[#0B1710] border border-[#2C5238] py-2 text-xs sm:text-sm font-bold text-[#9BC6A5]',
        text: '⌨️ テキストで回答',
        attrs: { type: 'button' },
      });
      tabTextBtn.addEventListener('click', () => {
        answerTab = 'text';
        render();
      });

      const tabDrawBtn = el('button', {
        className:
          answerTab === 'draw'
            ? 'flex-1 rounded-xl bg-[#2E723C] border-2 border-[#85C850] py-2 text-xs sm:text-sm font-black text-white'
            : 'flex-1 rounded-xl bg-[#0B1710] border border-[#2C5238] py-2 text-xs sm:text-sm font-bold text-[#9BC6A5]',
        text: '🎨 手書きイラストで回答',
        attrs: { type: 'button' },
      });
      tabDrawBtn.addEventListener('click', () => {
        answerTab = 'draw';
        render();
      });

      const answerBox = el('section', {
        className:
          'rounded-3xl bg-[#0B1811] border-2 border-[#356945] p-4 sm:p-5 flex flex-col gap-3',
        children: [
          el('div', {
            className: 'flex gap-2',
            children: [tabTextBtn, tabDrawBtn],
          }),
        ],
      });

      if (localSubmittedThisRound) {
        answerBox.appendChild(
          el('div', {
            className:
              'rounded-xl bg-[#163822] border border-[#85C850] px-3 py-2 text-xs font-black text-[#C7F99B] text-center',
            text: '✓ あなたの回答は提出済みです！（全員が揃う前なら下から書き直して再提出もできます）',
          }),
        );
      }

      if (answerTab === 'text') {
        const input = el('input', {
          className:
            'w-full rounded-xl bg-[#06100B] border-2 border-[#3A704B] px-4 py-3 text-base font-black text-white focus:border-[#85C850] focus:outline-none',
          attrs: {
            type: 'text',
            maxlength: '80',
            placeholder: 'みんなと一致しそうな答えを入力！（最大40文字）',
            value: draftText,
          },
        });
        const counter = el('span', {
          className: 'text-xs font-bold text-[#8EC29B]',
          text: `${countChars(draftText)} / 40文字`,
        });
        input.addEventListener('input', () => {
          draftText = input.value;
          counter.textContent = `${countChars(draftText)} / 40文字`;
        });

        const submitTextBtn = el('button', {
          className: 'arcade-play-btn py-2.5 text-sm',
          text: localSubmittedThisRound ? '↻ 回答を上書き提出する' : '✓ このテキストで回答を提出！',
          attrs: { type: 'button' },
        });
        submitTextBtn.addEventListener('click', async () => {
          const trimmed = draftText.trim();
          const len = countChars(trimmed);
          if (len === 0 || len > 40 || actionBusy) {
            showToast('1〜40文字で入力してください。', 'error');
            return;
          }
          actionBusy = true;
          submitTextBtn.disabled = true;
          try {
            const updated = await submitIcchiTextAnswer(rm.id, trimmed);
            localSubmittedThisRound = true;
            applyRoomDetail(updated);
          } catch {
            showToast('回答の送信に失敗しました。', 'error');
          } finally {
            actionBusy = false;
          }
        });

        answerBox.appendChild(input);
        answerBox.appendChild(
          el('div', {
            className: 'flex items-center justify-between',
            children: [
              el('span', {
                className: 'text-[11px] text-[#8EC29B]',
                text: '※オープンするまで他の人には一切見えません',
              }),
              counter,
            ],
          }),
        );
        answerBox.appendChild(submitTextBtn);
      } else {
        // 400x240 ミニ手書きキャンバス
        const drawCanvas = el('canvas', {
          className:
            'w-full max-w-[400px] aspect-[5/3] mx-auto rounded-2xl bg-white border-2 border-[#85C850] touch-none cursor-crosshair shadow-inner',
          attrs: { width: String(DRAW_W), height: String(DRAW_H) },
        });
        const dctx = drawCanvas.getContext('2d')!;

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

        // 解放済みペン色ツールバー
        const unlockedPens = GAME_CONFIG.decorations.pen.filter(
          (p) => p.requiredLevel <= maxUnlockLevel,
        );
        const penBar = el('div', { className: 'flex flex-wrap gap-1.5 justify-center' });
        for (const p of unlockedPens) {
          const active = !isEraser && selectedPen.id === p.id;
          const b = el('button', {
            className: active
              ? 'rounded-full bg-[#1C472B] border-2 border-[#A3E635] px-2.5 py-1 text-[11px] font-black text-white flex items-center gap-1'
              : 'rounded-full bg-[#09140E] border border-[#2C5238] px-2.5 py-1 text-[11px] font-bold text-[#B5DEC0] flex items-center gap-1',
            attrs: { type: 'button' },
            children: [
              el('span', { className: 'w-3 h-3 rounded-full inline-block' }),
              el('span', { text: p.label }),
            ],
          });
          (b.firstChild as HTMLElement).style.background =
            p.isGradient && p.gradientStops
              ? `linear-gradient(135deg, ${p.gradientStops.join(', ')})`
              : p.color;
          b.addEventListener('click', () => {
            isEraser = false;
            selectedPen = p;
            render();
          });
          penBar.appendChild(b);
        }

        const utilBar = el('div', { className: 'flex flex-wrap gap-1.5 justify-center' });
        [
          { label: '細', w: 3.5 },
          { label: '中', w: 6.5 },
          { label: '太', w: 11 },
        ].forEach(({ label, w }) => {
          const wb = el('button', {
            className:
              !isEraser && brushWidth === w
                ? 'rounded-lg bg-[#2E723C] text-white px-2.5 py-1 text-xs font-black'
                : 'rounded-lg bg-[#0E2016] border border-[#2C5238] text-[#B5DEC0] px-2.5 py-1 text-xs font-bold',
            text: label,
            attrs: { type: 'button' },
          });
          wb.addEventListener('click', () => {
            isEraser = false;
            brushWidth = w;
            render();
          });
          utilBar.appendChild(wb);
        });

        const eraserBtn = el('button', {
          className: isEraser
            ? 'rounded-lg bg-[#2E723C] text-white px-2.5 py-1 text-xs font-black'
            : 'rounded-lg bg-[#0E2016] border border-[#2C5238] text-[#B5DEC0] px-2.5 py-1 text-xs font-bold',
          text: '消しゴム',
          attrs: { type: 'button' },
        });
        eraserBtn.addEventListener('click', () => {
          isEraser = !isEraser;
          render();
        });

        const undoBtn = el('button', {
          className: 'rounded-lg bg-[#162C1E] px-2.5 py-1 text-xs font-bold text-white',
          text: '1手戻す',
          attrs: { type: 'button' },
        });
        undoBtn.addEventListener('click', () => {
          drawStrokes.pop();
          redrawMini();
        });

        const clearBtn = el('button', {
          className: 'rounded-lg bg-[#2B1419] px-2.5 py-1 text-xs font-bold text-[#FECDD3]',
          text: '全消し',
          attrs: { type: 'button' },
        });
        clearBtn.addEventListener('click', () => {
          drawStrokes = [];
          redrawMini();
        });

        utilBar.append(eraserBtn, undoBtn, clearBtn);

        const submitDrawBtn = el('button', {
          className: 'arcade-play-btn py-2.5 text-sm',
          text: localSubmittedThisRound
            ? '↻ イラストを上書き提出する'
            : '🎨 この手書きイラストで回答を提出！',
          attrs: { type: 'button' },
        });
        submitDrawBtn.addEventListener('click', async () => {
          if (drawStrokes.length === 0 || actionBusy) {
            showToast('イラストを描いてから提出してください。', 'error');
            return;
          }
          actionBusy = true;
          submitDrawBtn.disabled = true;
          try {
            const compressed = await compressCanvasUnder80KB(drawCanvas);
            const updated = await submitIcchiDrawingAnswer(rm.id, compressed);
            localSubmittedThisRound = true;
            applyRoomDetail(updated);
          } catch {
            showToast('手書き回答のアップロードに失敗しました。', 'error');
          } finally {
            actionBusy = false;
          }
        });

        answerBox.append(drawCanvas, penBar, utilBar, submitDrawBtn);
      }

      body.appendChild(answerBox);

      // 参加者ステータス＆ホスト進行保護メニュー（強制オープン・放置除外）
      const statusChips = el('div', {
        className: 'grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2',
      });
      for (const p of detail.players) {
        const kickBtn =
          isHost && p.user_id !== myUserId
            ? el('button', {
                className:
                  'ml-auto text-[10px] font-bold text-[#FDA4AF] hover:underline shrink-0',
                text: '除外',
                attrs: { type: 'button', title: '離席中のプレイヤーを退室させます' },
              })
            : null;
        kickBtn?.addEventListener('click', async () => {
          const updated = await kickIcchiPlayer(rm.id, p.user_id).catch(() => null);
          if (updated) applyRoomDetail(updated);
        });

        statusChips.appendChild(
          el('div', {
            className: p.has_answered
              ? 'rounded-xl bg-[#133320] border border-[#4ADE80] px-2.5 py-1.5 flex items-center gap-1.5 min-w-0'
              : 'rounded-xl bg-[#0B1610] border border-[#24422F] px-2.5 py-1.5 flex items-center gap-1.5 min-w-0 opacity-80',
            children: [
              renderUserAvatar(
                p.display_name,
                p.avatar_url,
                'w-6 h-6 text-[10px]',
                p.equipped_cosmetics,
              ),
              el('span', {
                className: 'text-[11px] font-bold text-white truncate',
                text: `${p.has_answered ? '✓' : '…'} ${p.display_name}`,
              }),
              kickBtn,
            ],
          }),
        );
      }

      const hostForceRevealBtn = isHost
        ? el('button', {
            className: 'arcade-rank-btn sm:w-auto px-4',
            text: '⚡ 今の回答者だけで一斉オープンする（ホスト用）',
            attrs: { type: 'button' },
          })
        : null;
      hostForceRevealBtn?.addEventListener('click', async () => {
        const updated = await forceRevealIcchiRound(rm.id).catch(() => null);
        if (updated) applyRoomDetail(updated);
      });

      body.appendChild(
        el('section', {
          className: 'flex flex-col gap-2',
          children: [
            el('div', {
              className: 'flex items-center justify-between gap-2 flex-wrap',
              children: [
                el('span', {
                  className: 'text-xs font-black text-[#A5CEAF]',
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

    // 3. 一斉オープン＆一致判定フェーズ
    if (rm.status === 'revealing') {
      if (revealCountdownActive) {
        body.appendChild(
          el('div', {
            className:
              'my-12 rounded-3xl bg-[#0E2618] border-2 border-[#FACC15] p-10 text-center flex flex-col gap-2 shadow-2xl',
            children: [
              el('p', {
                className: 'text-sm font-black text-[#FACC15] tracking-widest',
                text: '全員の回答が出揃いました！',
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

        const cardsGrid = el('div', {
          className:
            detail.players.length > 8
              ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5'
              : 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3',
        });

        for (const p of detail.players) {
          const ans = ansByUser.get(p.user_id);
          const cardReward = getRewardById(p.equipped_cosmetics?.icchiCardFrameId);
          const titleBadge = renderUserTitleBadge(p.equipped_cosmetics, true);

          const cardEl = el('article', {
            className:
              'rounded-2xl overflow-hidden flex flex-col justify-between cursor-pointer transition hover:scale-[1.01]',
          });
          cardEl.style.backgroundColor = cardReward?.cardBg || '#0D1F15';
          cardEl.style.border = `2px solid ${cardReward?.cardBorder || '#4CA35B'}`;
          if (cardReward?.glow) cardEl.style.boxShadow = cardReward.glow;

          const cardHeader = el('div', {
            className: 'px-2.5 py-1.5 flex items-center justify-between gap-1.5',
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
                    'text-xs font-black text-white truncate',
                  ),
                ],
              }),
              p.vote
                ? el('span', {
                    className: 'text-xs font-black',
                    text: p.vote === 'ok' ? '⭕' : '❌',
                  })
                : titleBadge,
            ],
          });
          cardHeader.style.backgroundColor = cardReward?.headerBg || '#143322';

          let answerView: HTMLElement;
          if (!ans) {
            answerView = el('div', {
              className: 'p-5 text-center text-xs font-bold text-[#7A9C86]',
              text: '（未回答）',
            });
          } else if (ans.answer_type === 'draw' && ans.signed_drawing_url) {
            answerView = el('div', {
              className: 'p-2 bg-white flex items-center justify-center',
              children: [
                el('img', {
                  className: 'w-full aspect-[5/3] object-contain',
                  attrs: { src: ans.signed_drawing_url, alt: `${p.display_name}の手書き回答` },
                }),
              ],
            });
          } else {
            answerView = el('div', {
              className:
                'p-4 min-h-[84px] flex items-center justify-center text-center text-base sm:text-lg font-black text-[#FAFFE8] break-words',
              text: ans.answer_text,
            });
          }

          if (ans) {
            cardEl.addEventListener('click', () => openAnswerZoomModal(p, ans));
          }

          cardEl.append(cardHeader, answerView);
          cardsGrid.appendChild(cardEl);
        }

        // 投票＆ホスト確定パネル
        const okVotes = detail.players.filter((p) => p.vote === 'ok').length;
        const ngVotes = detail.players.filter((p) => p.vote === 'ng').length;

        const voteOkBtn = el('button', {
          className:
            'rounded-xl bg-[#163822] hover:bg-[#215433] border border-[#4ADE80] px-3 py-1.5 text-xs font-black text-[#DCFCE7]',
          text: `⭕ 一致に投票 (${okVotes})`,
          attrs: { type: 'button' },
        });
        voteOkBtn.addEventListener('click', async () => {
          const d = await castIcchiVote(rm.id, 'ok').catch(() => null);
          if (d) applyRoomDetail(d);
        });

        const voteNgBtn = el('button', {
          className:
            'rounded-xl bg-[#33131A] hover:bg-[#4D1D27] border border-[#FB7185] px-3 py-1.5 text-xs font-black text-[#FFE4E6]',
          text: `❌ 不一致に投票 (${ngVotes})`,
          attrs: { type: 'button' },
        });
        voteNgBtn.addEventListener('click', async () => {
          const d = await castIcchiVote(rm.id, 'ng').catch(() => null);
          if (d) applyRoomDetail(d);
        });

        const hostJudgeRow = isHost
          ? el('div', {
              className: 'grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-[#274D35]',
              children: [
                (() => {
                  const b = el('button', {
                    className: 'arcade-play-btn py-2.5 text-sm',
                    text: '⭕ 全員一致！（クリア +1）',
                    attrs: { type: 'button' },
                  });
                  b.addEventListener('click', async () => {
                    if (actionBusy) return;
                    actionBusy = true;
                    try {
                      const d = await judgeIcchiRound(rm.id, 'matched');
                      applyRoomDetail(d);
                    } finally {
                      actionBusy = false;
                    }
                  });
                  return b;
                })(),
                (() => {
                  const b = el('button', {
                    className:
                      'rounded-xl bg-[#3A141C] hover:bg-[#521C27] border border-[#FB7185] py-2.5 text-sm font-black text-white',
                    text: '❌ 不一致…（次のお題へ）',
                    attrs: { type: 'button' },
                  });
                  b.addEventListener('click', async () => {
                    if (actionBusy) return;
                    actionBusy = true;
                    try {
                      const d = await judgeIcchiRound(rm.id, 'unmatched');
                      applyRoomDetail(d);
                    } finally {
                      actionBusy = false;
                    }
                  });
                  return b;
                })(),
                (() => {
                  const b = el('button', {
                    className: 'arcade-rank-btn py-2.5 text-xs',
                    text:
                      rm.win_mode === 'endless' && rm.clear_count > 0
                        ? '🏁 ここで終了してXPを受け取る'
                        : '🔁 同じお題でもう1回挑戦！',
                    attrs: { type: 'button' },
                  });
                  b.addEventListener('click', async () => {
                    if (actionBusy) return;
                    actionBusy = true;
                    try {
                      const d =
                        rm.win_mode === 'endless' && rm.clear_count > 0
                          ? await finishIcchiGame(rm.id)
                          : await judgeIcchiRound(rm.id, 'retry_same');
                      applyRoomDetail(d);
                    } finally {
                      actionBusy = false;
                    }
                  });
                  return b;
                })(),
              ],
            })
          : el('p', {
              className: 'text-center text-xs font-bold text-[#A5CEAF] pt-1',
              text: 'リアクション投票を押しつつ、ホストの判定確定をお待ちください（カードをタップすると拡大できます）',
            });

        body.appendChild(
          el('section', {
            className:
              'rounded-2xl bg-[#0F291A] border border-[#F4C95D] px-4 py-3 flex items-center justify-between gap-2 flex-wrap',
            children: [
              el('p', {
                className: 'text-sm sm:text-base font-black text-[#FAFFE8]',
                text: `お題：${rm.current_prompt_text}`,
              }),
              rm.auto_matched
                ? el('span', {
                    className:
                      'rounded-full bg-[#FEF08A] text-[#422006] px-3 py-0.5 text-xs font-black',
                    text: '✨ 自動判定：テキスト全員一致！',
                  })
                : null,
            ],
          }),
        );

        body.appendChild(cardsGrid);

        body.appendChild(
          el('section', {
            className:
              'rounded-3xl bg-[#0B1A12] border-2 border-[#3C7A4E] p-4 flex flex-col gap-3',
            children: [
              el('div', {
                className: 'flex items-center justify-between gap-2 flex-wrap',
                children: [
                  el('span', {
                    className: 'text-xs font-black text-[#E8FFAE]',
                    text: '🗳️ みんなの一致リアクション投票',
                  }),
                  el('div', {
                    className: 'flex items-center gap-2',
                    children: [voteOkBtn, voteNgBtn],
                  }),
                ],
              }),
              hostJudgeRow,
            ],
          }),
        );
      }
    }

    // 4. 目標達成クリアリザルト画面
    if (rm.status === 'finished') {
      const meRow = detail.players.find((p) => p.user_id === myUserId);
      const gainedXp =
        detail.my_xp_result?.gained_xp ?? meRow?.reward_xp_granted ?? 0;

      const replayBtn = isHost
        ? el('button', {
            className: 'arcade-play-btn py-3 text-base',
            text: '↻ 同じメンバーでもう1ゲーム遊ぶ！',
            attrs: { type: 'button' },
          })
        : null;
      replayBtn?.addEventListener('click', async () => {
        const started = await startIcchiRound(rm.id).catch(() => null);
        if (started) applyRoomDetail(started);
      });

      const backToRoomsBtn = el('button', {
        className: 'arcade-rank-btn py-2.5',
        text: '🚪 部屋を抜けてルーム一覧へ戻る',
        attrs: { type: 'button' },
      });
      backToRoomsBtn.addEventListener('click', () => void handleExitCurrentRoom());

      body.appendChild(
        el('section', {
          className:
            'my-4 rounded-3xl bg-gradient-to-b from-[#163822] to-[#0A1811] border-2 border-[#FACC15] p-6 text-center flex flex-col gap-4 shadow-2xl max-w-xl mx-auto w-full',
          children: [
            el('span', {
              className:
                'self-center rounded-full bg-[#FEF08A] text-[#422006] px-3.5 py-0.5 text-xs font-black',
              text: '🎉 CONGRATULATIONS! クリア達成！',
            }),
            el('h2', {
              className: 'text-2xl sm:text-3xl font-black arcade-neon-sign',
              text: `全 ${rm.round_number} 問挑戦で ${rm.clear_count} 問一致クリア！`,
            }),
            el('p', {
              className: 'text-sm font-black text-[#C7F99B]',
              text:
                gainedXp > 0
                  ? `参加報酬として Arcade XP +${gainedXp}pt を獲得しました！`
                  : 'クリア達成！（本日の獲得XP上限到達済み、または付与済みです）',
            }),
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
