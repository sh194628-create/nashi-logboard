// src/utils/exifStrip.ts
// ブラウザ側Canvas再描画により EXIF 位置情報・撮影メタデータを完全削除する

const ALLOWED_INPUT_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export async function stripExifAndResize(
  file: File,
  maxSide = 1080,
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

    // 透過PNGの可能性を保持しつつ、JPEG/WebPは高画質再エンコードでEXIFを完全除去
    const outMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const outExt = outMime === 'image/png' ? 'png' : 'jpg';

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('画像の変換に失敗しました。'))),
        outMime,
        outMime === 'image/jpeg' ? 0.9 : undefined,
      );
    });

    const cleanFile = new File([blob], `upload.${outExt}`, { type: outMime });
    const previewUrl = URL.createObjectURL(cleanFile);
    return { cleanFile, previewUrl };
  } finally {
    bitmap.close();
  }
}
