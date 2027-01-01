// src/features/live/LiveStudioView.ts
// 梨Live 配信画面（配信者コンソール）
// ・配信者本人のみ利用可能（バックエンド側でも本人以外を拒否するFail-Closed設計）
// ・メンバー別OBS読み取り専用トークン管理／スチームパンクオーバーレイURL生成＆ワンクリックコピー
// ・ゲーム画面比率（16:10 ⇔ 16:9）の遠隔切替、配信前テストコメント送信、配信維持／終了導線

import { ApiError } from '../../api/edgeApi';
import {
  endLiveStreamSession,
  issueMemberOverlayToken,
  revokeMemberOverlayToken,
  sendTestOverlayComment,
  setLiveGameAspect,
  updateLiveStreamerConfig,
  updateLiveStreamTitle,
  type LiveDashboardPayload,
  type LiveGameAspect,
  type LiveOverlayTokenStatus,
  type LiveStatusInfo,
  type LiveStreamerConfig,
  type LiveTestCommentPreset,
} from '../../api/liveApi';
import { clearChildren, el } from '../../utils/dom';
import { formatJstDateTime } from '../../utils/time';
import { showToast } from '../layout/ToastAndConfetti';

const LOCAL_TOKEN_STORAGE_PREFIX = 'nashi_live_member_obs_token_v1:';

interface CachedMemberToken {
  token: string;
  issuedAt: string;
}

function loadCachedMemberToken(userId: string, expectedIssuedAt: string | null): string | null {
  if (!expectedIssuedAt) return null;
  try {
    const raw = localStorage.getItem(`${LOCAL_TOKEN_STORAGE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedMemberToken>;
    if (
      typeof parsed.token === 'string' &&
      /^[0-9a-f]{64}$/i.test(parsed.token) &&
      parsed.issuedAt === expectedIssuedAt
    ) {
      return parsed.token;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveCachedMemberToken(userId: string, token: string, issuedAt: string): void {
  try {
    const payload: CachedMemberToken = { token, issuedAt };
    localStorage.setItem(`${LOCAL_TOKEN_STORAGE_PREFIX}${userId}`, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

function clearCachedMemberToken(userId: string): void {
  try {
    localStorage.removeItem(`${LOCAL_TOKEN_STORAGE_PREFIX}${userId}`);
  } catch {
    // ignore storage errors
  }
}

export function buildSteampunkOverlayUrl(token: string, config: LiveStreamerConfig): string {
  const url = new URL('./steampunk-pixel-automaton.html', window.location.href);
  url.hash = '';
  url.search = '';
  url.searchParams.set('obs', '1');
  url.searchParams.set('token', token);
  if (config.default_game_aspect === '16:9') {
    url.searchParams.set('game', '16x9');
  }
  if (config.hide_labels) {
    url.searchParams.set('labels', '0');
  }
  const obsws = config.obsws_url.trim();
  if (obsws) {
    url.searchParams.set('obsws', obsws);
    if (config.obsws_password) {
      url.searchParams.set('obspw', config.obsws_password);
    }
    if (config.obsws_mic_name.trim()) {
      url.searchParams.set('mic', config.obsws_mic_name.trim());
    }
  }
  return url.toString();
}

export interface LiveStudioViewParams {
  dashboard: LiveDashboardPayload;
  onStatusUpdated: (status: LiveStatusInfo) => void;
  onTokenStatusUpdated: (tokenStatus: LiveOverlayTokenStatus) => void;
  onConfigUpdated: (config: LiveStreamerConfig) => void;
  onSwitchToViewerKeepStream: () => void;
  onStreamEnded: (status: LiveStatusInfo) => void;
  onOpenChannelSettings?: () => void;
  onAuthError: (err: ApiError) => void;
}

export function createLiveStudioView(params: LiveStudioViewParams): {
  rootEl: HTMLElement;
  syncDashboard: (next: LiveDashboardPayload) => void;
} {
  let dashboard = params.dashboard;
  let configDraft: LiveStreamerConfig = {
    default_game_aspect: dashboard.my_streamer_config?.default_game_aspect ?? '16:10',
    obsws_url: dashboard.my_streamer_config?.obsws_url ?? '',
    obsws_password: dashboard.my_streamer_config?.obsws_password ?? '',
    obsws_mic_name: dashboard.my_streamer_config?.obsws_mic_name ?? '',
    hide_labels: Boolean(dashboard.my_streamer_config?.hide_labels),
  };
  let titleDraft = dashboard.status.stream_title || `${dashboard.me.display_name}さんの配信`;
  let cachedRawToken: string | null = loadCachedMemberToken(
    dashboard.me.user_id,
    dashboard.my_overlay_token_status?.issued_at ?? null,
  );
  let busyAspect = false;
  let busyTest: LiveTestCommentPreset | null = null;
  let busyToken = false;
  let busyConfig = false;
  let busyTitle = false;
  let busyEnd = false;
  let showObsPw = false;

  const rootEl = el('div', { className: 'flex flex-col gap-3.5' });

  const handleApiFailure = (err: unknown, fallbackMessage: string) => {
    if (err instanceof ApiError) {
      if (err.status === 401 || err.status === 403) {
        if (err.code === 'STREAM_OCCUPIED' || err.code === 'NOT_ACTIVE_STREAMER') {
          showToast('他のメンバーが配信中、または配信者権限が変更されたため視聴者画面へ戻ります。', 'error', 4000);
          params.onSwitchToViewerKeepStream();
          return;
        }
        if (err.code === 'STREAM_NOT_ACTIVE') {
          showToast('配信セッションが終了しています。再度配信を開始してください。', 'error');
          params.onSwitchToViewerKeepStream();
          return;
        }
        params.onAuthError(err);
        return;
      }
      if (err.code === 'OVERLAY_TOKEN_NOT_ACTIVE') {
        showToast('先に下の「専用OBS URLを発行する」からトークンを発行してください。', 'error');
        return;
      }
      if (err.code === 'INVALID_OBSWS_URL') {
        showToast('OBS WebSocket URL は ws:// または wss:// から始まる形式で入力してください。', 'error');
        return;
      }
    }
    showToast(fallbackMessage, 'error');
  };

  const render = () => {
    clearChildren(rootEl);

    const st = dashboard.status;
    const tokenStatus: LiveOverlayTokenStatus = dashboard.my_overlay_token_status ?? {
      is_active: false,
      issued_at: null,
    };
    const currentAspect: LiveGameAspect = st.game_aspect === '16:9' ? '16:9' : '16:10';
    const isDiscordDetected =
      st.active_channel_type === 'voice' || st.active_channel_type === 'stage';

    if (tokenStatus.is_active && !cachedRawToken) {
      cachedRawToken = loadCachedMemberToken(dashboard.me.user_id, tokenStatus.issued_at);
    } else if (!tokenStatus.is_active) {
      cachedRawToken = null;
    }

    // 1. 配信者コンソール ヘッダー＆視聴者画面切替・終了導線
    const keepViewerBtn = el('button', {
      className:
        'nashi-btn-transition min-h-[44px] rounded-2xl bg-white/15 hover:bg-white/25 border border-white/40 text-white px-3.5 py-2 text-xs font-black shrink-0',
      text: '👁️ 配信を維持したまま視聴者画面を見る',
      attrs: { type: 'button' },
    });
    keepViewerBtn.addEventListener('click', () => params.onSwitchToViewerKeepStream());

    const endStreamBtn = el('button', {
      className:
        'nashi-btn-transition min-h-[44px] rounded-2xl bg-red-600 hover:bg-red-500 border-2 border-red-200 text-white px-3.5 py-2 text-xs font-black shadow-sm disabled:opacity-50 shrink-0',
      text: busyEnd ? '終了中...' : '⏹ 配信を終了して視聴者画面へ戻る',
      attrs: { type: 'button' },
    });
    endStreamBtn.disabled = busyEnd;
    endStreamBtn.addEventListener('click', async () => {
      const confirmMsg = isDiscordDetected
        ? '梨Liveの配信セッションを終了して視聴者画面へ戻りますか？\n※ Discord側でGo Liveまたはステージ配信が続いている場合は、Discord側の配信も停止してください。'
        : '配信を終了して視聴者画面へ戻りますか？\n（他のメンバーが新しく配信を開始できるようになります）';
      if (!window.confirm(confirmMsg)) return;
      busyEnd = true;
      render();
      try {
        const res = await endLiveStreamSession();
        showToast('配信を終了し、視聴者画面へ戻りました。', 'info');
        params.onStreamEnded(res.status);
      } catch (err) {
        handleApiFailure(err, '配信の終了処理に失敗しました。');
      } finally {
        busyEnd = false;
        render();
      }
    });

    const titleInput = el('input', {
      className:
        'flex-1 min-w-[200px] min-h-[42px] rounded-xl border border-white/30 bg-white/95 px-3 py-1.5 text-xs font-bold text-beige-900 focus:border-nashi-300',
      attrs: {
        type: 'text',
        'aria-label': '配信タイトル',
        maxlength: '100',
        placeholder: '配信タイトルを入力...',
        value: titleDraft,
      },
    });
    titleInput.addEventListener('input', () => {
      titleDraft = titleInput.value;
    });

    const saveTitleBtn = el('button', {
      className:
        'nashi-btn-transition min-h-[42px] rounded-xl bg-beige-100 hover:bg-white text-nashi-800 px-3.5 py-1.5 text-xs font-black shadow-sm disabled:opacity-50 shrink-0',
      text: busyTitle ? '更新中...' : 'タイトル更新',
      attrs: { type: 'button' },
    });
    saveTitleBtn.disabled = busyTitle;
    saveTitleBtn.addEventListener('click', async () => {
      busyTitle = true;
      render();
      try {
        const res = await updateLiveStreamTitle(titleDraft.trim());
        dashboard.status = res.status;
        titleDraft = res.status.stream_title;
        params.onStatusUpdated(res.status);
        showToast('配信タイトルを更新しました。', 'success', 2000);
      } catch (err) {
        handleApiFailure(err, '配信タイトルの更新に失敗しました。');
      } finally {
        busyTitle = false;
        render();
      }
    });

    const modeBadgeText =
      st.active_channel_type === 'stage'
        ? '🎙️ Discord ステージ検知中'
        : st.active_channel_type === 'voice'
          ? '🔊 Discord Go Live 検知中'
          : '🎬 配信スタジオ枠（手動開始）';

    rootEl.appendChild(
      el('section', {
        className:
          'rounded-3xl bg-gradient-to-r from-nashi-800 via-nashi-700 to-[#235D34] text-white p-4 sm:p-5 shadow-sm flex flex-col gap-3',
        children: [
          el('div', {
            className: 'flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5',
            children: [
              el('div', {
                className: 'flex flex-col gap-1 min-w-0',
                children: [
                  el('div', {
                    className: 'flex items-center gap-2 flex-wrap',
                    children: [
                      el('span', {
                        className:
                          'inline-flex items-center gap-1.5 rounded-full bg-red-600 border-2 border-white px-3 py-0.5 text-xs font-black text-white shadow',
                        children: [
                          el('span', { className: 'w-2 h-2 rounded-full bg-white animate-ping' }),
                          el('span', { text: '配信者コンソール ON AIR' }),
                        ],
                      }),
                      el('span', {
                        className:
                          'rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-black text-[#E8F8DC]',
                        text: modeBadgeText,
                      }),
                      el('span', {
                        className: 'text-xs font-bold text-[#E8F8DC]',
                        text: `配信者: ${dashboard.me.display_name}（本人専用ロック中）`,
                      }),
                    ],
                  }),
                  el('p', {
                    className: 'text-[11px] sm:text-xs font-bold text-[#E8F8DC]/90',
                    text: '他のメンバーはこの配信枠の設定・比率・トークンを操作できません。OBSオーバーレイをリアルタイムに遠隔操作できます。',
                  }),
                ],
              }),
              el('div', {
                className: 'flex items-center gap-2 flex-wrap',
                children: [keepViewerBtn, endStreamBtn],
              }),
            ],
          }),
          el('div', {
            className: 'flex items-center gap-2 flex-wrap pt-1 border-t border-white/15',
            children: [
              el('span', {
                className: 'text-xs font-black text-[#E8F8DC] shrink-0',
                text: '配信タイトル:',
              }),
              titleInput,
              saveTitleBtn,
            ],
          }),
        ],
      }),
    );

    // 2. メイン2カラム：左＝リアルタイム遠隔操作（比率切替＋テスト送信）／右＝専用OBS URL＆オプション設定
    const makeAspectBtn = (aspect: LiveGameAspect, label: string, subLabel: string) => {
      const isActive = currentAspect === aspect;
      const btn = el('button', {
        className: isActive
          ? 'rounded-2xl border-2 border-nashi-700 bg-nashi-700 text-white px-4 py-3 text-left shadow-sm transition flex flex-col gap-0.5'
          : 'rounded-2xl border-2 border-beige-300 bg-white hover:border-nashi-500 text-beige-900 px-4 py-3 text-left transition flex flex-col gap-0.5',
        attrs: { type: 'button' },
        children: [
          el('div', {
            className: 'flex items-center justify-between gap-2',
            children: [
              el('span', { className: 'text-sm font-black', text: label }),
              el('span', {
                className: isActive
                  ? 'rounded-full bg-nashi-400 text-nashi-900 px-2 py-0.5 text-[10px] font-black'
                  : 'rounded-full bg-beige-200 text-beige-700 px-2 py-0.5 text-[10px] font-bold',
                text: isActive ? '現在適用中' : '切替',
              }),
            ],
          }),
          el('span', {
            className: isActive
              ? 'text-[11px] font-bold text-[#E8F8DC]'
              : 'text-[11px] font-bold text-beige-700',
            text: subLabel,
          }),
        ],
      });
      btn.disabled = busyAspect;
      btn.addEventListener('click', async () => {
        busyAspect = true;
        render();
        try {
          const res = await setLiveGameAspect(aspect);
          dashboard.status = res.status;
          params.onStatusUpdated(res.status);
          showToast(
            res.delivered
              ? `OBSオーバーレイのゲーム比率を ${aspect} へ切り替えました！`
              : `ゲーム比率を ${aspect} に設定しました（OBSトークン発行後に即時同期されます）。`,
            'success',
            2600,
          );
        } catch (err) {
          handleApiFailure(err, 'ゲーム比率の切替に失敗しました。');
        } finally {
          busyAspect = false;
          render();
        }
      });
      return btn;
    };

    const aspectCard = el('section', {
      className:
        'rounded-3xl bg-beige-50 border-2 border-beige-300 p-4 shadow-sm flex flex-col gap-3',
      children: [
        el('div', {
          children: [
            el('h3', {
              className: 'text-sm font-black text-beige-900',
              text: '⚙️ ゲーム画面比率 遠隔切替（トグルプレス連動）',
            }),
            el('p', {
              className: 'text-xs font-bold text-beige-700 mt-0.5',
              text: 'ボタンを押すと自分のOBSスチームパンクオーバーレイ上でトグルプレス挟み込みアニメーション付きで即時切り替わります。',
            }),
          ],
        }),
        el('div', {
          className: 'grid grid-cols-1 sm:grid-cols-2 gap-2.5',
          children: [
            makeAspectBtn('16:10', '16:10（標準開放）', '1440 × 900 px — トグル開放'),
            makeAspectBtn('16:9', '16:9（挟み込みロック）', '1440 × 810 px — 上下45pxクランプ'),
          ],
        }),
      ],
    });

    const makeTestBtn = (preset: LiveTestCommentPreset, label: string, toneClass: string) => {
      const btn = el('button', {
        className: `${toneClass} rounded-xl px-3 py-2 text-xs font-black shadow-sm disabled:opacity-45 transition`,
        text: busyTest === preset ? '送信中...' : label,
        attrs: { type: 'button' },
      });
      btn.disabled = busyTest !== null || !tokenStatus.is_active;
      btn.addEventListener('click', async () => {
        busyTest = preset;
        render();
        try {
          await sendTestOverlayComment(preset);
          showToast('テストコメントを自分のOBSオーバーレイへ送信しました！', 'success', 2200);
        } catch (err) {
          handleApiFailure(err, 'テストコメントの送信に失敗しました。');
        } finally {
          busyTest = null;
          render();
        }
      });
      return btn;
    };

    const testCard = el('section', {
      className:
        'rounded-3xl bg-beige-50 border-2 border-beige-300 p-4 shadow-sm flex flex-col gap-2.5',
      children: [
        el('div', {
          children: [
            el('h3', {
              className: 'text-sm font-black text-beige-900',
              text: '🧪 配信前テストコメント送信（OBS動作確認）',
            }),
            el('p', {
              className: 'text-xs font-bold text-beige-700 mt-0.5',
              text: '自分のOBSオーバーレイにのみテスト表示します。本番のコメント履歴・経験値・レベルには一切影響しません。',
            }),
          ],
        }),
        el('div', {
          className: 'grid grid-cols-2 gap-2',
          children: [
            makeTestBtn(
              'normal',
              '💬 通常テスト送信',
              'bg-white hover:bg-beige-150 border-2 border-beige-300 text-beige-900',
            ),
            makeTestBtn(
              'long',
              '📜 長文テスト（裁断確認）',
              'bg-white hover:bg-beige-150 border-2 border-beige-300 text-beige-900',
            ),
            makeTestBtn(
              'levelup',
              '🎉 レベルアップ通知テスト',
              'bg-amber-100 hover:bg-amber-200 border-2 border-amber-400 text-amber-950',
            ),
            makeTestBtn(
              'record',
              '🏆 新記録通知テスト',
              'bg-nashi-100 hover:bg-nashi-200 border-2 border-nashi-400 text-nashi-800',
            ),
          ],
        }),
        !tokenStatus.is_active
          ? el('p', {
              className: 'text-[11px] font-bold text-amber-900',
              text: '※ テスト送信を使うには右のパネルで「自分専用OBS URL」を発行してください。',
            })
          : null,
      ],
    });

    // 右カラム：自分専用 OBSスチームパンクオーバーレイ URL管理＆オプション設定
    const obsCard = el('section', {
      className:
        'rounded-3xl bg-beige-50 border-2 border-beige-300 p-4 shadow-sm flex flex-col gap-3',
    });

    obsCard.appendChild(
      el('div', {
        className: 'flex items-start justify-between gap-2 flex-wrap',
        children: [
          el('div', {
            children: [
              el('h3', {
                className: 'text-sm font-black text-beige-900',
                text: '🔑 自分専用 OBSスチームパンクオーバーレイ URL',
              }),
              el('p', {
                className: 'text-xs font-bold text-beige-700 mt-0.5',
                text: 'OBSの「ブラウザソース（1920×1200）」に貼るだけで、ログイン不要・読み取り専用トークンでコメントと比率切替がリアルタイム連動します。',
              }),
            ],
          }),
          el('span', {
            className: tokenStatus.is_active
              ? 'rounded-full bg-nashi-100 border border-nashi-400 px-2.5 py-0.5 text-[11px] font-black text-nashi-800 shrink-0'
              : 'rounded-full bg-beige-200 px-2.5 py-0.5 text-[11px] font-bold text-beige-700 shrink-0',
            text: tokenStatus.is_active ? '🟢 専用トークン有効' : '⚪ 未発行',
          }),
        ],
      }),
    );

    if (tokenStatus.issued_at) {
      obsCard.appendChild(
        el('p', {
          className: 'text-[11px] font-bold text-beige-700',
          text: `最終発行日時: ${formatJstDateTime(tokenStatus.issued_at)}（再発行すると古いURLは即座に無効化されます）`,
        }),
      );
    }

    // URLプレビュー＆コピー枠
    const currentUrl =
      tokenStatus.is_active && cachedRawToken
        ? buildSteampunkOverlayUrl(cachedRawToken, configDraft)
        : null;

    if (currentUrl) {
      const urlInput = el('input', {
        className:
          'flex-1 min-w-0 rounded-xl border-2 border-nashi-500 bg-white px-3 py-2 text-xs font-mono font-bold text-nashi-800',
        attrs: { type: 'text', readonly: 'true', value: currentUrl },
      });
      const copyBtn = el('button', {
        className:
          'rounded-xl bg-nashi-700 hover:bg-nashi-600 text-white px-4 py-2 text-xs font-black shadow-sm transition shrink-0',
        text: '📋 URLをコピー',
        attrs: { type: 'button' },
      });
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(currentUrl);
          showToast('自分専用のOBSスチームパンクオーバーレイURLをコピーしました！', 'success');
        } catch {
          urlInput.select();
          showToast('URLを選択しました。Ctrl+CでコピーしてOBSに貼り付けてください。', 'info');
        }
      });

      obsCard.appendChild(
        el('div', {
          className: 'rounded-2xl bg-nashi-50 border border-nashi-300 p-3 flex flex-col gap-1.5',
          children: [
            el('span', {
              className: 'text-[11px] font-black text-nashi-800',
              text: '⚠️ このURLには閲覧専用トークンが含まれます。配信画面やSNSに映らないようご注意ください。',
            }),
            el('div', {
              className: 'flex items-center gap-2',
              children: [urlInput, copyBtn],
            }),
          ],
        }),
      );
    } else if (tokenStatus.is_active) {
      obsCard.appendChild(
        el('div', {
          className: 'rounded-2xl bg-amber-50 border border-amber-300 p-3 text-xs font-bold text-amber-950',
          text: '別端末またはキャッシュ消去前に発行済みのトークンが有効です。セキュリティ上DBにはハッシュのみ保存しているため、この端末でURLをコピーする場合は下の「トークンを再発行する」を押してください。',
        }),
      );
    }

    const issueBtn = el('button', {
      className:
        'rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-500 text-white px-4 py-2 text-xs font-black shadow-sm hover:brightness-105 disabled:opacity-50 transition',
      text: busyToken
        ? '処理中...'
        : tokenStatus.is_active
          ? '🔄 トークンを再発行する（旧URL無効化）'
          : '🔑 自分専用 OBS URLを発行する',
      attrs: { type: 'button' },
    });
    issueBtn.disabled = busyToken;
    issueBtn.addEventListener('click', async () => {
      if (
        tokenStatus.is_active &&
        !window.confirm('トークンを再発行すると、これまでOBSに設定していた古いURLは無効になります。再発行しますか？')
      ) {
        return;
      }
      busyToken = true;
      render();
      try {
        const res = await issueMemberOverlayToken();
        cachedRawToken = res.token;
        saveCachedMemberToken(dashboard.me.user_id, res.token, res.issued_at);
        const nextTokStatus: LiveOverlayTokenStatus = {
          is_active: true,
          issued_at: res.issued_at,
        };
        dashboard.my_overlay_token_status = nextTokStatus;
        params.onTokenStatusUpdated(nextTokStatus);
        showToast('新しい自分専用OBSオーバーレイURLを発行しました！', 'success');
      } catch (err) {
        handleApiFailure(err, 'OBSトークンの発行に失敗しました。');
      } finally {
        busyToken = false;
        render();
      }
    });

    const revokeBtn = tokenStatus.is_active
      ? el('button', {
          className:
            'rounded-xl bg-red-100 hover:bg-red-200 border border-red-300 text-red-900 px-3.5 py-2 text-xs font-black disabled:opacity-50 transition',
          text: '🚫 トークン無効化',
          attrs: { type: 'button' },
        })
      : null;
    if (revokeBtn) {
      revokeBtn.disabled = busyToken;
      revokeBtn.addEventListener('click', async () => {
        if (!window.confirm('OBSオーバーレイ用トークンを無効化しますか？')) return;
        busyToken = true;
        render();
        try {
          await revokeMemberOverlayToken();
          cachedRawToken = null;
          clearCachedMemberToken(dashboard.me.user_id);
          const nextTokStatus: LiveOverlayTokenStatus = {
            is_active: false,
            issued_at: null,
          };
          dashboard.my_overlay_token_status = nextTokStatus;
          params.onTokenStatusUpdated(nextTokStatus);
          showToast('OBSトークンを無効化しました。', 'info');
        } catch (err) {
          handleApiFailure(err, 'OBSトークンの無効化に失敗しました。');
        } finally {
          busyToken = false;
          render();
        }
      });
    }

    obsCard.appendChild(
      el('div', {
        className: 'flex items-center gap-2 flex-wrap',
        children: [issueBtn, revokeBtn],
      }),
    );

    // URLオプション設定フォーム（配信者ごとにDB保存）
    const defaultAspectSel = el('select', {
      className:
        'w-full rounded-xl border-2 border-beige-300 bg-white px-2.5 py-1.5 text-xs font-bold text-beige-900',
      children: [
        el('option', { text: '16:10（標準 1440×900）', attrs: { value: '16:10' } }),
        el('option', { text: '16:9（挟み込み 1440×810 / &game=16x9）', attrs: { value: '16:9' } }),
      ],
    });
    defaultAspectSel.value = configDraft.default_game_aspect;
    defaultAspectSel.addEventListener('change', () => {
      configDraft.default_game_aspect = defaultAspectSel.value === '16:9' ? '16:9' : '16:10';
      render();
    });

    const obswsUrlInput = el('input', {
      className:
        'w-full rounded-xl border-2 border-beige-300 bg-white px-2.5 py-1.5 text-xs font-bold text-beige-900',
      attrs: {
        type: 'text',
        placeholder: '任意: ws://localhost:4455',
        value: configDraft.obsws_url,
      },
    });
    obswsUrlInput.addEventListener('input', () => {
      configDraft.obsws_url = obswsUrlInput.value;
      updateLiveUrlPreviewOnly();
    });

    const obswsPwInput = el('input', {
      className:
        'flex-1 min-w-0 rounded-xl border-2 border-beige-300 bg-white px-2.5 py-1.5 text-xs font-bold text-beige-900',
      attrs: {
        type: showObsPw ? 'text' : 'password',
        placeholder: '任意: OBS WSパスワード',
        value: configDraft.obsws_password,
      },
    });
    obswsPwInput.addEventListener('input', () => {
      configDraft.obsws_password = obswsPwInput.value;
      updateLiveUrlPreviewOnly();
    });

    const togglePwBtn = el('button', {
      className:
        'rounded-xl bg-beige-200 hover:bg-beige-300 px-2.5 py-1.5 text-[11px] font-bold text-beige-900 shrink-0',
      text: showObsPw ? '隠す' : '表示',
      attrs: { type: 'button' },
    });
    togglePwBtn.addEventListener('click', () => {
      showObsPw = !showObsPw;
      render();
    });

    const micInput = el('input', {
      className:
        'w-full rounded-xl border-2 border-beige-300 bg-white px-2.5 py-1.5 text-xs font-bold text-beige-900',
      attrs: {
        type: 'text',
        placeholder: '任意: マイク / Aux（空欄なら自動検出）',
        value: configDraft.obsws_mic_name,
      },
    });
    micInput.addEventListener('input', () => {
      configDraft.obsws_mic_name = micInput.value;
      updateLiveUrlPreviewOnly();
    });

    const hideLabelsCheckbox = el('input', {
      className: 'w-4 h-4 accent-nashi-700',
      attrs: { type: 'checkbox' },
    });
    hideLabelsCheckbox.checked = configDraft.hide_labels;
    hideLabelsCheckbox.addEventListener('change', () => {
      configDraft.hide_labels = hideLabelsCheckbox.checked;
      render();
    });

    const updateLiveUrlPreviewOnly = () => {
      if (!tokenStatus.is_active || !cachedRawToken) return;
      const readonlyInput = obsCard.querySelector<HTMLInputElement>('input[readonly]');
      if (readonlyInput) {
        readonlyInput.value = buildSteampunkOverlayUrl(cachedRawToken, configDraft);
      }
    };

    const saveConfigBtn = el('button', {
      className:
        'self-end rounded-xl bg-nashi-700 hover:bg-nashi-600 text-white px-4 py-2 text-xs font-black shadow-sm disabled:opacity-50 transition',
      text: busyConfig ? '保存中...' : 'URLオプション設定を保存する',
      attrs: { type: 'button' },
    });
    saveConfigBtn.disabled = busyConfig;
    saveConfigBtn.addEventListener('click', async () => {
      busyConfig = true;
      render();
      try {
        const res = await updateLiveStreamerConfig({
          default_game_aspect: configDraft.default_game_aspect,
          obsws_url: configDraft.obsws_url.trim(),
          obsws_password: configDraft.obsws_password,
          obsws_mic_name: configDraft.obsws_mic_name.trim(),
          hide_labels: configDraft.hide_labels,
        });
        configDraft = { ...res.config };
        dashboard.my_streamer_config = { ...res.config };
        params.onConfigUpdated(res.config);
        showToast('自分のOBS URLオプション設定を保存しました！', 'success');
      } catch (err) {
        handleApiFailure(err, 'OBS URLオプション設定の保存に失敗しました。');
      } finally {
        busyConfig = false;
        render();
      }
    });

    obsCard.appendChild(
      el('div', {
        className: 'rounded-2xl bg-white border border-beige-300 p-3.5 flex flex-col gap-2.5',
        children: [
          el('h4', {
            className: 'text-xs font-black text-beige-900',
            text: '🎛️ URLオプション設定（配信者ごとに保存）',
          }),
          el('label', {
            className: 'flex flex-col gap-1 text-xs font-bold text-beige-800',
            children: [el('span', { text: '初期ゲーム比率' }), defaultAspectSel],
          }),
          el('div', {
            className: 'grid grid-cols-1 sm:grid-cols-2 gap-2',
            children: [
              el('label', {
                className: 'flex flex-col gap-1 text-xs font-bold text-beige-800',
                children: [el('span', { text: 'OBS WebSocket 接続先（任意）' }), obswsUrlInput],
              }),
              el('label', {
                className: 'flex flex-col gap-1 text-xs font-bold text-beige-800',
                children: [
                  el('span', { text: 'OBS WebSocket パスワード（任意）' }),
                  el('div', { className: 'flex items-center gap-1.5', children: [obswsPwInput, togglePwBtn] }),
                ],
              }),
            ],
          }),
          el('label', {
            className: 'flex flex-col gap-1 text-xs font-bold text-beige-800',
            children: [el('span', { text: 'マイクソース名（任意・アバターVUメーター連動用）' }), micInput],
          }),
          el('label', {
            className: 'inline-flex items-center gap-2 text-xs font-bold text-beige-800 cursor-pointer',
            children: [
              hideLabelsCheckbox,
              el('span', { text: 'コメント見出しバーを非表示にする（&labels=0）' }),
            ],
          }),
          saveConfigBtn,
        ],
      }),
    );

    // 管理権限ユーザー向け：既存のDiscord監視チャンネル設定サブ導線（既存機能維持）
    const channelSettingsRow =
      dashboard.me.can_manage_live !== false && params.onOpenChannelSettings
        ? el('div', {
            className:
              'rounded-2xl bg-beige-150/80 border border-beige-300 px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap',
            children: [
              el('span', {
                className: 'text-xs font-bold text-beige-800',
                text: 'Discord サーバー全体の監視VC / ステージ / コメント連携テキストCH設定',
              }),
              (() => {
                const btn = el('button', {
                  className:
                    'rounded-xl bg-white hover:bg-beige-100 border border-beige-300 px-3 py-1.5 text-xs font-black text-beige-900 transition',
                  text: '⚙️ チャンネル設定を開く',
                  attrs: { type: 'button' },
                });
                btn.addEventListener('click', () => params.onOpenChannelSettings?.());
                return btn;
              })(),
            ],
          })
        : null;

    rootEl.appendChild(
      el('div', {
        className: 'grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start',
        children: [
          el('div', {
            className: 'lg:col-span-5 flex flex-col gap-3.5',
            children: [aspectCard, testCard, channelSettingsRow],
          }),
          el('div', {
            className: 'lg:col-span-7 flex flex-col gap-3.5',
            children: [obsCard],
          }),
        ],
      }),
    );
  };

  render();

  return {
    rootEl,
    syncDashboard: (next) => {
      dashboard = next;
      if (!busyTitle && next.status.stream_title) {
        titleDraft = next.status.stream_title;
      }
      render();
    },
  };
}
