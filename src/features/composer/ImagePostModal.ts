import { GAME_CONFIG, type SizeTier } from '../../config/gameConfig';
import type { DraftPost } from '../../types/models';
import { el } from '../../utils/dom';
import { countChars } from '../../utils/emoji';
import { stripExifAndResize } from '../../utils/exifStrip';
import { showToast } from '../layout/ToastAndConfetti';
import { createEmojiPicker } from './EmojiPicker';

export function openImagePostModal(
  userLevel: number,
  onStartDraft: (draft: DraftPost) => void,
): void {
  const overlay = el('div', {
    className:
      'fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto',
  });

  let selectedSize: SizeTier = 'md';
  let selectedFrame = GAME_CONFIG.decorations.frame[0].id;
  let cleanFile: File | null = null;
  let previewUrl: string | null = null;

  const fileInput = el('input', {
    className: 'hidden',
    attrs: { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif' },
  });

  const previewImg = el('img', {
    className: 'hidden max-h-44 mx-auto rounded-lg object-contain',
    attrs: { alt: '選択画像プレビュー' },
  });

  const fileStatus = el('p', {
    className: 'text-xs font-bold text-beige-700 text-center',
    text: 'PNG / JPEG / WebP（5MBまで・EXIF自動削除）・GIFアニメ（3MBまで）',
  });

  const pickBtn = el('button', {
    className:
      'w-full rounded-2xl border-2 border-dashed border-beige-400 bg-white hover:bg-beige-150 p-4 flex flex-col items-center gap-2 transition',
    attrs: { type: 'button' },
    children: [
      previewImg,
      el('span', { className: 'text-sm font-black text-nashi-600', text: '画像を選択する' }),
      fileStatus,
    ],
  });
  pickBtn.addEventListener('click', () => fileInput.click());

  const captionInput = el('input', {
    className:
      'w-full rounded-xl border-2 border-beige-300 bg-white px-3 py-2 text-sm text-beige-900 focus:border-nashi-600 focus:outline-none',
    attrs: {
      type: 'text',
      maxlength: String(GAME_CONFIG.limits.captionMaxChars * 4),
      placeholder: 'ひとことテキスト（任意・最大80文字・絵文字OK🍐）',
    },
  });

  const captionCounter = el('p', {
    className: 'text-right text-xs font-bold text-beige-700',
    text: `0 / ${GAME_CONFIG.limits.captionMaxChars}文字`,
  });

  const submitBtn = el('button', {
    className:
      'rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-500 text-white font-black px-5 py-2.5 text-sm shadow-soft disabled:opacity-40 transition',
    text: 'ボードに仮配置する',
    attrs: { type: 'button', disabled: 'true' },
  });

  const syncSubmitDisabled = () => {
    const over = countChars(captionInput.value) > GAME_CONFIG.limits.captionMaxChars;
    submitBtn.disabled = !cleanFile || over;
  };

  captionInput.addEventListener('input', () => {
    const len = countChars(captionInput.value);
    const over = len > GAME_CONFIG.limits.captionMaxChars;
    captionCounter.textContent = `${len} / ${GAME_CONFIG.limits.captionMaxChars}文字`;
    captionCounter.className = over
      ? 'text-right text-xs font-black text-red-600'
      : 'text-right text-xs font-bold text-beige-700';
    syncSubmitDisabled();
  });

  const emojiPicker = createEmojiPicker(captionInput);

  fileInput.addEventListener('change', async () => {
    const raw = fileInput.files?.[0];
    if (!raw) return;
    if (raw.type === 'image/gif' && raw.size > GAME_CONFIG.limits.maxGifBytes) {
      showToast('GIF画像は 3MB 以下のファイルを選択してください。', 'error');
      return;
    }
    if (raw.size > GAME_CONFIG.limits.maxUploadBytes) {
      showToast('ファイルサイズは 5MB 以下にしてください。', 'error');
      return;
    }
    try {
      fileStatus.textContent =
        raw.type === 'image/gif' ? 'GIFアニメを確認中...' : 'EXIF削除＆軽量化中...';
      const stripped = await stripExifAndResize(raw);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      cleanFile = stripped.cleanFile;
      previewUrl = stripped.previewUrl;
      previewImg.src = previewUrl;
      previewImg.classList.remove('hidden');
      fileStatus.textContent = stripped.isGif
        ? `GIFアニメ読み込み完了（${Math.round(cleanFile.size / 1024)} KB）`
        : `EXIF削除＆軽量化済み（${Math.round(cleanFile.size / 1024)} KB）`;
      syncSubmitDisabled();
    } catch (err) {
      fileStatus.textContent = '画像の読み込みに失敗しました。';
      showToast(err instanceof Error ? err.message : '画像の処理に失敗しました。', 'error');
    }
  });

  // サイズ選択
  const sizeWrap = el('div', { className: 'flex gap-2' });
  const sizeBtns: Record<SizeTier, HTMLButtonElement> = {} as Record<SizeTier, HTMLButtonElement>;
  (['sm', 'md', 'lg'] as SizeTier[]).forEach((tier) => {
    const btn = el('button', {
      className: 'flex-1 rounded-xl border-2 py-2 text-xs font-black transition',
      text: `${GAME_CONFIG.sizeSpecs.media[tier].label}（${GAME_CONFIG.sizeSpecs.media[tier].width}px）`,
      attrs: { type: 'button' },
    });
    btn.addEventListener('click', () => {
      selectedSize = tier;
      refreshSizeButtons();
    });
    sizeBtns[tier] = btn;
    sizeWrap.appendChild(btn);
  });

  const refreshSizeButtons = () => {
    (['sm', 'md', 'lg'] as SizeTier[]).forEach((tier) => {
      const active = tier === selectedSize;
      sizeBtns[tier].className = active
        ? 'flex-1 rounded-xl border-2 border-nashi-600 bg-nashi-50 text-nashi-800 py-2 text-xs font-black transition'
        : 'flex-1 rounded-xl border-2 border-beige-300 bg-white text-beige-800 py-2 text-xs font-bold transition';
    });
  };
  refreshSizeButtons();

  // 写真枠選択（レベル解放）
  const frameWrap = el('div', { className: 'grid grid-cols-2 sm:grid-cols-3 gap-2' });
  const frameBtns = new Map<string, HTMLButtonElement>();
  for (const frame of GAME_CONFIG.decorations.frame) {
    const locked = userLevel < frame.requiredLevel;
    const btn = el('button', {
      className: 'rounded-xl border-2 px-2.5 py-2 text-xs font-bold transition',
      text: locked ? `🔒 ${frame.label} (Lv.${frame.requiredLevel})` : frame.label,
      attrs: { type: 'button' },
    });
    if (locked) {
      btn.disabled = true;
      btn.classList.add('opacity-50', 'cursor-not-allowed', 'border-beige-200', 'bg-beige-100');
    } else {
      btn.addEventListener('click', () => {
        selectedFrame = frame.id;
        refreshFrameButtons();
      });
    }
    frameBtns.set(frame.id, btn);
    frameWrap.appendChild(btn);
  }

  const refreshFrameButtons = () => {
    for (const frame of GAME_CONFIG.decorations.frame) {
      const btn = frameBtns.get(frame.id);
      if (!btn || btn.disabled) continue;
      const active = frame.id === selectedFrame;
      btn.className = active
        ? 'rounded-xl border-2 border-nashi-600 bg-nashi-50 text-nashi-800 px-2.5 py-2 text-xs font-black transition'
        : 'rounded-xl border-2 border-beige-300 bg-white text-beige-800 px-2.5 py-2 text-xs font-bold transition';
    }
  };
  refreshFrameButtons();

  const close = (revokePreview: boolean) => {
    if (revokePreview && previewUrl) URL.revokeObjectURL(previewUrl);
    overlay.remove();
  };

  const cancelBtn = el('button', {
    className: 'rounded-xl bg-beige-200 hover:bg-beige-300 text-beige-900 font-bold px-4 py-2.5 text-sm transition',
    text: 'キャンセル',
    attrs: { type: 'button' },
  });
  cancelBtn.addEventListener('click', () => close(true));

  submitBtn.addEventListener('click', () => {
    if (!cleanFile || !previewUrl) return;
    const caption = captionInput.value.trim();
    if (countChars(caption) > GAME_CONFIG.limits.captionMaxChars) return;
    const chosenFile = cleanFile;
    const chosenUrl = previewUrl;
    close(false);
    onStartDraft({
      post_type: 'image',
      body_text: caption,
      size_tier: selectedSize,
      pos_x: 600,
      pos_y: 600,
      rotation: 0,
      deco_id: selectedFrame,
      file: chosenFile,
      previewUrl: chosenUrl,
    });
  });

  const modal = el('div', {
    className:
      'w-full max-w-md rounded-3xl bg-beige-50 border-2 border-beige-300 shadow-board p-6 flex flex-col gap-4 my-auto',
    children: [
      el('div', {
        className: 'flex items-center justify-between',
        children: [
          el('h2', { className: 'text-lg font-black text-beige-900', text: '画像を貼る（+20pt）' }),
          el('span', { className: 'text-xs font-bold text-nashi-600', text: `現在 Lv.${userLevel}` }),
        ],
      }),
      fileInput,
      pickBtn,
      el('div', {
        className: 'flex flex-col gap-1.5',
        children: [
          el('div', {
            className: 'flex items-center justify-between',
            children: [
              el('p', { className: 'text-xs font-black text-beige-700', text: 'ひとことテキスト（任意）' }),
              captionCounter,
            ],
          }),
          captionInput,
          emojiPicker,
        ],
      }),
      el('div', {
        children: [
          el('p', { className: 'text-xs font-black text-beige-700 mb-1.5', text: 'サイズ（3段階固定）' }),
          sizeWrap,
        ],
      }),
      el('div', {
        children: [
          el('p', { className: 'text-xs font-black text-beige-700 mb-1.5', text: 'フレーム・デコ' }),
          frameWrap,
        ],
      }),
      el('div', {
        className: 'flex justify-end gap-2 pt-2',
        children: [cancelBtn, submitBtn],
      }),
    ],
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close(true);
  });
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
}
