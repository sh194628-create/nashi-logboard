// src/utils/exifStrip.ts
// 静止画（PNG/JPEG/WebP）は Canvas 再描画で EXIF 完全削除＋WebP軽量圧縮を行い、
// GIF 画像はアニメーションを維持するためヘッダ＆デコード検証のうえ 3MB 上限でそのまま安全に渡す

import { GAME_CONFIG } from '../config/gameConfig';

const ALLOWED_INPUT_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

let cachedWebpSupport: boolean | null = null;
function supportsWebpEncode(): boolean {
  if (cachedWebpSupport !== null) return cachedWebpSupport;
  try {
    const c = document.createElement('canvas');
    c.width = 2;
    c.height = 2;
    cachedWebpSupport = c.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    cachedWebpSupport = false;
  }
  return cachedWebpSupport;
}

function isValidGifHeader(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  );
}

export async function stripExifAndResize(
  file: File,
  maxSide = 880,
): Promise<{ cleanFile: File; previewUrl: string; isGif: boolean }> {
  if (!ALLOWED_INPUT_TYPES.has(file.type)) {
    throw new Error('PNG / JPEG / WebP / GIF 形式の画像のみアップロードできます。');
  }

  // GIF はアニメーション維持のため再エンコードせず、実体ヘッダ＆画像デコード検証＋3MB制限を行う
  if (file.type === 'image/gif') {
    if (file.size > GAME_CONFIG.limits.maxGifBytes) {
      throw new Error('GIF画像は 3MB 以下のファイルを選択してください。');
    }
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (!isValidGifHeader(bytes)) {
      throw new Error('有効なGIFファイルではありません。');
    }
    // 破損ファイル・偽装チェック
    const testBitmap = await createImageBitmap(file);
    testBitmap.close();

    const cleanFile = new File([bytes], 'upload.gif', { type: 'image/gif' });
    const previewUrl = URL.createObjectURL(cleanFile);
    return { cleanFile, previewUrl, isGif: true };
  }

  const bitmap = await createImageBitmap(file);
  try {
    let targetW = bitmap.width;
    let targetH = bitmap.height;

    if (Math.max(targetW, targetH) > maxSide) {
      const ratio = maxSide / Math.max(targetW, targetH);
      targetW = Math.max(1, Math.round(targetW * ratio));
      targetH = Math.max(1, Math.round(targetH * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas の初期化に失敗しました。');

    ctx.drawImage(bitmap, 0, 0, targetW, targetH);

    const useWebp = supportsWebpEncode();
    const outMime = useWebp
      ? 'image/webp'
      : file.type === 'image/png'
        ? 'image/png'
        : 'image/jpeg';
    const outExt = useWebp ? 'webp' : outMime === 'image/png' ? 'png' : 'jpg';
    const quality = outMime === 'image/png' ? undefined : 0.82;

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('画像の変換に失敗しました。'))),
        outMime,
        quality,
      );
    });

    const cleanFile = new File([blob], `upload.${outExt}`, { type: outMime });
    const previewUrl = URL.createObjectURL(cleanFile);
    return { cleanFile, previewUrl, isGif: false };
  } finally {
    bitmap.close();
  }
}
