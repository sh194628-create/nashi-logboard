// src/features/live/LiveSettingsModal.ts
// 梨Live 設定モーダル（監視ボイス/ステージチャンネル・コメント連携テキストチャンネル指定・OBS透過オーバーレイ用トークン発行/再発行/無効化）

import {
  fetchLiveDashboard,
  issueLiveOverlayToken,
  revokeLiveOverlayToken,
  setManualLiveStatus,
  updateLiveChannelSettings,
  type DiscordChannelsCatalog,
  type LiveChannelSettings,
  type LiveStatusInfo,
} from '../../api/liveApi';
import { clearChildren, el } from '../../utils/dom';
import { createNativeDialog, nextUiId } from '../../utils/modernUi';
import { formatJstDateTime } from '../../utils/time';
import { showToast } from '../layout/ToastAndConfetti';

function buildObsOverlayUrl(token: string): string {
  const url = new URL(window.location.href);
  url.hash = '';
  url.search = '';
  url.searchParams.set('overlay', 'live');
  url.searchParams.set('token', token);
  return url.toString();
}

export function openLiveSettingsModal(params: {
  initialSettings: LiveChannelSettings;
  initialStatus: LiveStatusInfo;
  initialTokenStatus: { is_active: boolean; issued_at: string | null };
  initialCatalog: DiscordChannelsCatalog | null;
  onUpdated: (patch: {
    settings?: LiveChannelSettings;
    status?: LiveStatusInfo;
    tokenStatus?: { is_active: boolean; issued_at: string | null };
  }) => void;
}): void {
  const titleId = nextUiId('live-settings-title');
  const dlg = createNativeDialog({
    className: 'max-w-2xl',
    closedby: 'any',
    labelledBy: titleId,
  });
  const close = () => dlg.close('dismiss');

  let catalog = params.initialCatalog;
  let catalogLoading = !catalog;
  let selectedVoiceIds = new Set<string>(params.initialSettings.watched_voice_channel_ids);
  let selectedStageIds = new Set<string>(params.initialSettings.watched_stage_channel_ids);
  let commentChannelId = params.initialSettings.comment_channel_id;
  let liveStatus = params.initialStatus;
  let tokenStatus = params.initialTokenStatus;
  let newlyIssuedUrl: string | null = null;

  const bodyHost = el('div', { className: 'flex flex-col gap-4' });

  const loadCatalogIfNeeded = async () => {
    if (catalog) return;
    catalogLoading = true;
    renderBody();
    try {
      const dash = await fetchLiveDashboard(true);
      catalog = dash.discord_channels;
    } catch {
      catalog = {
        bot_configured: false,
        voice_channels: [],
        stage_channels: [],
        text_channels: [],
      };
    } finally {
      catalogLoading = false;
      renderBody();
    }
  };

  const renderBody = () => {
    clearChildren(bodyHost);

    // 1. Discord 配信監視＆コメント連携チャンネル指定セクション
    const channelSection = el('section', {
      className: 'rounded-2xl bg-white border border-beige-300 p-4 flex flex-col gap-3',
    });
    channelSection.appendChild(
      el('div', {
        children: [
          el('h3', {
            className: 'text-sm font-black text-beige-900',
            text: '1. Discord 配信監視 ＆ コメント連携チャンネル設定',
          }),
          el('p', {
            className: 'text-xs font-bold text-beige-700 mt-0.5',
            text: 'Go Live（ボイスチャンネル）およびステージチャンネルの両方の配信開始・終了を検知し、指定テキストチャンネルと双方向でコメントを同期します。',
          }),
        ],
      }),
    );

    if (catalogLoading) {
      channelSection.appendChild(
        el('p', {
          className: 'text-xs font-bold text-beige-700 py-3',
          text: 'Discordサーバーのチャンネル一覧を取得しています...',
        }),
      );
    } else if (catalog?.bot_configured) {
      // ボイスチャンネル複数選択
      const vcList = el('div', { className: 'grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-32 overflow-y-auto' });
      for (const vc of catalog.voice_channels) {
        const checked = selectedVoiceIds.has(vc.id);
        const btn = el('button', {
          className: checked
            ? 'rounded-xl bg-nashi-100 border-2 border-nashi-600 px-2.5 py-1.5 text-left text-xs font-black text-nashi-800 truncate'
            : 'rounded-xl bg-beige-50 border border-beige-300 px-2.5 py-1.5 text-left text-xs font-bold text-beige-900 truncate',
          text: `${checked ? '☑' : '☐'} 🔊 ${vc.name}`,
          attrs: { type: 'button' },
        });
        btn.addEventListener('click', () => {
          if (selectedVoiceIds.has(vc.id)) selectedVoiceIds.delete(vc.id);
          else selectedVoiceIds.add(vc.id);
          renderBody();
        });
        vcList.appendChild(btn);
      }
      channelSection.appendChild(
        el('div', {
          className: 'flex flex-col gap-1',
          children: [
            el('span', {
              className: 'text-xs font-black text-beige-800',
              text: '🔊 配信監視ボイスチャンネル（Go Live 検知・複数選択可）',
            }),
            catalog.voice_channels.length > 0
              ? vcList
              : el('p', { className: 'text-xs text-beige-700', text: 'ボイスチャンネルが見つかりません。' }),
          ],
        }),
      );

      // ステージチャンネル複数選択
      const stList = el('div', { className: 'grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-28 overflow-y-auto' });
      for (const sc of catalog.stage_channels) {
        const checked = selectedStageIds.has(sc.id);
        const btn = el('button', {
          className: checked
            ? 'rounded-xl bg-nashi-100 border-2 border-nashi-600 px-2.5 py-1.5 text-left text-xs font-black text-nashi-800 truncate'
            : 'rounded-xl bg-beige-50 border border-beige-300 px-2.5 py-1.5 text-left text-xs font-bold text-beige-900 truncate',
          text: `${checked ? '☑' : '☐'} 🎙️ ${sc.name}`,
          attrs: { type: 'button' },
        });
        btn.addEventListener('click', () => {
          if (selectedStageIds.has(sc.id)) selectedStageIds.delete(sc.id);
          else selectedStageIds.add(sc.id);
          renderBody();
        });
        stList.appendChild(btn);
      }
      channelSection.appendChild(
        el('div', {
          className: 'flex flex-col gap-1',
          children: [
            el('span', {
              className: 'text-xs font-black text-beige-800',
              text: '🎙️ 配信監視ステージチャンネル（ステージイベント検知・複数選択可）',
            }),
            catalog.stage_channels.length > 0
              ? stList
              : el('p', { className: 'text-xs text-beige-700', text: 'ステージチャンネルは作成されていません。' }),
          ],
        }),
      );

      // コメント連携テキストチャンネル選択
      const textSelectId = nextUiId('live-comment-ch');
      const textSelect = el('select', {
        className:
          'w-full min-h-[42px] rounded-xl border-2 border-beige-300 bg-beige-50 px-3 py-2 text-xs font-bold text-beige-900',
        attrs: { id: textSelectId },
        children: [el('option', { text: '（未指定 — Web内コメントのみ）', attrs: { value: '' } })],
      });
      for (const tc of catalog.text_channels) {
        textSelect.appendChild(
          el('option', { text: `# ${tc.name} (${tc.id})`, attrs: { value: tc.id } }),
        );
      }
      textSelect.value = commentChannelId;
      textSelect.addEventListener('change', () => {
        commentChannelId = textSelect.value;
      });
      channelSection.appendChild(
        el('div', {
          className: 'flex flex-col gap-1',
          children: [
            el('label', {
              className: 'text-xs font-black text-beige-800',
              text: '💬 コメント双方向連携テキストチャンネル',
              attrs: { for: textSelectId },
            }),
            textSelect,
          ],
        }),
      );
    } else {
      // Botトークン未設定時でもチャンネルIDを直接入力・保存できるフォールバックフォーム
      const vcInput = el('input', {
        className: 'w-full rounded-xl border border-beige-300 bg-beige-50 px-3 py-1.5 text-xs font-bold text-beige-900',
        attrs: {
          type: 'text',
          placeholder: '例: 123456789012345678, 234567890123456789',
          value: Array.from(selectedVoiceIds).join(', '),
        },
      });
      vcInput.addEventListener('input', () => {
        selectedVoiceIds = new Set(
          vcInput.value
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        );
      });

      const stInput = el('input', {
        className: 'w-full rounded-xl border border-beige-300 bg-beige-50 px-3 py-1.5 text-xs font-bold text-beige-900',
        attrs: {
          type: 'text',
          placeholder: 'ステージチャンネルID（カンマ区切り・任意）',
          value: Array.from(selectedStageIds).join(', '),
        },
      });
      stInput.addEventListener('input', () => {
        selectedStageIds = new Set(
          stInput.value
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        );
      });

      const txtInput = el('input', {
        className: 'w-full rounded-xl border border-beige-300 bg-beige-50 px-3 py-1.5 text-xs font-bold text-beige-900',
        attrs: {
          type: 'text',
          placeholder: 'コメント同期先テキストチャンネルID',
          value: commentChannelId,
        },
      });
      txtInput.addEventListener('input', () => {
        commentChannelId = txtInput.value.trim();
      });

      channelSection.appendChild(
        el('div', {
          className: 'flex flex-col gap-2',
          children: [
            el('p', {
              className: 'rounded-xl bg-amber-100/80 border border-amber-300 px-3 py-2 text-[11px] font-bold text-amber-950',
              text: '※ サーバー側のDiscord Bot連携設定が完了するとチャンネル一覧が自動表示されます。チャンネルIDを直接入力して保存することも可能です。',
            }),
            el('label', {
              className: 'flex flex-col gap-1 text-xs font-black text-beige-800',
              children: [el('span', { text: '🔊 監視ボイスチャンネルID（カンマ区切り）' }), vcInput],
            }),
            el('label', {
              className: 'flex flex-col gap-1 text-xs font-black text-beige-800',
              children: [el('span', { text: '🎙️ 監視ステージチャンネルID（カンマ区切り）' }), stInput],
            }),
            el('label', {
              className: 'flex flex-col gap-1 text-xs font-black text-beige-800',
              children: [el('span', { text: '💬 コメント連携テキストチャンネルID' }), txtInput],
            }),
          ],
        }),
      );
    }

    const saveChannelsBtn = el('button', {
      className:
        'self-end rounded-xl bg-nashi-700 hover:bg-nashi-600 text-white px-4 py-2 text-xs font-black shadow-sm transition',
      text: 'チャンネル設定を保存する',
      attrs: { type: 'button' },
    });
    saveChannelsBtn.addEventListener('click', async () => {
      saveChannelsBtn.disabled = true;
      try {
        const res = await updateLiveChannelSettings({
          watched_voice_channel_ids: Array.from(selectedVoiceIds),
          watched_stage_channel_ids: Array.from(selectedStageIds),
          comment_channel_id: commentChannelId,
        });
        params.onUpdated({ settings: res.settings });
        showToast('梨Liveのチャンネル連携設定を保存しました。', 'success');
      } catch {
        showToast('チャンネル設定の保存に失敗しました（ID形式をご確認ください）。', 'error');
      } finally {
        saveChannelsBtn.disabled = false;
      }
    });
    channelSection.appendChild(saveChannelsBtn);
    bodyHost.appendChild(channelSection);

    // 2. 配信中ステータスの手動切替補助セクション
    const titleInput = el('input', {
      className:
        'flex-1 min-h-[42px] rounded-xl border border-beige-300 bg-beige-50 px-3 py-1.5 text-xs font-bold text-beige-900',
      attrs: {
        type: 'text',
        maxlength: '80',
        placeholder: '配信タイトル（任意）',
        'aria-label': '配信タイトル（任意）',
        value: liveStatus.stream_title || '',
      },
    });
    const toggleLiveBtn = el('button', {
      className: liveStatus.is_live
        ? 'nashi-btn-transition min-h-[42px] rounded-xl bg-red-600 hover:bg-red-500 text-white px-4 py-1.5 text-xs font-black shrink-0'
        : 'nashi-btn-transition min-h-[42px] rounded-xl bg-nashi-700 hover:bg-nashi-600 text-white px-4 py-1.5 text-xs font-black shrink-0',
      text: liveStatus.is_live ? '⏹ 配信終了にする' : '🔴 手動で配信中にする',
      attrs: { type: 'button' },
    });
    toggleLiveBtn.addEventListener('click', async () => {
      toggleLiveBtn.disabled = true;
      try {
        const res = await setManualLiveStatus(!liveStatus.is_live, titleInput.value.trim());
        liveStatus = res.status;
        params.onUpdated({ status: res.status });
        showToast(
          liveStatus.is_live ? '配信中（ON AIR）に切り替えました！' : '待機中（STANDBY）に戻しました。',
          'info',
        );
        renderBody();
      } catch {
        showToast('配信ステータスの更新に失敗しました。', 'error');
      } finally {
        toggleLiveBtn.disabled = false;
      }
    });

    bodyHost.appendChild(
      el('section', {
        className: 'rounded-2xl bg-white border border-beige-300 p-4 flex flex-col gap-2',
        children: [
          el('h3', {
            className: 'text-sm font-black text-beige-900',
            text: '2. 配信ステータス手動切替（Bot自動検知の補助・テスト用）',
          }),
          el('div', {
            className: 'flex items-center gap-2 flex-wrap',
            children: [titleInput, toggleLiveBtn],
          }),
        ],
      }),
    );

    // 3. OBS透過オーバーレイ用 閲覧専用トークン付きURL管理セクション
    const obsSection = el('section', {
      className: 'rounded-2xl bg-white border border-beige-300 p-4 flex flex-col gap-2.5',
    });
    obsSection.appendChild(
      el('div', {
        children: [
          el('div', {
            className: 'flex items-center justify-between gap-2 flex-wrap',
            children: [
              el('h3', {
                className: 'text-sm font-black text-beige-900',
                text: '3. OBS向け透過オーバーレイ URL（閲覧専用トークン管理）',
              }),
              el('span', {
                className: tokenStatus.is_active
                  ? 'rounded-full bg-nashi-100 border border-nashi-400 px-2.5 py-0.5 text-[11px] font-black text-nashi-800'
                  : 'rounded-full bg-beige-200 px-2.5 py-0.5 text-[11px] font-bold text-beige-700',
                text: tokenStatus.is_active ? '🟢 有効なトークン発行済み' : '⚪ 未発行 / 無効化済み',
              }),
            ],
          }),
          el('p', {
            className: 'text-xs font-bold text-beige-700 mt-0.5',
            text: 'OBS等の「ブラウザソース」に貼るだけで、ログイン不要で背景透過コメント欄を重ねられます。再発行すると古いURLは即座に無効化されます。',
          }),
          tokenStatus.issued_at
            ? el('p', {
                className: 'text-[11px] font-bold text-beige-700 mt-0.5',
                text: `最終発行日時: ${formatJstDateTime(tokenStatus.issued_at)}`,
              })
            : null,
        ],
      }),
    );

    if (newlyIssuedUrl) {
      const urlReadonly = el('input', {
        className:
          'flex-1 min-h-[42px] rounded-xl border-2 border-nashi-500 bg-nashi-50 px-3 py-1.5 text-xs font-mono font-bold text-nashi-800',
        attrs: {
          type: 'text',
          readonly: 'true',
          'aria-label': '発行されたOBS透過オーバーレイURL',
          value: newlyIssuedUrl,
        },
      });
      const copyBtn = el('button', {
        className:
          'rounded-xl bg-nashi-700 hover:bg-nashi-600 text-white px-3.5 py-1.5 text-xs font-black shrink-0',
        text: '📋 URLをコピー',
        attrs: { type: 'button' },
      });
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(newlyIssuedUrl!);
          showToast('OBS用オーバーレイURLをコピーしました！', 'success');
        } catch {
          urlReadonly.select();
          showToast('URLを選択しました。コピーしてOBSに貼り付けてください。', 'info');
        }
      });

      obsSection.appendChild(
        el('div', {
          className: 'flex flex-col gap-1',
          children: [
            el('span', {
              className: 'text-[11px] font-black text-nashi-700',
              text: '⚠️ セキュリティ保護のためトークン生値はこの画面でのみ表示されます（控え忘れた場合は再発行してください）',
            }),
            el('div', {
              className: 'flex items-center gap-2',
              children: [urlReadonly, copyBtn],
            }),
          ],
        }),
      );
    }

    const issueBtn = el('button', {
      className:
        'rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-500 text-white px-4 py-2 text-xs font-black shadow-sm hover:brightness-105 transition',
      text: tokenStatus.is_active ? '🔄 トークンを再発行する（旧URL無効化）' : '🔑 OBS用URLを発行する',
      attrs: { type: 'button' },
    });
    issueBtn.addEventListener('click', async () => {
      issueBtn.disabled = true;
      try {
        const res = await issueLiveOverlayToken();
        newlyIssuedUrl = buildObsOverlayUrl(res.token);
        tokenStatus = { is_active: true, issued_at: res.issued_at };
        params.onUpdated({ tokenStatus });
        showToast('新しいOBS用オーバーレイURLを発行しました！', 'success');
        renderBody();
      } catch {
        showToast('トークンの発行に失敗しました。', 'error');
      } finally {
        issueBtn.disabled = false;
      }
    });

    const revokeBtn = tokenStatus.is_active
      ? el('button', {
          className:
            'rounded-xl bg-red-100 hover:bg-red-200 border border-red-300 text-red-900 px-3.5 py-2 text-xs font-black transition',
          text: '🚫 トークンを無効化する',
          attrs: { type: 'button' },
        })
      : null;

    revokeBtn?.addEventListener('click', async () => {
      revokeBtn.disabled = true;
      try {
        await revokeLiveOverlayToken();
        newlyIssuedUrl = null;
        tokenStatus = { is_active: false, issued_at: null };
        params.onUpdated({ tokenStatus });
        showToast('OBS用オーバーレイURLを無効化しました。', 'info');
        renderBody();
      } catch {
        showToast('トークン無効化に失敗しました。', 'error');
      } finally {
        revokeBtn.disabled = false;
      }
    });

    obsSection.appendChild(
      el('div', {
        className: 'flex items-center gap-2 flex-wrap pt-1',
        children: [issueBtn, revokeBtn],
      }),
    );
    bodyHost.appendChild(obsSection);
  };

  const closeBtn = el('button', {
    className:
      'nashi-btn-transition nashi-touch-target inline-flex items-center justify-center rounded-xl bg-beige-200 hover:bg-beige-300 border border-beige-300 text-beige-900 px-3 text-xs font-black shrink-0',
    text: '✕ 閉じる',
    attrs: { type: 'button', 'aria-label': '梨Live設定を閉じる' },
  });
  closeBtn.addEventListener('click', close);

  const panel = el('div', {
    className: 'nashi-modal-panel',
    children: [
      el('div', {
        className: 'nashi-modal-header',
        children: [
          el('h2', {
            className: 'text-base sm:text-lg font-black text-beige-900',
            text: '⚙️ 梨Live 配信連動 ＆ OBSオーバーレイ設定',
            attrs: { id: titleId },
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

  renderBody();
  void loadCatalogIfNeeded();
}
