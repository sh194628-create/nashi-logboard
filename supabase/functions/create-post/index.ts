// supabase/functions/create-post/index.ts
// サーバー側厳密検証（所属・座標・角度・サイズ・文字数・Lvデコ資格・マジックバイト）＋Private Storage保存＋行ロックRPC

import { handlePreflight, jsonResponse, resolveCorsHeaders } from '../_shared/cors.ts';
import { createAdminClient, requireActiveMember } from '../_shared/auth.ts';
import { GAME_CONFIG } from '../_shared/gameConfig.ts';
import { validateUploadedImage } from '../_shared/fileValidation.ts';

const VALID_TYPES = new Set(['text', 'image', 'draw']);
const VALID_SIZES = new Set(['sm', 'md', 'lg']);

const graphemeSegmenter = new Intl.Segmenter('ja', { granularity: 'grapheme' });
function countGraphemes(str: string): number {
  let n = 0;
  for (const _ of graphemeSegmenter.segment(str)) n++;
  return n;
}

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  const cors = resolveCorsHeaders(req);
  if (!cors) {
    return new Response(JSON.stringify({ error: 'ORIGIN_NOT_ALLOWED' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405, cors);
  }

  const admin = createAdminClient();
  let uploadedPath: string | null = null;

  try {
    const member = await requireActiveMember(req, admin);
    if ('error' in member) {
      return jsonResponse({ error: member.error }, member.status, cors);
    }

    const contentType = req.headers.get('content-type') ?? '';
    let postType = '';
    let bodyText = '';
    let sizeTier = '';
    let posX = NaN;
    let posY = NaN;
    let rotation = 0;
    let decoId = '';
    let meta: Record<string, unknown> = {};
    let file: File | null = null;

    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      postType = String(form.get('post_type') ?? '');
      bodyText = String(form.get('body_text') ?? '');
      sizeTier = String(form.get('size_tier') ?? '');
      posX = Number(form.get('pos_x'));
      posY = Number(form.get('pos_y'));
      rotation = Number(form.get('rotation') ?? 0);
      decoId = String(form.get('deco_id') ?? '');
      const rawMeta = form.get('meta');
      if (typeof rawMeta === 'string' && rawMeta.trim()) {
        try {
          const parsed = JSON.parse(rawMeta);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            meta = parsed as Record<string, unknown>;
          }
        } catch {
          return jsonResponse({ error: 'INVALID_META_JSON' }, 400, cors);
        }
      }
      const maybeFile = form.get('file');
      if (maybeFile instanceof File) {
        file = maybeFile;
      }
    } else {
      const json = (await req.json()) as Record<string, unknown>;
      postType = String(json.post_type ?? '');
      bodyText = String(json.body_text ?? '');
      sizeTier = String(json.size_tier ?? '');
      posX = Number(json.pos_x);
      posY = Number(json.pos_y);
      rotation = Number(json.rotation ?? 0);
      decoId = String(json.deco_id ?? '');
      if (json.meta && typeof json.meta === 'object' && !Array.isArray(json.meta)) {
        meta = json.meta as Record<string, unknown>;
      }
    }

    // 基本パラメータ検証
    if (!VALID_TYPES.has(postType)) {
      return jsonResponse({ error: 'INVALID_POST_TYPE' }, 400, cors);
    }
    if (!VALID_SIZES.has(sizeTier)) {
      return jsonResponse({ error: 'INVALID_SIZE_TIER' }, 400, cors);
    }
    if (
      !Number.isFinite(posX) ||
      !Number.isFinite(posY) ||
      posX < GAME_CONFIG.limits.minCoord ||
      posX > GAME_CONFIG.limits.maxCoord ||
      posY < GAME_CONFIG.limits.minCoord ||
      posY > GAME_CONFIG.limits.maxCoord
    ) {
      return jsonResponse({ error: 'INVALID_COORDINATES' }, 400, cors);
    }
    if (
      !Number.isFinite(rotation) ||
      rotation < GAME_CONFIG.limits.minRotation ||
      rotation > GAME_CONFIG.limits.maxRotation
    ) {
      return jsonResponse({ error: 'INVALID_ROTATION' }, 400, cors);
    }

    const userLevel = member.profile.level;
    const trimmedText = bodyText.trim();

    // 投稿種別ごとの厳密検証（文字数・Lv解放デコ資格・画像マジックバイト）
    if (postType === 'text') {
      const charCount = countGraphemes(trimmedText);
      if (charCount === 0 || charCount > GAME_CONFIG.limits.textMaxChars) {
        return jsonResponse({ error: 'INVALID_TEXT_LENGTH' }, 400, cors);
      }
      const sticky = GAME_CONFIG.decorations.sticky.find((d) => d.id === decoId);
      if (!sticky) return jsonResponse({ error: 'INVALID_DECO' }, 400, cors);
      if (userLevel < sticky.requiredLevel) {
        return jsonResponse({ error: 'DECO_LOCKED' }, 403, cors);
      }
    } else if (postType === 'image') {
      if (countGraphemes(trimmedText) > GAME_CONFIG.limits.captionMaxChars) {
        return jsonResponse({ error: 'CAPTION_TOO_LONG' }, 400, cors);
      }
      const frame = GAME_CONFIG.decorations.frame.find((d) => d.id === decoId);
      if (!frame) return jsonResponse({ error: 'INVALID_DECO' }, 400, cors);
      if (userLevel < frame.requiredLevel) {
        return jsonResponse({ error: 'DECO_LOCKED' }, 403, cors);
      }
      if (!file) return jsonResponse({ error: 'IMAGE_FILE_REQUIRED' }, 400, cors);
    } else if (postType === 'draw') {
      if (trimmedText.length > 0) {
        return jsonResponse({ error: 'DRAW_TEXT_NOT_ALLOWED' }, 400, cors);
      }
      if (!['transparent', 'paper'].includes(decoId)) {
        return jsonResponse({ error: 'INVALID_DECO' }, 400, cors);
      }
      // 使用ペン色のレベル解放チェック
      if (Array.isArray(meta.usedPens)) {
        for (const penId of meta.usedPens) {
          const pen = GAME_CONFIG.decorations.pen.find((p) => p.id === String(penId));
          if (!pen) return jsonResponse({ error: 'INVALID_PEN_DECO' }, 400, cors);
          if (userLevel < pen.requiredLevel) {
            return jsonResponse({ error: 'DECO_LOCKED' }, 403, cors);
          }
        }
      }
      if (!file) return jsonResponse({ error: 'DRAWING_FILE_REQUIRED' }, 400, cors);
    }

    // 画像 / 手書きファイルのマジックバイト検証＆Private Storageアップロード
    if (postType === 'image' || postType === 'draw') {
      const checked = await validateUploadedImage(file!, postType === 'draw');
      if (!checked.ok) {
        return jsonResponse({ error: checked.code }, 400, cors);
      }

      const fileName = `${crypto.randomUUID()}.${checked.format.ext}`;
      uploadedPath = `${member.profile.user_id}/${fileName}`;

      const { error: uploadErr } = await admin.storage
        .from('post-media')
        .upload(uploadedPath, checked.bytes, {
          contentType: checked.format.mime,
          upsert: false,
          cacheControl: '31536000',
        });

      if (uploadErr) {
        console.error('Storage upload error:', uploadErr);
        uploadedPath = null;
        return jsonResponse({ error: 'STORAGE_UPLOAD_FAILED' }, 500, cors);
      }
    }

    // メタデータは安全な許可キーのみ保持
    const safeMeta: Record<string, unknown> = {};
    if (postType === 'draw') {
      safeMeta.paperBg = decoId === 'paper';
      if (Array.isArray(meta.usedPens)) {
        safeMeta.usedPens = meta.usedPens.slice(0, 10).map(String);
      }
    }

    // 行ロック付きアトミックRPCでクールタイム・1日10回上限・ログボ・XP・レベルを一括処理
    const { data: rpcResult, error: rpcErr } = await admin.rpc('commit_post_atomic', {
      p_user_id: member.profile.user_id,
      p_post_type: postType,
      p_body_text: trimmedText,
      p_image_path: uploadedPath,
      p_size_tier: sizeTier,
      p_pos_x: Math.round(posX * 100) / 100,
      p_pos_y: Math.round(posY * 100) / 100,
      p_rotation: Math.round(rotation * 100) / 100,
      p_deco_id: decoId,
      p_meta: safeMeta,
    });

    if (rpcErr) {
      // 失敗時はアップロード済みファイルをロールバック削除
      if (uploadedPath) {
        await admin.storage.from('post-media').remove([uploadedPath]);
      }

      const msg = rpcErr.message ?? '';
      if (msg.includes('COOLDOWN_ACTIVE:')) {
        const sec = Number(msg.split('COOLDOWN_ACTIVE:')[1]) || GAME_CONFIG.cooldownSeconds;
        return jsonResponse({ error: 'COOLDOWN_ACTIVE', remaining_seconds: sec }, 429, cors);
      }
      if (msg.includes('MEMBERSHIP_EXPIRED') || msg.includes('MEMBERSHIP_REQUIRED')) {
        return jsonResponse({ error: 'MEMBERSHIP_EXPIRED' }, 403, cors);
      }

      console.error('commit_post_atomic error:', rpcErr);
      return jsonResponse({ error: 'POST_COMMIT_FAILED' }, 500, cors);
    }

    const resultObj = rpcResult as {
      post: Record<string, unknown>;
      rewards: Record<string, unknown>;
    };

    let signedImageUrl: string | null = null;
    if (uploadedPath) {
      const { data: signed } = await admin.storage
        .from('post-media')
        .createSignedUrl(uploadedPath, GAME_CONFIG.signedUrlTtlSeconds);
      signedImageUrl = signed?.signedUrl ?? null;
    }

    return jsonResponse(
      {
        post: {
          ...resultObj.post,
          author_avatar_url: member.profile.avatar_url,
          signed_image_url: signedImageUrl,
        },
        rewards: resultObj.rewards,
      },
      201,
      cors,
    );
  } catch (err) {
    if (uploadedPath) {
      await admin.storage.from('post-media').remove([uploadedPath]);
    }
    console.error('create-post unexpected error:', err);
    return jsonResponse({ error: 'INTERNAL_ERROR' }, 500, cors);
  }
});
