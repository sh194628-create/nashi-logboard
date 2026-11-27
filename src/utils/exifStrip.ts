// src/utils/exifStrip.ts
// ブラウザ側Canvas再描画により EXIF 位置情報・撮影メタデータを完全削除しつつ、
// WebP優先の軽量圧縮（ボード最大幅350px＆拡大表示に最適化）でサイトが重くならないようにする

const ALLOWED_INPUT_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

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

export async function stripExifAndResize(
  file: File,
  maxSide = 880,
): Promise<{ cleanFile: File; previewUrl: string }> {
  if (!ALLOWED_INPUT_TYPES.has(file.type)) {
    throw new Error('PNG / JPEG / WebP 形式の画像のみアップロードできます。');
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

    // WebP対応ブラウザでは透過も含めて高圧縮・高画質な WebP(0.82) に統一して容量を約1/3に削減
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
    return { cleanFile, previewUrl };
  } finally {
    bitmap.close();
  }
}
