// supabase/functions/_shared/fileValidation.ts
// サイズ上限（静止画5MB / GIF 3MB）・Content-Type・先頭バイト列（マジックバイト）による厳密フォーマット検証
// PNG / JPEG / WebP / GIF のみ許可し、SVG・HTML・スクリプト偽装を完全拒否する

import { GAME_CONFIG } from './gameConfig.ts';

export type VerifiedImageFormat = {
  mime: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  ext: 'png' | 'jpg' | 'webp' | 'gif';
};

const ALLOWED_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

function detectMagicBytes(bytes: Uint8Array): VerifiedImageFormat | null {
  if (bytes.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }

  // GIF: GIF87a (47 49 46 38 37 61) or GIF89a (47 49 46 38 39 61)
  if (
    bytes[0] === 0x47 && // G
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x38 && // 8
    (bytes[4] === 0x37 || bytes[4] === 0x39) && // 7 or 9
    bytes[5] === 0x61 // a
  ) {
    return { mime: 'image/gif', ext: 'gif' };
  }

  return null;
}

export async function validateUploadedImage(
  file: File,
  requirePngOnly = false,
): Promise<{ ok: true; bytes: Uint8Array; format: VerifiedImageFormat } | { ok: false; code: string }> {
  if (file.size <= 0 || file.size > GAME_CONFIG.limits.maxUploadBytes) {
    return { ok: false, code: 'FILE_TOO_LARGE_OR_EMPTY' };
  }

  if (file.type && !ALLOWED_MIMES.has(file.type)) {
    return { ok: false, code: 'UNSUPPORTED_CONTENT_TYPE' };
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (bytes.length > GAME_CONFIG.limits.maxUploadBytes) {
    return { ok: false, code: 'FILE_TOO_LARGE_OR_EMPTY' };
  }

  const detected = detectMagicBytes(bytes);
  if (!detected) {
    return { ok: false, code: 'INVALID_IMAGE_MAGIC_BYTES' };
  }

  // GIF は軽さ維持のため 3MB 上限を強制
  if (detected.mime === 'image/gif' && bytes.length > GAME_CONFIG.limits.maxGifBytes) {
    return { ok: false, code: 'GIF_TOO_LARGE' };
  }

  if (requirePngOnly && detected.mime !== 'image/png') {
    return { ok: false, code: 'DRAWING_MUST_BE_PNG' };
  }

  // 宣言された Content-Type と実体フォーマットの不一致も拒否
  if (file.type && file.type !== detected.mime) {
    return { ok: false, code: 'CONTENT_TYPE_MISMATCH' };
  }

  return { ok: true, bytes, format: detected };
}
