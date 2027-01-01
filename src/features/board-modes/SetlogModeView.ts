// src/features/board-modes/SetlogModeView.ts
// セットログモード画面（朝4:00リセット・24時間×メンバー並列タイムテーブル・zzz一言メモ・スライドショー・スタンプ＆一言コメント）

import { ApiError } from '../../api/edgeApi';
import {
  computeSetlogLogicalContext,
  fetchSetlogTimetable,
  formatSetlogSlotLabel,
  saveSetlogMemo,
  sendSetlogStamp,
  shiftDateJst,
} from '../../api/setlogApi';
import { GAME_CONFIG, type SizeTier } from '../../config/gameConfig';
import type {
  BoardPost,
  DraftPost,
  SetlogInteractionItem,
  SetlogMemberSummary,
  SetlogSlotMemo,
  SetlogStampId,
  UserProfile,
} from '../../types/models';
import { renderStyledDisplayName, renderUserAvatar } from '../../utils/avatar';
import { clearChildren, el } from '../../utils/dom';
import { countChars } from '../../utils/emoji';
import { createNativeDialog, nextUiId } from '../../utils/modernUi';
import { formatRelativeTime } from '../../utils/time';
import { showToast } from '../layout/ToastAndConfetti';
import { openSetlogCameraModal } from './SetlogCameraModal';
import { openSetlogSlideshowModal } from './SetlogSlideshowModal';

const STAMP_DEFS: ReadonlyArray<{ id: SetlogStampId; symbol: string; label: string }> = [
  { id: 'clap', symbol: '👏', label: 'パチパチ' },
  { id: 'pear', symbol: '🍐', label: 'ナイス梨' },
  { id: 'sparkle', symbol: '✨', label: 'いい感じ' },
  { id: 'coffee', symbol: '☕', label: 'おつかれ' },
  { id: 'zzz_moon', symbol: '🌙', label: 'おやすみ' },
  { id: 'fire', symbol: '🔥', label: 'えらい！' },
];

export interface SetlogModeController {
  rootEl: HTMLElement;
  syncFromBoardPosts: (boardPosts: BoardPost[], me: UserProfile, cooldownRemaining: number) => void;
  reload: () => void;
  destroy: () => void;
}

export function createSetlogModeView(callbacks: {
  me: UserProfile;
  initialBoardPosts: BoardPost[];
  cooldownRemaining: number;
  onStartBoardPlacement: (draft: DraftPost) => void;
  onLocateOnBoard: (postId: string) => void;
  onAuthError: (err: ApiError) => void;
}): SetlogModeController {
  let destroyed = false;
  let currentMe = callbacks.me;
  let cooldownSec = callbacks.cooldownRemaining;
  let localBoardPosts = callbacks.initialBoardPosts;

  const initCtx = computeSetlogLogicalContext();
  let selectedDayJst = initCtx.dayJst;
  let todayDayJst = initCtx.dayJst;
  let currentSlotHour = initCtx.slotHour;

  let loading = false;
  let remoteMembers: SetlogMemberSummary[] = [];
  let remotePosts: BoardPost[] = [];
  let remoteReplies: BoardPost[] = [];
  let memos: SetlogSlotMemo[] = [];
  let interactions: SetlogInteractionItem[] = [];
  let didAutoScrollToday = false;

  const rootEl = el('div', {
    className: 'flex-1 min-h-0 w-full flex flex-col gap-2 px-1 sm:px-3 py-1 overflow-hidden',
  });

  const toolbarSlot = el('div', { className: 'shrink-0' });
  const tableWrap = el('div', {
    className:
      'flex-1 min-h-0 overflow-auto rounded-2xl bg-beige-50 border-2 border-beige-300 shadow-sm',
  });

  rootEl.appendChild(toolbarSlot);
  rootEl.appendChild(tableWrap);

  const getMergedSetlogPostsForDay = (): BoardPost[] => {
    // セットログ専用投稿のみ抽出（通常投稿やTwitter投稿は一切混在させない）
    const byId = new Map<string, BoardPost>();
    for (const p of remotePosts) {
      if (p.meta?.board_mode === 'setlog' && p.meta?.setlog_day_jst === selectedDayJst) {
        byId.set(p.id, p);
      }
    }
    for (const p of localBoardPosts) {
      if (p.meta?.board_mode === 'setlog' && p.meta?.setlog_day_jst === selectedDayJst) {
        byId.set(p.id, p);
      }
    }
    return Array.from(byId.values());
  };

  const getMergedSetlogRepliesForDay = (): BoardPost[] => {
    const byId = new Map<string, BoardPost>();
    for (const p of remoteReplies) {
      if (p.meta?.board_mode === 'setlog_reply' && p.meta?.setlog_day_jst === selectedDayJst) {
        byId.set(p.id, p);
      }
    }
    for (const p of localBoardPosts) {
      if (p.meta?.board_mode === 'setlog_reply' && p.meta?.setlog_day_jst === selectedDayJst) {
        byId.set(p.id, p);
      }
    }
    return Array.from(byId.values()).sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    );
  };

  const getOrderedMembers = (dayPosts: BoardPost[]): SetlogMemberSummary[] => {
    const map = new Map<string, SetlogMemberSummary>();
    map.set(currentMe.user_id, {
      user_id: currentMe.user_id,
      display_name: currentMe.display_name,
      avatar_url: currentMe.avatar_url,
      level: currentMe.level,
      equipped_cosmetics: currentMe.equipped_cosmetics,
    });

    for (const m of remoteMembers) {
      if (!map.has(m.user_id)) {
        map.set(m.user_id, m);
      }
    }
    for (const p of dayPosts) {
      if (!map.has(p.user_id)) {
        map.set(p.user_id, {
          user_id: p.user_id,
          display_name: p.author_name,
          avatar_url: p.author_avatar_url ?? null,
          level: 1,
          equipped_cosmetics: p.author_cosmetics,
        });
      }
    }

    const activeUserIds = new Set<string>();
    for (const p of dayPosts) activeUserIds.add(p.user_id);
    for (const memo of memos) activeUserIds.add(memo.user_id);

    const others = Array.from(map.values())
      .filter((m) => m.user_id !== currentMe.user_id)
      .sort((a, b) => {
        const aAct = activeUserIds.has(a.user_id) ? 1 : 0;
        const bAct = activeUserIds.has(b.user_id) ? 1 : 0;
        if (aAct !== bAct) return bAct - aAct;
        return b.level - a.level;
      });

    return [map.get(currentMe.user_id)!, ...others];
  };

  const loadDayData = async (day: string) => {
    loading = true;
    render();
    try {
      const res = await fetchSetlogTimetable(day);
      if (destroyed) return;
      selectedDayJst = res.day_jst;
      todayDayJst = res.today_day_jst;
      currentSlotHour = res.current_slot_hour;
      remoteMembers = res.members;
      remotePosts = res.posts;
      remoteReplies = res.replies ?? [];
      memos = res.memos;
      interactions = res.interactions;
    } catch (err) {
      if (destroyed) return;
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        callbacks.onAuthError(err);
        return;
      }
      // Edge Function 未デプロイ環境でも posts 内のセットログデータから安全に表示継続
      const fallbackCtx = computeSetlogLogicalContext();
      todayDayJst = fallbackCtx.dayJst;
      currentSlotHour = fallbackCtx.slotHour;
      remotePosts = [];
      remoteReplies = [];
      memos = [];
      interactions = [];
    } finally {
      loading = false;
      if (!destroyed) render();
    }
  };

  const openCameraForCurrentSlot = () => {
    if (cooldownSec > 0) {
      showToast(`クールタイム中です。あと ${cooldownSec} 秒お待ちください。`, 'error');
      return;
    }
    const liveCtx = computeSetlogLogicalContext();
    todayDayJst = liveCtx.dayJst;
    currentSlotHour = liveCtx.slotHour;

    const alreadyPosted = getMergedSetlogPostsForDay().some(
      (p) =>
        p.user_id === currentMe.user_id &&
        p.meta?.setlog_day_jst === todayDayJst &&
        Number(p.meta?.setlog_slot_hour) === currentSlotHour,
    );
    if (alreadyPosted) {
      showToast('この時間帯枠はすでに撮影・投稿済みです（1時間枠につき1回まで）。', 'info');
      return;
    }

    openSetlogCameraModal({
      userLevel: currentMe.level,
      onStartBoardPlacement: (draft) => callbacks.onStartBoardPlacement(draft),
    });
  };

  const openSlotDetailModal = (params: {
    member: SetlogMemberSummary;
    slotHour: number;
    post: BoardPost | null;
    memo: SetlogSlotMemo | null;
    isFutureSlot: boolean;
  }) => {
    const titleId = nextUiId('setlog-detail-title');
    const dlg = createNativeDialog({
      className: 'max-w-md',
      closedby: 'any',
      labelledBy: titleId,
    });
    const close = () => dlg.close('dismiss');

    const isMine = params.member.user_id === currentMe.user_id;
    const slotLabel = formatSetlogSlotLabel(params.slotHour);
    const bodyHost = el('div', { className: 'flex flex-col gap-3' });

    const renderDetailContent = () => {
      clearChildren(bodyHost);

      const latestMemo =
        memos.find(
          (m) => m.user_id === params.member.user_id && Number(m.slot_hour) === params.slotHour,
        ) ?? params.memo;

      const slotInteractions = interactions.filter(
        (it) =>
          it.target_user_id === params.member.user_id && Number(it.slot_hour) === params.slotHour,
      );

      if (params.post) {
        const timeTag =
          typeof params.post.meta?.captured_time_label === 'string'
            ? params.post.meta.captured_time_label
            : slotLabel;

        const locateBtn = el('button', {
          className:
            'rounded-xl bg-nashi-100 hover:bg-nashi-200 border border-nashi-300 px-3 py-1.5 text-xs font-black text-nashi-800 transition self-start',
          text: '📌 通常ボード上の貼り付け位置を見る',
          attrs: { type: 'button' },
        });
        locateBtn.addEventListener('click', () => {
          close();
          callbacks.onLocateOnBoard(params.post!.id);
        });

        bodyHost.appendChild(
          el('div', {
            className: 'flex flex-col gap-2',
            children: [
              params.post.signed_image_url
                ? el('div', {
                    className:
                      'relative rounded-2xl overflow-hidden bg-[#181512] border border-beige-300 max-h-[46dvh] flex items-center justify-center',
                    children: [
                      el('img', {
                        className: 'max-w-full max-h-[46dvh] object-contain',
                        attrs: {
                          src: params.post.signed_image_url,
                          alt: `${params.member.display_name}のセットログ写真`,
                        },
                      }),
                      el('span', {
                        className:
                          'absolute top-2.5 left-2.5 rounded-full bg-[#123820]/90 border border-[#85C850] text-[#FBF7EE] px-2.5 py-0.5 text-xs font-black',
                        text: `📷 ${timeTag}`,
                      }),
                    ],
                  })
                : null,
              params.post.body_text.trim()
                ? el('p', {
                    className:
                      'rounded-xl bg-white border border-beige-300 px-3 py-2 text-sm font-bold text-beige-900',
                    text: params.post.body_text.trim(),
                  })
                : null,
              locateBtn,
            ],
          }),
        );
      } else {
        // 未投稿枠（zzz）表示＋自分自身の過去・現在枠なら一言メモ編集UI
        const zzzCard = el('div', {
          className:
            'rounded-2xl bg-[#211D19] border border-[#3E372F] p-4 text-[#D8CEBE] flex flex-col gap-2',
          children: [
            el('div', {
              className: 'flex items-center justify-between',
              children: [
                el('span', {
                  className: 'text-base font-black tracking-widest text-[#9C9080]',
                  text: '🌙 zzz',
                }),
                el('span', {
                  className: 'text-[11px] font-bold text-[#9C9080]',
                  text: params.isFutureSlot ? 'これからの時間帯枠' : '写真未投稿の時間帯枠',
                }),
              ],
            }),
            latestMemo
              ? el('p', {
                  className:
                    'rounded-xl bg-[#2D2722] border border-[#4A4138] px-3 py-2 text-xs font-bold text-[#F5EFE4]',
                  text: `📝 ${latestMemo.memo_text}`,
                })
              : el('p', {
                  className: 'text-xs text-[#9C9080]',
                  text: 'まだ一言メモはありません。',
                }),
          ],
        });
        bodyHost.appendChild(zzzCard);

        if (isMine && !params.isFutureSlot) {
          const memoInput = el('input', {
            className:
              'flex-1 rounded-xl border-2 border-beige-300 bg-white px-3 py-1.5 text-xs font-bold text-beige-900',
            attrs: {
              type: 'text',
              maxlength: '180',
              placeholder: '未投稿枠に短い一言メモを残す（最大60文字）',
              value: latestMemo?.memo_text ?? '',
            },
          });
          const saveMemoBtn = el('button', {
            className:
              'rounded-xl bg-nashi-700 hover:bg-nashi-600 text-white px-3.5 py-1.5 text-xs font-black shrink-0 disabled:opacity-45',
            text: 'メモ保存',
            attrs: { type: 'button' },
          });
          saveMemoBtn.addEventListener('click', async () => {
            const text = memoInput.value.trim();
            if (!text || countChars(text) > 60) {
              showToast('一言メモは1〜60文字で入力してください。', 'error');
              return;
            }
            saveMemoBtn.disabled = true;
            try {
              const res = await saveSetlogMemo({
                setlogDayJst: selectedDayJst,
                slotHour: params.slotHour,
                memoText: text,
              });
              memos = [
                ...memos.filter(
                  (m) => !(m.user_id === currentMe.user_id && Number(m.slot_hour) === params.slotHour),
                ),
                res.memo,
              ];
              showToast('zzz枠の一言メモを保存しました。', 'success');
              renderDetailContent();
              render();
            } catch (err) {
              if (err instanceof ApiError && err.code === 'RATE_LIMITED') {
                showToast('少し時間をおいてから保存してください。', 'error');
              } else {
                showToast('一言メモの保存に失敗しました。', 'error');
              }
            } finally {
              saveMemoBtn.disabled = false;
            }
          });

          bodyHost.appendChild(
            el('div', {
              className: 'flex items-center gap-2',
              children: [memoInput, saveMemoBtn],
            }),
          );
        }
      }

      // スタンプ送信バー（過去・現在枠で利用可）
      if (!params.isFutureSlot) {
        const stampsGrid = el('div', { className: 'grid grid-cols-3 sm:grid-cols-6 gap-1.5' });
        for (const stDef of STAMP_DEFS) {
          const matching = slotInteractions.filter(
            (it) => it.kind === 'stamp' && it.stamp_id === stDef.id,
          );
          const mineStamped = matching.some((it) => it.actor_user_id === currentMe.user_id);
          const btn = el('button', {
            className: mineStamped
              ? 'rounded-xl bg-nashi-100 border-2 border-nashi-600 px-2 py-1.5 text-xs font-black text-nashi-800 flex flex-col items-center gap-0.5 transition'
              : 'rounded-xl bg-white hover:bg-beige-150 border border-beige-300 px-2 py-1.5 text-xs font-bold text-beige-900 flex flex-col items-center gap-0.5 transition',
            attrs: { type: 'button', title: stDef.label },
            children: [
              el('span', { className: 'text-base leading-none', text: stDef.symbol }),
              el('span', {
                className: 'text-[10px] tabular-nums',
                text: matching.length > 0 ? `${stDef.label} ${matching.length}` : stDef.label,
              }),
            ],
          });
          btn.addEventListener('click', async () => {
            btn.disabled = true;
            try {
              const res = await sendSetlogStamp({
                targetUserId: params.member.user_id,
                setlogDayJst: selectedDayJst,
                slotHour: params.slotHour,
                stampId: stDef.id,
              });
              if (res.action === 'removed' && res.id) {
                interactions = interactions.filter((it) => it.id !== res.id);
              } else if (res.action === 'added' && res.item) {
                interactions = [...interactions, res.item];
              }
              renderDetailContent();
              render();
            } catch {
              showToast('スタンプの送信に失敗しました。', 'error');
            } finally {
              btn.disabled = false;
            }
          });
          stampsGrid.appendChild(btn);
        }
        bodyHost.appendChild(
          el('div', {
            className: 'flex flex-col gap-1',
            children: [
              el('span', { className: 'text-[11px] font-black text-beige-700', text: 'スタンプでリアクション' }),
              stampsGrid,
            ],
          }),
        );

        // リプライ一覧（ボード貼り付けリプライ ＋ 過去の一言コメントを時系列統合表示）
        const legacyComments = slotInteractions
          .filter((it) => it.kind === 'comment')
          .map((c) => ({
            id: c.id,
            authorName: c.actor_name,
            authorAvatarUrl: c.actor_avatar_url,
            text: c.comment_text,
            createdAt: c.created_at,
            boardPostId: null as string | null,
          }));
        const boardReplyItems = getMergedSetlogRepliesForDay()
          .filter(
            (rp) =>
              String(rp.meta?.setlog_target_user_id ?? '') === params.member.user_id &&
              Number(rp.meta?.setlog_slot_hour ?? -1) === params.slotHour,
          )
          .map((rp) => ({
            id: rp.id,
            authorName: rp.author_name,
            authorAvatarUrl: rp.author_avatar_url ?? null,
            text: rp.body_text,
            createdAt: rp.created_at,
            boardPostId: rp.id as string | null,
          }));

        const mergedReplies = [...legacyComments, ...boardReplyItems].sort(
          (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
        );

        const commentsList = el('div', {
          className:
            'max-h-36 overflow-y-auto rounded-xl bg-beige-100 border border-beige-300 p-2 flex flex-col gap-1.5',
        });
        if (mergedReplies.length === 0) {
          commentsList.appendChild(
            el('p', {
              className: 'text-[11px] text-beige-700 text-center py-2',
              text: 'まだリプライはありません（送信すると通常ボードへ手動配置して貼れます）。',
            }),
          );
        } else {
          for (const c of mergedReplies) {
            const locateReplyBtn = c.boardPostId
              ? el('button', {
                  className:
                    'shrink-0 whitespace-nowrap rounded-lg bg-nashi-50 hover:bg-nashi-100 border border-nashi-300 px-1.5 py-0.5 text-[10px] font-black text-nashi-800 transition',
                  text: '📌 位置',
                  attrs: { type: 'button', title: '通常ボード上の貼り付け位置を見る' },
                })
              : null;
            if (locateReplyBtn && c.boardPostId) {
              const targetBoardId = c.boardPostId;
              locateReplyBtn.addEventListener('click', () => {
                close();
                callbacks.onLocateOnBoard(targetBoardId);
              });
            }

            commentsList.appendChild(
              el('div', {
                className:
                  'rounded-lg bg-white border border-beige-200 px-2.5 py-1.5 flex items-center justify-between gap-2',
                children: [
                  el('div', {
                    className: 'flex items-center gap-1.5 min-w-0',
                    children: [
                      renderUserAvatar(c.authorName, c.authorAvatarUrl, 'w-5 h-5 text-[10px]'),
                      el('span', {
                        className: 'text-xs font-black text-beige-900 shrink-0',
                        text: c.authorName,
                      }),
                      el('span', {
                        className: 'text-xs text-beige-800 break-words min-w-0',
                        text: c.text,
                      }),
                    ],
                  }),
                  el('div', {
                    className: 'flex items-center gap-1.5 shrink-0',
                    children: [
                      locateReplyBtn,
                      el('span', {
                        className: 'text-[10px] font-bold text-beige-700 shrink-0',
                        text: formatRelativeTime(c.createdAt),
                      }),
                    ],
                  }),
                ],
              }),
            );
          }
        }

        const cInput = el('input', {
          className:
            'w-full min-w-0 min-h-[42px] rounded-xl border-2 border-beige-300 bg-white px-3 py-1.5 text-xs font-bold text-beige-900',
          attrs: {
            type: 'text',
            'aria-label': 'セットログへのリプライ本文',
            maxlength: String(GAME_CONFIG.limits.textMaxChars * 4),
            placeholder: `リプライを書く（最大${GAME_CONFIG.limits.textMaxChars}文字・通常ボードへ貼ります）`,
          },
        });

        let selectedReplySize: SizeTier = 'sm';
        let selectedStickyId = GAME_CONFIG.decorations.sticky[0].id;

        const sizeSel = el('select', {
          className:
            'min-h-[38px] rounded-xl border border-beige-300 bg-white px-2 py-1 text-xs font-bold text-beige-900',
          attrs: { 'aria-label': 'リプライ付箋のサイズ' },
          children: [
            el('option', { text: 'サイズ: 小', attrs: { value: 'sm' } }),
            el('option', { text: 'サイズ: 中', attrs: { value: 'md' } }),
            el('option', { text: 'サイズ: 大', attrs: { value: 'lg' } }),
          ],
        });
        sizeSel.value = selectedReplySize;
        sizeSel.addEventListener('change', () => {
          selectedReplySize = sizeSel.value as SizeTier;
        });

        const stickySel = el('select', {
          className:
            'min-w-0 flex-1 min-h-[38px] rounded-xl border border-beige-300 bg-white px-2 py-1 text-xs font-bold text-beige-900',
          attrs: { 'aria-label': 'リプライ付箋の色' },
        });
        for (const s of GAME_CONFIG.decorations.sticky) {
          if (currentMe.level < s.requiredLevel) continue;
          stickySel.appendChild(el('option', { text: `付箋: ${s.label}`, attrs: { value: s.id } }));
        }
        stickySel.addEventListener('change', () => {
          selectedStickyId = stickySel.value;
        });

        const cSendBtn = el('button', {
          className:
            'nashi-btn-transition min-h-[42px] shrink-0 whitespace-nowrap rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-600 hover:from-nashi-800 hover:to-nashi-700 text-white px-3.5 py-1.5 text-xs font-black disabled:opacity-45',
          text: cooldownSec > 0 ? `待機 ${cooldownSec}秒` : 'ボードへ配置して返信 →',
          attrs: { type: 'button' },
        });
        cSendBtn.disabled = cooldownSec > 0;
        cSendBtn.addEventListener('click', () => {
          if (cooldownSec > 0) {
            showToast(`クールタイム中です。あと ${cooldownSec} 秒お待ちください。`, 'error');
            return;
          }
          const text = cInput.value.trim();
          const len = countChars(text);
          if (len === 0 || len > GAME_CONFIG.limits.textMaxChars) {
            showToast(`リプライは1〜${GAME_CONFIG.limits.textMaxChars}文字で入力してください。`, 'error');
            return;
          }

          // 写真投稿済み枠なら返信元写真カードのすぐ近くを初期座標にセット（配置画面でオレンジハイライト表示）
          const margin = 56;
          const maxC = GAME_CONFIG.limits.canvasSize - margin;
          const initX = params.post
            ? Math.min(maxC, Math.max(margin, Math.round(params.post.pos_x + (params.post.pos_x > 960 ? -74 : 74))))
            : 600;
          const initY = params.post
            ? Math.min(maxC, Math.max(margin, Math.round(params.post.pos_y + (params.post.pos_y > 960 ? -68 : 68))))
            : 600;

          close();
          callbacks.onStartBoardPlacement({
            post_type: 'text',
            body_text: text,
            size_tier: selectedReplySize,
            pos_x: initX,
            pos_y: initY,
            rotation: 0,
            deco_id: selectedStickyId,
            boardMode: 'setlog_reply',
            replyToPostId: params.post?.id,
            replyToAuthor: params.member.display_name,
            setlogTargetUserId: params.member.user_id,
            setlogDayJst: selectedDayJst,
            setlogSlotHour: params.slotHour,
            returnToMode: 'setlog',
          });
        });

        bodyHost.appendChild(
          el('div', {
            className: 'flex flex-col gap-1.5',
            children: [
              el('span', {
                className: 'text-[11px] font-black text-beige-700',
                text: 'リプライ（通常ボードへ手動配置して貼ります）',
              }),
              commentsList,
              cInput,
              el('div', {
                className: 'flex items-center gap-1.5 flex-wrap',
                children: [sizeSel, stickySel, cSendBtn],
              }),
            ],
          }),
        );
      }
    };

    const closeBtn = el('button', {
      className:
        'nashi-btn-transition nashi-touch-target inline-flex items-center justify-center rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 text-beige-900 px-3 text-xs font-black shrink-0',
      text: '✕ 閉じる',
      attrs: { type: 'button', 'aria-label': '枠詳細を閉じる' },
    });
    closeBtn.addEventListener('click', close);

    const panel = el('div', {
      className: 'nashi-modal-panel',
      children: [
        el('div', {
          className: 'nashi-modal-header',
          children: [
            el('div', {
              className: 'flex items-center gap-2 min-w-0',
              children: [
                renderUserAvatar(
                  params.member.display_name,
                  params.member.avatar_url,
                  'w-7 h-7 text-xs',
                  params.member.equipped_cosmetics,
                ),
                el('div', {
                  className: 'min-w-0',
                  children: [
                    el('h2', {
                      className: 'text-sm font-black text-beige-900 truncate',
                      attrs: { id: titleId },
                      children: [
                        renderStyledDisplayName(
                          params.member.display_name,
                          params.member.equipped_cosmetics,
                          'text-sm font-black text-beige-900 truncate block',
                        ),
                      ],
                    }),
                    el('p', {
                      className: 'text-[11px] font-bold text-beige-700 tabular-nums',
                      text: `${selectedDayJst} ／ ${slotLabel}台枠`,
                    }),
                  ],
                }),
              ],
            }),
            closeBtn,
          ],
        }),
        el('div', {
          className: 'nashi-modal-body',
          children: [bodyHost],
        }),
      ],
    });

    dlg.dialog.appendChild(panel);
    dlg.show();
    renderDetailContent();
  };

  const render = () => {
    if (destroyed) return;
    const liveCtx = computeSetlogLogicalContext();
    todayDayJst = liveCtx.dayJst;
    currentSlotHour = liveCtx.slotHour;

    const isToday = selectedDayJst === todayDayJst;
    const dayPosts = getMergedSetlogPostsForDay();
    const dayReplies = getMergedSetlogRepliesForDay();
    const members = getOrderedMembers(dayPosts);

    const myCurrentSlotPosted =
      isToday &&
      dayPosts.some(
        (p) =>
          p.user_id === currentMe.user_id && Number(p.meta?.setlog_slot_hour) === currentSlotHour,
      );

    // 1. 上部ツールバー
    clearChildren(toolbarSlot);

    const prevDayBtn = el('button', {
      className:
        'shrink-0 whitespace-nowrap rounded-xl bg-beige-200 hover:bg-beige-300 text-beige-900 px-2.5 py-1.5 text-[11px] sm:text-xs font-black transition',
      text: '◀ 前日',
      attrs: { type: 'button' },
    });
    prevDayBtn.addEventListener('click', () => {
      selectedDayJst = shiftDateJst(selectedDayJst, -1);
      void loadDayData(selectedDayJst);
    });

    const nextDayBtn = el('button', {
      className:
        'shrink-0 whitespace-nowrap rounded-xl bg-beige-200 hover:bg-beige-300 text-beige-900 px-2.5 py-1.5 text-[11px] sm:text-xs font-black transition disabled:opacity-40',
      text: '翌日 ▶',
      attrs: { type: 'button' },
    });
    nextDayBtn.disabled = selectedDayJst >= todayDayJst;
    nextDayBtn.addEventListener('click', () => {
      if (selectedDayJst >= todayDayJst) return;
      selectedDayJst = shiftDateJst(selectedDayJst, 1);
      void loadDayData(selectedDayJst);
    });

    const todayBtn = !isToday
      ? el('button', {
          className:
            'shrink-0 whitespace-nowrap rounded-xl bg-nashi-100 border border-nashi-300 text-nashi-800 px-2 py-1.5 text-[11px] sm:text-xs font-black',
          text: '今日',
          attrs: { type: 'button' },
        })
      : null;
    todayBtn?.addEventListener('click', () => {
      selectedDayJst = todayDayJst;
      didAutoScrollToday = false;
      void loadDayData(selectedDayJst);
    });

    const slideshowBtn = el('button', {
      className:
        'nashi-btn-transition min-h-[42px] flex-1 sm:flex-none whitespace-nowrap rounded-xl bg-beige-50 hover:bg-beige-200 border border-beige-300 px-3 py-1.5 text-xs font-black text-beige-900 disabled:opacity-40',
      text: `🎞️ スライドショー (${dayPosts.length})`,
      attrs: { type: 'button' },
    });
    slideshowBtn.disabled = dayPosts.length === 0;
    slideshowBtn.addEventListener('click', () => {
      openSetlogSlideshowModal({
        dayJst: selectedDayJst,
        posts: dayPosts,
        interactions,
      });
    });

    const shootNowBtn = el('button', {
      className:
        'nashi-btn-transition min-h-[42px] flex-1 sm:flex-none whitespace-nowrap rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-600 hover:from-nashi-800 hover:to-nashi-700 text-white px-3.5 py-1.5 text-xs font-black shadow-soft disabled:opacity-45',
      text: myCurrentSlotPosted
        ? `✅ ${formatSetlogSlotLabel(currentSlotHour)} 撮影済`
        : cooldownSec > 0
          ? `⏳ 待機 ${cooldownSec}秒`
          : `📷 ${formatSetlogSlotLabel(currentSlotHour)}を撮影`,
      attrs: { type: 'button' },
    });
    shootNowBtn.disabled = myCurrentSlotPosted || cooldownSec > 0;
    shootNowBtn.addEventListener('click', () => {
      if (!isToday) {
        selectedDayJst = todayDayJst;
        void loadDayData(todayDayJst);
      }
      openCameraForCurrentSlot();
    });

    toolbarSlot.appendChild(
      el('div', {
        className:
          'rounded-2xl bg-beige-50 border border-beige-300 px-2.5 sm:px-3 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2',
        children: [
          el('div', {
            className: 'flex items-center justify-between sm:justify-start gap-1.5 min-w-0',
            children: [
              prevDayBtn,
              el('div', {
                className: 'flex flex-col sm:flex-row sm:items-center sm:gap-1.5 text-center min-w-0 px-1',
                children: [
                  el('span', {
                    className: 'text-xs sm:text-sm font-black text-beige-900 tabular-nums whitespace-nowrap',
                    text: selectedDayJst,
                  }),
                  el('span', {
                    className: 'text-[10px] font-bold text-beige-700 whitespace-nowrap',
                    text: '4:00〜翌3:59',
                  }),
                ],
              }),
              el('div', {
                className: 'flex items-center gap-1 shrink-0',
                children: [nextDayBtn, todayBtn],
              }),
              loading
                ? el('span', { className: 'hidden sm:inline text-[11px] font-bold text-beige-700 shrink-0', text: '同期中...' })
                : null,
            ],
          }),
          el('div', {
            className: 'flex items-center gap-1.5 sm:gap-2 w-full sm:w-auto',
            children: [slideshowBtn, shootNowBtn],
          }),
        ],
      }),
    );

    // 2. 24時間 × メンバー並列タイムテーブル描画
    clearChildren(tableWrap);

    const postMap = new Map<string, BoardPost>();
    for (const p of dayPosts) {
      const sh = Number(p.meta?.setlog_slot_hour ?? -1);
      if (sh >= 4 && sh <= 27) {
        postMap.set(`${p.user_id}:${sh}`, p);
      }
    }

    const memoMap = new Map<string, SetlogSlotMemo>();
    for (const m of memos) {
      memoMap.set(`${m.user_id}:${Number(m.slot_hour)}`, m);
    }

    const table = el('table', {
      className: 'w-full border-collapse text-left select-none',
    });

    // ヘッダー行（左端固定の時刻列 ＋ 各メンバー列）
    const headRow = el('tr');
    headRow.appendChild(
      el('th', {
        className:
          'sticky top-0 left-0 z-20 bg-beige-150 border-b-2 border-r border-beige-300 px-2.5 py-2 text-[11px] font-black text-beige-800 w-20 min-w-[76px]',
        text: '時間帯',
      }),
    );

    for (const member of members) {
      const isMeCol = member.user_id === currentMe.user_id;
      headRow.appendChild(
        el('th', {
          className: `sticky top-0 z-10 border-b-2 border-r border-beige-300 px-3 py-2 min-w-[152px] ${
            isMeCol ? 'bg-nashi-50' : 'bg-beige-100'
          }`,
          children: [
            el('div', {
              className: 'flex items-center gap-2',
              children: [
                renderUserAvatar(
                  member.display_name,
                  member.avatar_url,
                  'w-6 h-6 text-[10px]',
                  member.equipped_cosmetics,
                ),
                renderStyledDisplayName(
                  isMeCol ? `${member.display_name} (自分)` : member.display_name,
                  member.equipped_cosmetics,
                  'text-xs font-black text-beige-900 truncate max-w-[108px]',
                ),
              ],
            }),
          ],
        }),
      );
    }
    table.appendChild(el('thead', { children: [headRow] }));

    const tbody = el('tbody');
    let currentSlotRowEl: HTMLTableRowElement | null = null;

    for (let slotHour = 4; slotHour <= 27; slotHour++) {
      const isCurrentRow = isToday && slotHour === currentSlotHour;
      const isFutureSlot = isToday && slotHour > currentSlotHour;

      const tr = el('tr', {
        className: isCurrentRow ? 'bg-nashi-50/70' : '',
      });
      if (isCurrentRow) {
        currentSlotRowEl = tr;
      }

      tr.appendChild(
        el('td', {
          className: `sticky left-0 z-10 border-b border-r border-beige-300 px-2 py-2 align-top ${
            isCurrentRow ? 'bg-nashi-100' : 'bg-beige-100'
          }`,
          children: [
            el('div', {
              className: 'flex flex-col gap-0.5',
              children: [
                el('span', {
                  className: 'text-xs font-black text-beige-900 tabular-nums',
                  text: formatSetlogSlotLabel(slotHour),
                }),
                isCurrentRow
                  ? el('span', {
                      className:
                        'self-start rounded-full bg-nashi-700 text-white px-1.5 py-0.2 text-[9px] font-black',
                      text: 'NOW',
                    })
                  : null,
              ],
            }),
          ],
        }),
      );

      for (const member of members) {
        const key = `${member.user_id}:${slotHour}`;
        const post = postMap.get(key) ?? null;
        const memo = memoMap.get(key) ?? null;
        const isMine = member.user_id === currentMe.user_id;

        const cellInteractions = interactions.filter(
          (it) => it.target_user_id === member.user_id && Number(it.slot_hour) === slotHour,
        );
        const stampCount = cellInteractions.filter((it) => it.kind === 'stamp').length;
        const boardReplyCount = dayReplies.filter(
          (rp) =>
            String(rp.meta?.setlog_target_user_id ?? '') === member.user_id &&
            Number(rp.meta?.setlog_slot_hour ?? -1) === slotHour,
        ).length;
        const commentCount =
          cellInteractions.filter((it) => it.kind === 'comment').length + boardReplyCount;

        const td = el('td', {
          className: 'border-b border-r border-beige-200 p-1.5 align-top min-w-[152px]',
        });

        if (post) {
          const timeBadgeText =
            typeof post.meta?.captured_time_label === 'string'
              ? post.meta.captured_time_label
              : formatSetlogSlotLabel(slotHour);

          const photoCard = el('button', {
            className:
              'w-full rounded-xl bg-white hover:brightness-95 border-2 border-nashi-400 p-1.5 text-left shadow-sm flex flex-col gap-1 transition',
            attrs: { type: 'button' },
            children: [
              el('div', {
                className: 'relative w-full h-24 rounded-lg overflow-hidden bg-beige-200',
                children: [
                  post.signed_image_url
                    ? el('img', {
                        className: 'w-full h-full object-cover',
                        attrs: {
                          src: post.signed_image_url,
                          alt: `${member.display_name}のセットログ`,
                          loading: 'lazy',
                        },
                      })
                    : el('div', {
                        className:
                          'w-full h-full flex items-center justify-center text-[10px] font-bold text-beige-700',
                        text: '画像読込中',
                      }),
                  el('span', {
                    className:
                      'absolute top-1 left-1 rounded-full bg-[#123820]/90 border border-[#85C850] text-[#FBF7EE] px-2 py-0.2 text-[10px] font-black tabular-nums',
                    text: timeBadgeText,
                  }),
                ],
              }),
              post.body_text.trim()
                ? el('p', {
                    className: 'text-[11px] font-bold text-beige-900 truncate',
                    text: post.body_text.trim(),
                  })
                : null,
              stampCount + commentCount > 0
                ? el('div', {
                    className: 'flex items-center gap-1.5 text-[10px] font-black text-nashi-700',
                    children: [
                      stampCount > 0 ? el('span', { text: `👏 ${stampCount}` }) : null,
                      commentCount > 0 ? el('span', { text: `💬 ${commentCount}` }) : null,
                    ],
                  })
                : null,
            ],
          });
          photoCard.addEventListener('click', () =>
            openSlotDetailModal({ member, slotHour, post, memo, isFutureSlot }),
          );
          td.appendChild(photoCard);
        } else if (isMine && isCurrentRow) {
          // 自分の現在枠（未投稿）：その場でのカメラ撮影ボタン ＋ zzz一言メモ導線
          const wrap = el('div', { className: 'flex flex-col gap-1' });
          const camBtn = el('button', {
            className:
              'w-full rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-500 text-white py-2.5 px-2 text-xs font-black shadow-sm hover:brightness-105 disabled:opacity-45 transition',
            text: cooldownSec > 0 ? `⏳ あと${cooldownSec}秒` : '📷 いま撮影する',
            attrs: { type: 'button' },
          });
          camBtn.disabled = cooldownSec > 0;
          camBtn.addEventListener('click', openCameraForCurrentSlot);
          wrap.appendChild(camBtn);

          const memoBtn = el('button', {
            className:
              'w-full rounded-lg bg-[#231F1B] hover:bg-[#2E2923] border border-[#3E372F] px-2 py-1 text-[10px] font-bold text-[#D6CCBC] truncate text-left',
            text: memo ? `📝 ${memo.memo_text}` : 'zzz 一言メモを残す',
            attrs: { type: 'button' },
          });
          memoBtn.addEventListener('click', () =>
            openSlotDetailModal({ member, slotHour, post: null, memo, isFutureSlot: false }),
          );
          wrap.appendChild(memoBtn);
          td.appendChild(wrap);
        } else if (isFutureSlot) {
          td.appendChild(
            el('div', {
              className:
                'w-full h-14 rounded-xl bg-beige-100/70 border border-dashed border-beige-300 flex items-center justify-center text-[11px] font-bold text-beige-700',
              text: '—',
            }),
          );
        } else {
          // 未投稿枠の暗いトーン「zzz」表示（一言メモ・リアクション対応）
          const zzzBtn = el('button', {
            className:
              'w-full min-h-[58px] rounded-xl bg-[#221E1A] hover:bg-[#2C2721] border border-[#3B342C] px-2.5 py-2 text-left flex flex-col justify-between gap-1 transition',
            attrs: {
              type: 'button',
              title: isMine ? 'タップして一言メモやリアクションを開く' : 'タップしてリアクションを送る',
            },
            children: [
              el('div', {
                className: 'flex items-center justify-between gap-1',
                children: [
                  el('span', {
                    className: 'text-xs font-black tracking-widest text-[#8E8272]',
                    text: 'zzz',
                  }),
                  stampCount + commentCount > 0
                    ? el('span', {
                        className: 'text-[10px] font-black text-[#A7D97E]',
                        text: `${stampCount > 0 ? `👏${stampCount} ` : ''}${commentCount > 0 ? `💬${commentCount}` : ''}`.trim(),
                      })
                    : isMine && !memo
                      ? el('span', {
                          className: 'text-[10px] font-bold text-[#7A6F61]',
                          text: '+メモ',
                        })
                      : null,
                ],
              }),
              memo
                ? el('p', {
                    className: 'text-[11px] font-bold text-[#EDE4D5] line-clamp-2 break-words',
                    text: memo.memo_text,
                  })
                : null,
            ],
          });
          zzzBtn.addEventListener('click', () =>
            openSlotDetailModal({ member, slotHour, post: null, memo, isFutureSlot: false }),
          );
          td.appendChild(zzzBtn);
        }

        tr.appendChild(td);
      }

      tbody.appendChild(tr);
    }

    table.appendChild(tbody);
    tableWrap.appendChild(table);

    if (isToday && !didAutoScrollToday && currentSlotRowEl) {
      didAutoScrollToday = true;
      requestAnimationFrame(() => {
        currentSlotRowEl?.scrollIntoView({ block: 'center' });
      });
    }
  };

  void loadDayData(selectedDayJst);

  return {
    rootEl,
    syncFromBoardPosts: (boardPosts, me, nextCooldown) => {
      localBoardPosts = boardPosts;
      currentMe = me;
      cooldownSec = nextCooldown;
      render();
    },
    reload: () => {
      void loadDayData(selectedDayJst);
    },
    destroy: () => {
      destroyed = true;
    },
  };
}
