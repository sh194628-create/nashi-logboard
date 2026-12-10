// src/features/board-modes/SetlogCameraModal.ts
// セットログ専用カメラ撮影モーダル
// ・ファイル選択・アルバムからのアップロードは一切不可（getUserMedia ライブカメラ限定）
// ・イン／アウトカメラ切替対応、カメラ非搭載・権限拒否時の安全な案内表示
// ・シャッターを押した瞬間の時刻で時間枠を確定（時間またぎ保護）
// ・Canvas再描画（WebP/JPEG圧縮）によりカメラ画像のEXIF・GPS位置情報を100%完全削除

import { computeSetlogLogicalContext, formatSetlogSlotLabel } from '../../api/setlogApi';
import { GAME_CONFIG, type SizeTier } from '../../config/gameConfig';
import type { DraftPost } from '../../types/models';
import { clearChildren, el } from '../../utils/dom';
import { countChars } from '../../utils/emoji';
import { createEmojiPicker } from '../composer/EmojiPicker';
import { showToast } from '../layout/ToastAndConfetti';

function supportsWebpCanvas(): boolean {
  try {
    const c = document.createElement('canvas');
    c.width = 2;
    c.height = 2;
    return c.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    return false;
  }
}

export function openSetlogCameraModal(params: {
  userLevel: number;
  onStartBoardPlacement: (draft: DraftPost) => void;
}): void {
  const overlay = el('div', {
    className:
      'fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto',
  });

  let activeStream: MediaStream | null = null;
  let facingMode: 'environment' | 'user' = 'environment';
  let capturedFile: File | null = null;
  let capturedPreviewUrl: string | null = null;
  let capturedAtIso: string | null = null;
  let capturedTimeLabel: string | null = null;
  let capturedSlotHour: number | null = null;

  let selectedSize: SizeTier = 'md';
  let selectedFrame = GAME_CONFIG.decorations.frame[0].id;

  const stopCameraStream = () => {
    if (activeStream) {
      for (const track of activeStream.getTracks()) {
        track.stop();
      }
      activeStream = null;
    }
  };

  const closeModal = (revokeUrl: boolean) => {
    stopCameraStream();
    if (revokeUrl && capturedPreviewUrl) {
      URL.revokeObjectURL(capturedPreviewUrl);
      capturedPreviewUrl = null;
    }
    overlay.remove();
  };

  const videoEl = el('video', {
    className: 'w-full h-full object-cover rounded-2xl bg-black',
    attrs: {
      autoplay: 'true',
      playsinline: 'true',
      muted: 'true',
    },
  });
  videoEl.muted = true;
  videoEl.playsInline = true;

  const capturedImgEl = el('img', {
    className: 'hidden w-full h-full object-contain rounded-2xl bg-black',
    attrs: { alt: 'セットログ撮影プレビュー' },
  });

  const statusHost = el('div', {
    className:
      'absolute inset-0 flex flex-col items-center justify-center p-4 text-center bg-[#181512]/90 rounded-2xl gap-2',
  });

  const timeLockBadge = el('span', {
    className:
      'hidden absolute top-3 left-3 rounded-full bg-[#123820]/90 border-2 border-[#85C850] text-[#FBF7EE] px-3 py-1 text-xs font-black shadow',
  });

  const viewfinderWrap = el('div', {
    className:
      'relative w-full aspect-[4/3] rounded-2xl overflow-hidden border-2 border-beige-300 bg-black',
    children: [videoEl, capturedImgEl, statusHost, timeLockBadge],
  });

  const switchCamBtn = el('button', {
    className:
      'rounded-xl bg-beige-200 hover:bg-beige-300 text-beige-900 px-3 py-2 text-xs font-black transition disabled:opacity-40',
    text: '🔄 イン／アウト切替',
    attrs: { type: 'button' },
  });

  const shutterBtn = el('button', {
    className:
      'flex-1 rounded-2xl bg-gradient-to-r from-nashi-700 to-nashi-500 text-white font-black py-2.5 px-4 text-sm shadow-soft hover:brightness-105 disabled:opacity-40 transition',
    text: '📸 シャッターを切る',
    attrs: { type: 'button', disabled: 'true' },
  });

  const retakeBtn = el('button', {
    className:
      'hidden flex-1 rounded-xl bg-beige-200 hover:bg-beige-300 text-beige-900 font-black py-2.5 px-4 text-xs transition',
    text: '🔄 撮り直す',
    attrs: { type: 'button' },
  });

  const startCamera = async () => {
    stopCameraStream();
    shutterBtn.disabled = true;
    clearChildren(statusHost);
    statusHost.classList.remove('hidden');
    statusHost.appendChild(
      el('p', {
        className: 'text-xs font-bold text-[#FBF7EE]',
        text: 'カメラを起動しています...',
      }),
    );

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      clearChildren(statusHost);
      statusHost.appendChild(
        el('p', {
          className: 'text-sm font-black text-amber-300',
          text: '⚠️ この端末・ブラウザはカメラ機能に対応していません',
        }),
      );
      statusHost.appendChild(
        el('p', {
          className: 'text-xs font-bold text-[#DED5C6] leading-relaxed',
          text: 'セットログモードは「いまこの瞬間」を撮影する専用モードのため、ファイル選択からの投稿はできません。カメラ搭載のスマホまたはWebカメラ接続PC（HTTPS環境）からお試しください。',
        }),
      );
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });
      } catch {
        // facingMode 制約が非対応のPCカメラ向けフォールバック
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }

      activeStream = stream;
      videoEl.srcObject = stream;
      videoEl.style.transform = facingMode === 'user' ? 'scaleX(-1)' : '';
      await videoEl.play().catch(() => {});

      statusHost.classList.add('hidden');
      shutterBtn.disabled = false;
    } catch (err) {
      clearChildren(statusHost);
      const errName = err instanceof DOMException ? err.name : '';
      const titleText =
        errName === 'NotAllowedError' || errName === 'PermissionDeniedError'
          ? '🔒 カメラへのアクセスが許可されていません'
          : errName === 'NotFoundError' || errName === 'DevicesNotFoundError'
            ? '📷 カメラが見つかりませんでした'
            : '⚠️ カメラを起動できませんでした';
      const guideText =
        errName === 'NotAllowedError' || errName === 'PermissionDeniedError'
          ? 'ブラウザのアドレスバー左側のサイト設定から「カメラ」を許可したあと、下の「再試行」を押してください。（セットログではアルバム画像は使用できません）'
          : '端末にカメラが接続されているか、他のアプリがカメラを使用中でないかご確認ください。';

      const retryBtn = el('button', {
        className:
          'mt-1 rounded-xl bg-nashi-600 hover:bg-nashi-500 text-white px-4 py-1.5 text-xs font-black',
        text: 'カメラ起動を再試行',
        attrs: { type: 'button' },
      });
      retryBtn.addEventListener('click', () => void startCamera());

      statusHost.appendChild(
        el('p', { className: 'text-sm font-black text-amber-300', text: titleText }),
      );
      statusHost.appendChild(
        el('p', { className: 'text-xs font-bold text-[#DED5C6] leading-relaxed', text: guideText }),
      );
      statusHost.appendChild(retryBtn);
    }
  };

  switchCamBtn.addEventListener('click', () => {
    facingMode = facingMode === 'environment' ? 'user' : 'environment';
    void startCamera();
  });

  const captionInput = el('input', {
    className:
      'w-full rounded-xl border-2 border-beige-300 bg-white px-3 py-2 text-sm text-beige-900 focus:border-nashi-600 focus:outline-none',
    attrs: {
      type: 'text',
      maxlength: String(GAME_CONFIG.limits.captionMaxChars * 4),
      placeholder: 'いま何してる？（任意・最大80文字）',
    },
  });

  const captionCounter = el('span', {
    className: 'text-xs font-bold text-beige-700',
    text: `0 / ${GAME_CONFIG.limits.captionMaxChars}文字`,
  });

  const nextPlacementBtn = el('button', {
    className:
      'rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-500 text-white font-black px-5 py-2.5 text-sm shadow-soft disabled:opacity-40 transition',
    text: '通常ボードへ手動配置する →',
    attrs: { type: 'button', disabled: 'true' },
  });

  const syncNextDisabled = () => {
    const over = countChars(captionInput.value) > GAME_CONFIG.limits.captionMaxChars;
    nextPlacementBtn.disabled = !capturedFile || over;
  };

  captionInput.addEventListener('input', () => {
    const len = countChars(captionInput.value);
    const over = len > GAME_CONFIG.limits.captionMaxChars;
    captionCounter.textContent = `${len} / ${GAME_CONFIG.limits.captionMaxChars}文字`;
    captionCounter.className = over
      ? 'text-xs font-black text-red-600'
      : 'text-xs font-bold text-beige-700';
    syncNextDisabled();
  });

  shutterBtn.addEventListener('click', async () => {
    if (!activeStream || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) {
      showToast('カメラ映像の準備中です。もう少々お待ちください。', 'info');
      return;
    }

    // シャッターを押した瞬間の時刻を記録（このあと配置中に次の時間帯へまたいでもこの枠で確定）
    const nowMs = Date.now();
    const slotCtx = computeSetlogLogicalContext(nowMs);
    capturedAtIso = new Date(nowMs).toISOString();
    capturedTimeLabel = slotCtx.timeLabel;
    capturedSlotHour = slotCtx.slotHour;

    // Canvas再描画によるリサイズ圧縮＆EXIF/GPSメタデータ100%完全削除
    const srcW = videoEl.videoWidth;
    const srcH = videoEl.videoHeight;
    const maxSide = 880;
    const scale = Math.max(srcW, srcH) > maxSide ? maxSide / Math.max(srcW, srcH) : 1;
    const outW = Math.max(1, Math.round(srcW * scale));
    const outH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      showToast('画像の処理に失敗しました。', 'error');
      return;
    }

    if (facingMode === 'user') {
      ctx.translate(outW, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(videoEl, 0, 0, outW, outH);

    const useWebp = supportsWebpCanvas();
    const mime = useWebp ? 'image/webp' : 'image/jpeg';
    const ext = useWebp ? 'webp' : 'jpg';

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, 0.84));
    if (!blob) {
      showToast('撮影データの変換に失敗しました。', 'error');
      return;
    }

    stopCameraStream();
    if (capturedPreviewUrl) URL.revokeObjectURL(capturedPreviewUrl);
    capturedFile = new File([blob], `setlog-${nowMs}.${ext}`, { type: mime });
    capturedPreviewUrl = URL.createObjectURL(capturedFile);

    capturedImgEl.src = capturedPreviewUrl;
    capturedImgEl.classList.remove('hidden');
    videoEl.classList.add('hidden');

    timeLockBadge.textContent = `📷 ${capturedTimeLabel}（${formatSetlogSlotLabel(capturedSlotHour)}枠で確定）`;
    timeLockBadge.classList.remove('hidden');

    shutterBtn.classList.add('hidden');
    switchCamBtn.classList.add('hidden');
    retakeBtn.classList.remove('hidden');
    syncNextDisabled();
  });

  retakeBtn.addEventListener('click', () => {
    if (capturedPreviewUrl) {
      URL.revokeObjectURL(capturedPreviewUrl);
      capturedPreviewUrl = null;
    }
    capturedFile = null;
    capturedAtIso = null;
    capturedTimeLabel = null;
    capturedSlotHour = null;

    capturedImgEl.classList.add('hidden');
    timeLockBadge.classList.add('hidden');
    videoEl.classList.remove('hidden');
    retakeBtn.classList.add('hidden');
    shutterBtn.classList.remove('hidden');
    switchCamBtn.classList.remove('hidden');
    syncNextDisabled();
    void startCamera();
  });

  // サイズ・フレーム選択
  const sizeWrap = el('div', { className: 'flex gap-2' });
  const sizeBtns = {} as Record<SizeTier, HTMLButtonElement>;
  const refreshSizes = () => {
    (['sm', 'md', 'lg'] as SizeTier[]).forEach((t) => {
      sizeBtns[t].className =
        t === selectedSize
          ? 'flex-1 rounded-xl border-2 border-nashi-600 bg-nashi-50 text-nashi-800 py-1.5 text-xs font-black'
          : 'flex-1 rounded-xl border-2 border-beige-300 bg-white text-beige-800 py-1.5 text-xs font-bold';
    });
  };
  (['sm', 'md', 'lg'] as SizeTier[]).forEach((t) => {
    const b = el('button', {
      text: `${GAME_CONFIG.sizeSpecs.media[t].label}（${GAME_CONFIG.sizeSpecs.media[t].width}px）`,
      attrs: { type: 'button' },
    });
    b.addEventListener('click', () => {
      selectedSize = t;
      refreshSizes();
    });
    sizeBtns[t] = b;
    sizeWrap.appendChild(b);
  });
  refreshSizes();

  const frameSelect = el('select', {
    className:
      'w-full rounded-xl border-2 border-beige-300 bg-white px-3 py-2 text-xs font-bold text-beige-900',
  });
  for (const frame of GAME_CONFIG.decorations.frame) {
    if (params.userLevel < frame.requiredLevel) continue;
    frameSelect.appendChild(el('option', { text: frame.label, attrs: { value: frame.id } }));
  }
  frameSelect.addEventListener('change', () => {
    selectedFrame = frameSelect.value;
  });

  const cancelBtn = el('button', {
    className:
      'rounded-xl bg-beige-200 hover:bg-beige-300 text-beige-900 font-bold px-4 py-2.5 text-sm transition',
    text: 'キャンセル',
    attrs: { type: 'button' },
  });
  cancelBtn.addEventListener('click', () => closeModal(true));

  nextPlacementBtn.addEventListener('click', () => {
    if (!capturedFile || !capturedPreviewUrl || !capturedAtIso || !capturedTimeLabel) return;
    const caption = captionInput.value.trim();
    if (countChars(caption) > GAME_CONFIG.limits.captionMaxChars) return;

    const fileToUse = capturedFile;
    const urlToUse = capturedPreviewUrl;
    const isoToUse = capturedAtIso;
    const labelToUse = capturedTimeLabel;

    closeModal(false);
    params.onStartBoardPlacement({
      post_type: 'image',
      body_text: caption,
      size_tier: selectedSize,
      pos_x: 600,
      pos_y: 600,
      rotation: 0,
      deco_id: selectedFrame,
      file: fileToUse,
      previewUrl: urlToUse,
      boardMode: 'setlog',
      capturedAtIso: isoToUse,
      capturedTimeLabel: labelToUse,
      returnToMode: 'setlog',
    });
  });

  const modal = el('div', {
    className:
      'w-full max-w-md rounded-3xl bg-beige-50 border-2 border-beige-300 shadow-board p-5 flex flex-col gap-3.5 my-auto',
    children: [
      el('div', {
        className: 'flex items-center justify-between gap-2',
        children: [
          el('div', {
            children: [
              el('h2', {
                className: 'text-base sm:text-lg font-black text-beige-900',
                text: '📷 セットログ撮影（カメラ限定）',
              }),
              el('p', {
                className: 'text-[11px] font-bold text-beige-700',
                text: 'シャッター時刻で現在枠に記録・EXIF位置情報は自動削除されます',
              }),
            ],
          }),
        ],
      }),
      viewfinderWrap,
      el('div', {
        className: 'flex items-center gap-2',
        children: [switchCamBtn, shutterBtn, retakeBtn],
      }),
      el('div', {
        className: 'flex flex-col gap-1',
        children: [
          el('div', {
            className: 'flex items-center justify-between',
            children: [
              el('span', { className: 'text-xs font-black text-beige-700', text: 'ひとことキャプション' }),
              captionCounter,
            ],
          }),
          captionInput,
          createEmojiPicker(captionInput, { compact: true }),
        ],
      }),
      el('div', {
        className: 'grid grid-cols-1 sm:grid-cols-2 gap-2.5',
        children: [
          el('div', {
            children: [
              el('p', { className: 'text-[11px] font-black text-beige-700 mb-1', text: 'ボード貼り付けサイズ' }),
              sizeWrap,
            ],
          }),
          el('div', {
            children: [
              el('p', { className: 'text-[11px] font-black text-beige-700 mb-1', text: 'フレーム' }),
              frameSelect,
            ],
          }),
        ],
      }),
      el('div', {
        className: 'flex items-center justify-end gap-2 pt-1',
        children: [cancelBtn, nextPlacementBtn],
      }),
    ],
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeModal(true);
  });
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  void startCamera();
}
