// supabase/functions/create-post/index.ts
// サーバー側厳密検証（所属・座標・角度・サイズ・文字数・Lvデコ資格・マジックバイト）＋Private Storage保存＋行ロックRPC

import { handlePreflight, jsonResponse, resolveCorsHeaders } from '../_shared/cors.ts';
import { createAdminClient, requireActiveMember } from '../_shared/auth.ts';
import { GAME_CONFIG } from '../_shared/gameConfig.ts';
import { validateUploadedImage } from '../_shared/fileValidation.ts';
import { emitLiveCelebration, emitLiveLogboardCommentary } from '../_shared/liveEvents.ts';

const VALID_TYPES = new Set(['text', 'image', 'draw']);
const VALID_SIZES = new Set(['sm', 'md', 'lg']);
const VALID_BOARD_MODES = new Set(['normal', 'setlog', 'setlog_reply', 'twitter']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function computeSetlogSlotFromTimestamp(capturedMs: number): {
  setlogDayJst: string;
  setlogSlotHour: number;
  capturedTimeLabel: string;
} {
  const jstObj = new Date(capturedMs + 9 * 3600 * 1000);
  const h = jstObj.getUTCHours();
  const m = jstObj.getUTCMinutes();
  const capturedTimeLabel = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  // 朝4:00リセット日付（JSTから4時間引いた日付を論理日とする）
  const logicalObj = new Date(capturedMs + (9 - 4) * 3600 * 1000);
  const setlogDayJst = logicalObj.toISOString().slice(0, 10);
  const setlogSlotHour = h < 4 ? h + 24 : h; // 4..27
  return { setlogDayJst, setlogSlotHour, capturedTimeLabel };
}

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
    const rawBoardMode = typeof meta.board_mode === 'string' ? meta.board_mode : 'normal';
    if (!VALID_BOARD_MODES.has(rawBoardMode)) {
      return jsonResponse({ error: 'INVALID_BOARD_MODE' }, 400, cors);
    }
    const boardMode = rawBoardMode as 'normal' | 'setlog' | 'setlog_reply' | 'twitter';

    // セットログモード専用の厳密検証（カメラ撮影画像必須・シャッター時刻基準の時間枠確定・過去枠遡り禁止・1枠1人1回制限）
    let setlogInfo: {
      setlogDayJst: string;
      setlogSlotHour: number;
      capturedTimeLabel: string;
      capturedAtIso: string;
    } | null = null;

    if (boardMode === 'setlog') {
      if (postType !== 'image' || !file) {
        return jsonResponse({ error: 'SETLOG_CAMERA_IMAGE_REQUIRED' }, 400, cors);
      }
      // セットログはカメラ撮影静止画（WebP/JPEG/PNG）のみ（GIFアルバム画像等を拒否）
      if (file.type === 'image/gif') {
        return jsonResponse({ error: 'SETLOG_CAMERA_ONLY' }, 400, cors);
      }

      const rawCapturedAt = typeof meta.captured_at === 'string' ? meta.captured_at : '';
      const capturedMs = rawCapturedAt ? Date.parse(rawCapturedAt) : NaN;
      const nowMs = Date.now();
      // 時計誤差 +60秒以内、撮影から手動配置確定までの猶予 20分以内のみ許可（過去時間帯への遡り偽装を防止しつつ時間またぎを保護）
      if (
        !Number.isFinite(capturedMs) ||
        capturedMs > nowMs + 60_000 ||
        capturedMs < nowMs - 20 * 60_000
      ) {
        return jsonResponse({ error: 'SETLOG_PAST_SLOT_FORBIDDEN' }, 400, cors);
      }

      const slot = computeSetlogSlotFromTimestamp(capturedMs);
      const { data: dupSlot } = await admin
        .from('posts')
        .select('id')
        .eq('user_id', member.profile.user_id)
        .eq('meta->>board_mode', 'setlog')
        .eq('meta->>setlog_day_jst', slot.setlogDayJst)
        .eq('meta->>setlog_slot_hour', String(slot.setlogSlotHour))
        .limit(1)
        .maybeSingle();

      if (dupSlot) {
        return jsonResponse({ error: 'SETLOG_SLOT_ALREADY_POSTED' }, 409, cors);
      }

      setlogInfo = {
        ...slot,
        capturedAtIso: new Date(capturedMs).toISOString(),
      };
    }

    // セットログリプライ専用の検証（通常ボードへ付箋として手動配置＋対象枠・写真カードとの紐付け）
    let setlogReplyInfo: {
      setlogTargetUserId: string;
      setlogDayJst: string;
      setlogSlotHour: number;
      replyToPostId?: string;
      replyToAuthor: string;
    } | null = null;

    if (boardMode === 'setlog_reply') {
      if (postType !== 'text') {
        return jsonResponse({ error: 'SETLOG_REPLY_TEXT_ONLY' }, 400, cors);
      }
      const targetUserId = typeof meta.setlog_target_user_id === 'string' ? meta.setlog_target_user_id.trim() : '';
      const dayJst = typeof meta.setlog_day_jst === 'string' ? meta.setlog_day_jst.trim() : '';
      const slotHour = Number(meta.setlog_slot_hour);
      const todaySlot = computeSetlogSlotFromTimestamp(Date.now());

      if (!UUID_RE.test(targetUserId) || !DATE_RE.test(dayJst) || dayJst > todaySlot.setlogDayJst) {
        return jsonResponse({ error: 'INVALID_SETLOG_REPLY_TARGET' }, 400, cors);
      }
      if (!Number.isInteger(slotHour) || slotHour < 4 || slotHour > 27) {
        return jsonResponse({ error: 'INVALID_SLOT_HOUR' }, 400, cors);
      }
      if (dayJst === todaySlot.setlogDayJst && slotHour > todaySlot.setlogSlotHour) {
        return jsonResponse({ error: 'FUTURE_SLOT_FORBIDDEN' }, 400, cors);
      }

      const { data: targetProf } = await admin
        .from('profiles')
        .select('user_id, display_name')
        .eq('user_id', targetUserId)
        .eq('is_guild_member', true)
        .maybeSingle<{ user_id: string; display_name: string }>();

      if (!targetProf) {
        return jsonResponse({ error: 'REPLY_TARGET_NOT_FOUND' }, 404, cors);
      }

      let verifiedReplyPostId: string | undefined;
      if (typeof meta.reply_to_post_id === 'string' && meta.reply_to_post_id.trim()) {
        const targetId = meta.reply_to_post_id.trim();
        if (!UUID_RE.test(targetId)) {
          return jsonResponse({ error: 'INVALID_REPLY_TARGET' }, 400, cors);
        }
        const { data: parentPost } = await admin
          .from('posts')
          .select('id, meta')
          .eq('id', targetId)
          .maybeSingle();
        if (!parentPost) {
          return jsonResponse({ error: 'REPLY_TARGET_NOT_FOUND' }, 404, cors);
        }
        const parentMeta = (parentPost.meta ?? {}) as Record<string, unknown>;
        if (parentMeta.board_mode !== 'setlog') {
          return jsonResponse({ error: 'REPLY_TARGET_MODE_MISMATCH' }, 400, cors);
        }
        verifiedReplyPostId = targetId;
      }

      setlogReplyInfo = {
        setlogTargetUserId: targetUserId,
        setlogDayJst: dayJst,
        setlogSlotHour: slotHour,
        replyToPostId: verifiedReplyPostId,
        replyToAuthor: (targetProf.display_name || 'メンバー').slice(0, 40),
      };
    }

    // Twitterモードのリプライ先検証
    let replyInfo: { replyToPostId: string; replyToAuthor: string } | null = null;
    if (boardMode === 'twitter') {
      if (postType !== 'text' && postType !== 'image') {
        return jsonResponse({ error: 'TWITTER_MODE_INVALID_POST_TYPE' }, 400, cors);
      }
      if (typeof meta.reply_to_post_id === 'string' && meta.reply_to_post_id.trim()) {
        const targetId = meta.reply_to_post_id.trim();
        if (!UUID_RE.test(targetId)) {
          return jsonResponse({ error: 'INVALID_REPLY_TARGET' }, 400, cors);
        }
        const { data: parentPost } = await admin
          .from('posts')
          .select('id, meta, profiles!inner(display_name)')
          .eq('id', targetId)
          .maybeSingle();
        if (!parentPost) {
          return jsonResponse({ error: 'REPLY_TARGET_NOT_FOUND' }, 404, cors);
        }
        const parentMeta = (parentPost.meta ?? {}) as Record<string, unknown>;
        if (parentMeta.board_mode !== 'twitter') {
          return jsonResponse({ error: 'REPLY_TARGET_MODE_MISMATCH' }, 400, cors);
        }
        const parentProf = parentPost.profiles as { display_name?: string } | null;
        replyInfo = {
          replyToPostId: targetId,
          replyToAuthor: (parentProf?.display_name ?? 'メンバー').slice(0, 40),
        };
      }
    }

    // 投稿種別ごとの厳密検証（文字数・Lv解放デコ資格・画像マジックバイト）
    // TwitterモードはYouTube等のURLを含められるよう最大200文字（DB制約 char_length <= 200 に厳密準拠）
    const twitterMaxChars = GAME_CONFIG.limits.twitterMaxChars ?? 200;
    if (postType === 'text') {
      const charCount = countGraphemes(trimmedText);
      const maxChars = boardMode === 'twitter' ? twitterMaxChars : GAME_CONFIG.limits.textMaxChars;
      if (charCount === 0 || charCount > maxChars || trimmedText.length > 200) {
        return jsonResponse({ error: 'INVALID_TEXT_LENGTH' }, 400, cors);
      }
      const sticky = GAME_CONFIG.decorations.sticky.find((d) => d.id === decoId);
      if (!sticky) return jsonResponse({ error: 'INVALID_DECO' }, 400, cors);
      if (userLevel < sticky.requiredLevel) {
        return jsonResponse({ error: 'DECO_LOCKED' }, 403, cors);
      }
    } else if (postType === 'image') {
      const maxImgChars =
        boardMode === 'twitter' ? twitterMaxChars : GAME_CONFIG.limits.captionMaxChars;
      if (countGraphemes(trimmedText) > maxImgChars || trimmedText.length > 200) {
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
      if (boardMode === 'setlog' && checked.format.mime === 'image/gif') {
        return jsonResponse({ error: 'SETLOG_CAMERA_ONLY' }, 400, cors);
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
    if (boardMode !== 'normal') {
      safeMeta.board_mode = boardMode;
    }
    if (setlogInfo) {
      safeMeta.setlog_day_jst = setlogInfo.setlogDayJst;
      safeMeta.setlog_slot_hour = setlogInfo.setlogSlotHour;
      safeMeta.captured_time_label = setlogInfo.capturedTimeLabel;
      safeMeta.captured_at_iso = setlogInfo.capturedAtIso;
    }
    if (setlogReplyInfo) {
      safeMeta.setlog_target_user_id = setlogReplyInfo.setlogTargetUserId;
      safeMeta.setlog_day_jst = setlogReplyInfo.setlogDayJst;
      safeMeta.setlog_slot_hour = setlogReplyInfo.setlogSlotHour;
      safeMeta.reply_to_author = setlogReplyInfo.replyToAuthor;
      if (setlogReplyInfo.replyToPostId) {
        safeMeta.reply_to_post_id = setlogReplyInfo.replyToPostId;
      }
    }
    if (replyInfo) {
      safeMeta.reply_to_post_id = replyInfo.replyToPostId;
      safeMeta.reply_to_author = replyInfo.replyToAuthor;
    }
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
      if (rpcErr.code === '23505' || msg.includes('idx_posts_setlog_unique_slot')) {
        return jsonResponse({ error: 'SETLOG_SLOT_ALREADY_POSTED' }, 409, cors);
      }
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

    // セットログ写真が確定した場合、同枠に残っていた未投稿用zzzメモがあれば自動整理
    if (setlogInfo) {
      await admin
        .from('setlog_slot_memos')
        .delete()
        .eq('user_id', member.profile.user_id)
        .eq('setlog_day_jst', setlogInfo.setlogDayJst)
        .eq('slot_hour', setlogInfo.setlogSlotHour);
    }

    // 梨Live 連動：配信中のログボ操作自動実況 ＆ レベルアップ・連続ログイン・投稿数新記録のお祝い通知
    const actionLabel =
      boardMode === 'setlog'
        ? `📷 【セットログ実況】${member.profile.display_name}さんが ${setlogInfo?.capturedTimeLabel ?? ''} のセットログ写真を撮影してボードに貼りました！`
        : boardMode === 'setlog_reply'
          ? `💬 【セットログ返信実況】${member.profile.display_name}さんが ${setlogReplyInfo?.replyToAuthor ?? 'メンバー'}さんのセットログへの返信をボードに貼りました！`
          : boardMode === 'twitter'
          ? replyInfo
            ? `💬 【Twitterモード実況】${member.profile.display_name}さんが ${replyInfo.replyToAuthor}さんへの返信をボードに貼りました！`
            : `💬 【Twitterモード実況】${member.profile.display_name}さんが新しいつぶやきをボードに貼りました！`
          : postType === 'draw'
            ? `🎨 【ログボ実況】${member.profile.display_name}さんが手書きイラストをボードに貼りました！`
            : postType === 'image'
              ? `🖼️ 【ログボ実況】${member.profile.display_name}さんが写真カードをボードに貼りました！`
              : `📌 【ログボ実況】${member.profile.display_name}さんが付箋をボードに貼りました！`;

    await emitLiveLogboardCommentary(admin, {
      userId: member.profile.user_id,
      authorName: member.profile.display_name,
      authorAvatarUrl: member.profile.avatar_url,
      message: actionLabel,
      meta: { board_mode: boardMode, post_type: postType },
    });

    const rewardsObj = resultObj.rewards ?? {};
    if (rewardsObj.leveled_up === true) {
      await emitLiveCelebration(admin, {
        userId: member.profile.user_id,
        authorName: member.profile.display_name,
        authorAvatarUrl: member.profile.avatar_url,
        message: `🎉 【LEVEL UP!】${member.profile.display_name}さんが 梨LogBoard Lv.${rewardsObj.new_level} にレベルアップしました！`,
        meta: { event: 'logboard_level_up', new_level: rewardsObj.new_level },
      });
    }

    const newStreak = Number(rewardsObj.current_streak ?? 0);
    if (
      rewardsObj.is_first_today === true &&
      newStreak >= 3 &&
      newStreak > Number(member.profile.longest_streak ?? 0)
    ) {
      await emitLiveCelebration(admin, {
        userId: member.profile.user_id,
        authorName: member.profile.display_name,
        authorAvatarUrl: member.profile.avatar_url,
        message: `🔥 【連続ログイン新記録！】${member.profile.display_name}さんが連続ログイン ${newStreak}日 の自己ベストを達成しました！`,
        meta: { event: 'streak_record', streak: newStreak },
      });
    }

    const { count: myPostCount } = await admin
      .from('posts')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', member.profile.user_id);

    const milestones = new Set([1, 10, 25, 50, 100, 200, 300, 500, 1000]);
    if (myPostCount && milestones.has(myPostCount)) {
      await emitLiveCelebration(admin, {
        userId: member.profile.user_id,
        authorName: member.profile.display_name,
        authorAvatarUrl: member.profile.avatar_url,
        message:
          myPostCount === 1
            ? `🎊 【初投稿！】${member.profile.display_name}さんが梨LogBoardに記念すべき最初の1枚を貼りました！`
            : `🏆 【投稿マイルストーン！】${member.profile.display_name}さんが通算 ${myPostCount}回目のボード投稿を達成しました！`,
        meta: { event: 'post_milestone', count: myPostCount },
      });
    }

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
