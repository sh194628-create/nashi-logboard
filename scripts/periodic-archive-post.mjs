// scripts/periodic-archive-post.mjs
// 週2回定期実行: 1200x1200正方形ボードPNG合成 → Private Storage保存 → archives登録 → Discord Webhook直接添付＋サイトURL投稿

import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';

const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const DISCORD_WEBHOOK_URL = (process.env.DISCORD_WEBHOOK_URL || '').trim();
const PUBLIC_SITE_URL = (process.env.PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !DISCORD_WEBHOOK_URL || !PUBLIC_SITE_URL) {
  console.error('必須環境変数（SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DISCORD_WEBHOOK_URL, PUBLIC_SITE_URL）が不足しています。');
  process.exit(1);
}

const gameConfig = JSON.parse(fs.readFileSync('shared/game-config.json', 'utf8'));

// 日本語フォントを登録（GitHub Actions Ubuntu の fonts-noto-cjk を自動検出）
const FONT_CANDIDATES = [
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/truetype/noto/NotoSansJP-Bold.ttf',
  'C:\\Windows\\Fonts\\meiryo.ttc',
];
let fontFamily = 'sans-serif';
for (const fp of FONT_CANDIDATES) {
  if (fs.existsSync(fp)) {
    try {
      GlobalFonts.registerFromPath(fp, 'NashiSansJP');
      fontFamily = 'NashiSansJP';
      break;
    } catch (fontErr) {
      console.warn(`フォント登録スキップ (${fp}):`, fontErr);
    }
  }
}

// 絵文字フォントも登録（定期投稿PNGで絵文字が文字化けしないようにする）
const EMOJI_FONT_CANDIDATES = [
  '/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf',
  'C:\\Windows\\Fonts\\seguiemj.ttf',
];
let emojiFontSpec = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"';
for (const efp of EMOJI_FONT_CANDIDATES) {
  if (fs.existsSync(efp)) {
    try {
      GlobalFonts.registerFromPath(efp, 'NashiEmoji');
      emojiFontSpec = `"NashiEmoji", ${emojiFontSpec}`;
      break;
    } catch {
      // ignore
    }
  }
}
const canvasFontStack = `"${fontFamily}", ${emojiFontSpec}, sans-serif`;

function getJstDateString(d = new Date()) {
  const jst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  return jst.toISOString().slice(0, 10);
}

function wrapJapaneseText(ctx, text, maxWidth) {
  const lines = [];
  for (const para of String(text || '').split('\n')) {
    let line = '';
    for (const ch of [...para]) {
      const test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = ch;
      } else {
        line = test;
      }
    }
    lines.push(line);
  }
  return lines;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

async function compositeBoardPng(supabase, posts) {
  const SIZE = gameConfig.limits.canvasSize; // 1200
  const canvas = createCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d');

  // ベース背景（ナチュラルベージュ＋ドットグリッド）
  const bgGrad = ctx.createLinearGradient(0, 0, SIZE, SIZE);
  bgGrad.addColorStop(0, '#F6EFE2');
  bgGrad.addColorStop(1, '#FBF7EE');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, SIZE, SIZE);

  ctx.fillStyle = 'rgba(199, 177, 142, 0.42)';
  for (let y = 16; y < SIZE; y += 32) {
    for (let x = 16; x < SIZE; x += 32) {
      ctx.beginPath();
      ctx.arc(x, y, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 画像が増えた際も高速に合成できるよう、必要なメディアを最大8並列で事前取得してキャッシュする
  const imageCache = new Map();
  const mediaPosts = posts.filter(
    (p) => (p.post_type === 'image' || p.post_type === 'draw') && p.image_path,
  );
  const CONCURRENCY = 8;
  for (let i = 0; i < mediaPosts.length; i += CONCURRENCY) {
    const batch = mediaPosts.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async (p) => {
        try {
          const { data: blob, error } = await supabase.storage
            .from('post-media')
            .download(p.image_path);
          if (!error && blob) {
            const buf = Buffer.from(await blob.arrayBuffer());
            const img = await loadImage(buf);
            imageCache.set(p.image_path, img);
          }
        } catch (dlErr) {
          console.warn(`画像事前取得スキップ (${p.image_path}):`, dlErr);
        }
      }),
    );
  }

  for (const post of posts) {
    ctx.save();
    try {
      ctx.translate(Number(post.pos_x), Number(post.pos_y));
      ctx.rotate((Number(post.rotation || 0) * Math.PI) / 180);

      if (post.post_type === 'text') {
        const spec = gameConfig.sizeSpecs.text[post.size_tier] || gameConfig.sizeSpecs.text.md;
        const deco =
          gameConfig.decorations.sticky.find((d) => d.id === post.deco_id) ||
          gameConfig.decorations.sticky[0];

        ctx.font = `700 ${spec.fontSize}px ${canvasFontStack}`;
        const contentMaxW = spec.maxWidth - spec.padding * 2;
        const lines = wrapJapaneseText(ctx, post.body_text, contentMaxW);
        const lineH = Math.round(spec.fontSize * 1.45);
        const measuredW = Math.min(
          contentMaxW,
          Math.max(Math.round(spec.maxWidth * 0.45), ...lines.map((l) => ctx.measureText(l).width)),
        );
        const boxW = measuredW + spec.padding * 2;
        const boxH = lines.length * lineH + spec.padding * 2;

        ctx.shadowColor = 'rgba(45, 40, 32, 0.16)';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 6;
        drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 14);
        ctx.fillStyle = deco.bg;
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.lineWidth = 3;
        ctx.strokeStyle = deco.border;
        ctx.stroke();

        ctx.fillStyle = deco.text;
        ctx.textBaseline = 'top';
        lines.forEach((line, i) => {
          ctx.fillText(line, -boxW / 2 + spec.padding, -boxH / 2 + spec.padding + i * lineH);
        });
      } else if ((post.post_type === 'image' || post.post_type === 'draw') && post.image_path) {
        const img = imageCache.get(post.image_path);
        if (img) {
          const spec = gameConfig.sizeSpecs.media[post.size_tier] || gameConfig.sizeSpecs.media.md;
          const cardW = spec.width;
          const isDraw = post.post_type === 'draw';

          if (isDraw) {
            const drawW = cardW;
            const drawH = Math.round((img.height / Math.max(1, img.width)) * drawW);
            const paperBg = post.deco_id === 'paper' || Boolean(post.meta?.paperBg);
            if (paperBg) {
              const pad = 10;
              drawRoundedRect(ctx, -drawW / 2 - pad, -drawH / 2 - pad, drawW + pad * 2, drawH + pad * 2, 12);
              ctx.fillStyle = '#FFFDF5';
              ctx.fill();
              ctx.lineWidth = 3;
              ctx.strokeStyle = '#E5D8BF';
              ctx.stroke();
            }
            ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
          } else {
            // ブラウザの .photo-card（width: spec.width, box-sizing: border-box）と完全一致させる
            const frame =
              gameConfig.decorations.frame.find((f) => f.id === post.deco_id) ||
              gameConfig.decorations.frame[0];
            const caption = String(post.body_text || '').trim();
            const pad = frame.captionMode === 'inside' ? 14 : 10;
            const innerW = cardW - pad * 2;
            const imgH = Math.round((img.height / Math.max(1, img.width)) * innerW);

            ctx.font = `700 18px ${canvasFontStack}`;
            const lineH = 24;
            const capTextMaxW = frame.captionMode === 'inside' ? innerW - 8 : innerW - 24;
            const capLines = caption ? wrapJapaneseText(ctx, caption, capTextMaxW) : [];

            let extraBottom = pad;
            let attachedBoxH = 0;
            if (frame.captionMode === 'inside') {
              extraBottom = capLines.length > 0 ? 12 + capLines.length * lineH + 18 : 44;
            } else if (capLines.length > 0) {
              attachedBoxH = capLines.length * lineH + 16;
              extraBottom = 8 + attachedBoxH + pad;
            }

            const cardH = pad + imgH + extraBottom;

            ctx.shadowColor = 'rgba(45, 40, 32, 0.18)';
            ctx.shadowBlur = 20;
            ctx.shadowOffsetY = 8;
            drawRoundedRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 10);
            ctx.fillStyle = frame.frameBg || (frame.id === 'gold' ? '#FBF0CB' : '#FFFFFF');
            ctx.fill();
            ctx.shadowColor = 'transparent';
            ctx.lineWidth = frame.id === 'gold' ? 4 : 3;
            ctx.strokeStyle =
              frame.frameBorder ||
              (frame.id === 'gold'
                ? '#C8A24A'
                : frame.id === 'tape_green' || frame.id === 'tape_double'
                  ? '#C4E6B4'
                  : '#DCCAB0');
            ctx.stroke();

            ctx.drawImage(img, -innerW / 2, -cardH / 2 + pad, innerW, imgH);

            // マステ装飾
            if (frame.id === 'tape_green') {
              ctx.fillStyle = 'rgba(133, 200, 80, 0.72)';
              ctx.fillRect(-48, -cardH / 2 - 14, 96, 26);
            } else if (frame.id === 'tape_double') {
              ctx.fillStyle = 'rgba(93, 166, 62, 0.76)';
              ctx.fillRect(-cardW / 2 + 8, -cardH / 2 - 12, 68, 22);
              ctx.fillRect(cardW / 2 - 76, -cardH / 2 - 12, 68, 22);
            } else if (frame.tapeColor) {
              ctx.fillStyle = frame.tapeColor;
              ctx.fillRect(-44, -cardH / 2 - 12, 88, 22);
            }

            // キャプション描画（枠内下部余白 or 画像直下ベージュ欄一体表示）
            if (capLines.length > 0) {
              ctx.textBaseline = 'top';
              if (frame.captionMode === 'inside') {
                const isDarkFrame =
                  frame.frameBg && (frame.frameBg.startsWith('#1') || frame.frameBg.startsWith('#0'));
                ctx.fillStyle = isDarkFrame ? '#F3F4F6' : '#494034';
                ctx.textAlign = 'center';
                capLines.forEach((line, idx) => {
                  ctx.fillText(line, 0, -cardH / 2 + pad + imgH + 12 + idx * lineH);
                });
                ctx.textAlign = 'left';
              } else {
                const boxX = -innerW / 2;
                const boxY = -cardH / 2 + pad + imgH + 8;
                drawRoundedRect(ctx, boxX, boxY, innerW, attachedBoxH, 8);
                ctx.fillStyle = '#F6EFE2';
                ctx.fill();
                ctx.lineWidth = 2;
                ctx.strokeStyle = '#DCCAB0';
                ctx.stroke();
                ctx.fillStyle = '#494034';
                capLines.forEach((line, idx) => {
                  ctx.fillText(line, boxX + 12, boxY + 8 + idx * lineH);
                });
              }
            }
          }
        }
      }
    } catch (itemErr) {
      console.warn(`投稿 ${post.id} の描画をスキップしました:`, itemErr);
    }
    ctx.restore();
  }

  return {
    webpBuffer: canvas.toBuffer('image/webp', 84),
    pngBuffer: canvas.toBuffer('image/png'),
  };
}

// 最新400件より下に完全に埋もれた古い投稿の重い画像ファイルのみを Storage から整理する
// （※ posts 行自体や累計投稿数・獲得XPは一切削除せず、アーカイブ保存完了後にのみ実行）
async function cleanupBuriedPostMedia(supabase, oldestVisibleZIndex) {
  if (!Number.isFinite(oldestVisibleZIndex)) return 0;

  const { data: buriedPosts, error } = await supabase
    .from('posts')
    .select('id, image_path, meta')
    .lt('z_index', oldestVisibleZIndex)
    .not('image_path', 'is', null)
    .order('z_index', { ascending: true })
    .limit(100);

  if (error || !buriedPosts || buriedPosts.length === 0) {
    return 0;
  }

  const pathsToRemove = buriedPosts
    .map((p) => p.image_path)
    .filter((p) => typeof p === 'string' && p.length > 0);

  if (pathsToRemove.length > 0) {
    const { error: rmErr } = await supabase.storage
      .from('post-media')
      .remove(pathsToRemove);

    if (rmErr) {
      console.warn('古い画像のStorage整理をスキップしました:', rmErr.message);
      return 0;
    }
  }

  const cleanedAt = new Date().toISOString();
  await Promise.all(
    buriedPosts.map((p) => {
      const nextMeta = {
        ...(p.meta && typeof p.meta === 'object' ? p.meta : {}),
        media_archived_at: cleanedAt,
      };
      return supabase
        .from('posts')
        .update({ image_path: null, meta: nextMeta })
        .eq('id', p.id);
    }),
  );

  return pathsToRemove.length;
}

async function main() {
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const jstDate = getJstDateString();

  // 自動スケジュール実行時のみ、すでに本日分のアーカイブが存在する場合は二重投稿を防止して正常終了する
  // （手動 workflow_dispatch 実行時は任意のタイミングで再実行・テストできるようそのまま通す）
  if (process.env.GITHUB_EVENT_NAME === 'schedule') {
    const { data: existingToday, error: existErr } = await supabase
      .from('archives')
      .select('id')
      .eq('snapshot_date_jst', jstDate)
      .limit(1);

    if (!existErr && existingToday && existingToday.length > 0) {
      console.log(`本日 (${jstDate}) の定期スナップショットはすでに保存・投稿済みのためスキップします。`);
      return;
    }
  }

  const KEEP_VISIBLE_POSTS = 400;
  const { data: recentDesc, count: totalPostCount, error } = await supabase
    .from('posts')
    .select('id, post_type, body_text, image_path, size_tier, pos_x, pos_y, rotation, deco_id, z_index, meta', {
      count: 'exact',
    })
    .order('z_index', { ascending: false })
    .limit(KEEP_VISIBLE_POSTS);

  if (error) {
    throw new Error(`投稿データの取得に失敗しました: ${error.message}`);
  }

  const posts = (recentDesc || []).reverse();
  const stamp = Date.now();
  const { webpBuffer, pngBuffer } = await compositeBoardPng(supabase, posts);

  // 1. Private Storage (board-archives) へ軽量な WebP 形式で保存（PNG比 約1/4の容量）
  const storagePath = `snapshots/${jstDate}-${stamp}.webp`;
  const { error: uploadErr } = await supabase.storage
    .from('board-archives')
    .upload(storagePath, webpBuffer, {
      contentType: 'image/webp',
      upsert: false,
    });

  if (uploadErr) {
    throw new Error(`アーカイブ画像の保存に失敗しました: ${uploadErr.message}`);
  }

  // 2. archives テーブルへ記録
  const postCount = totalPostCount ?? posts.length;
  const { error: dbErr } = await supabase.from('archives').insert({
    snapshot_date_jst: jstDate,
    storage_path: storagePath,
    post_count: postCount,
    caption: '定期スナップショット',
  });

  if (dbErr) {
    throw new Error(`archives テーブルへの登録に失敗しました: ${dbErr.message}`);
  }

  // 2.5 アーカイブ保存完了後、最新400件より下に埋もれた古い画像バイナリを安全に自動整理
  if (posts.length >= KEEP_VISIBLE_POSTS) {
    const oldestVisibleZ = Number(posts[0].z_index);
    const cleanedCount = await cleanupBuriedPostMedia(supabase, oldestVisibleZ);
    if (cleanedCount > 0) {
      console.log(`埋もれた古い画像ファイルを ${cleanedCount} 件整理しました`);
    }
  }

  // 3. Discord Webhook へ multipart/form-data で画像直接添付＋リンクボタン付き投稿（公開URL化しない）
  // 初期表示ページ設定に関わらず定期便からは確実に梨LogBoard本体が開くよう ?app=logboard を明示指定
  const logboardDirectUrl = `${PUBLIC_SITE_URL}/?app=logboard`;
  const logoPublicUrl = `${PUBLIC_SITE_URL}/assets/Gemini_Generated_Image.jpeg`;
  const filename = `nashi-logboard-${jstDate}.png`;

  const baseEmbed = {
    title: `梨LogBoard スナップショット（${jstDate}）`,
    url: logboardDirectUrl,
    description: `累計投稿数: **${postCount}件**\nみんなも日常のひとこと・写真・手書きを気軽に貼ってみよう！`,
    color: 0x2e723c,
    thumbnail: { url: logoPublicUrl },
    image: { url: `attachment://${filename}` },
    footer: {
      text: `梨LogBoard v${gameConfig.appVersion} by 梨Inc.`,
      icon_url: logoPublicUrl,
    },
    timestamp: new Date().toISOString(),
  };

  // Discord の Link Button (style: 5) は右端に自動で「↗」アイコンが付与される
  const payloadWithButton = {
    username: '梨LogBoard 定期便',
    avatar_url: logoPublicUrl,
    content: '現在の梨LogBoardをお届けします！下のボタンからすぐにボードを開けます👇',
    embeds: [baseEmbed],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 5,
            label: '梨LogBoard を開く',
            emoji: { name: '🍐' },
            url: logboardDirectUrl,
          },
        ],
      },
    ],
  };

  const webhookWithCompUrl = new URL(DISCORD_WEBHOOK_URL);
  webhookWithCompUrl.searchParams.set('with_components', 'true');

  const buildForm = (payload) => {
    const f = new FormData();
    f.append('payload_json', JSON.stringify(payload));
    f.append('files[0]', new Blob([pngBuffer], { type: 'image/png' }), filename);
    return f;
  };

  let webhookRes = await fetch(webhookWithCompUrl.toString(), {
    method: 'POST',
    body: buildForm(payloadWithButton),
  });

  // 万一 Webhook 種別や将来の仕様変更で components が拒否された場合は通常URL付き投稿へ安全にフォールバック
  if (!webhookRes.ok) {
    console.warn(`ボタン付き投稿が拒否されたため通常リンク形式で再送します (${webhookRes.status})`);
    const fallbackPayload = {
      username: '梨LogBoard 定期便',
      avatar_url: logoPublicUrl,
      content: `現在の梨LogBoardをお届けします！\n🍐 梨LogBoard を開く → ${logboardDirectUrl}`,
      embeds: [baseEmbed],
    };
    webhookRes = await fetch(DISCORD_WEBHOOK_URL, {
      method: 'POST',
      body: buildForm(fallbackPayload),
    });
  }

  if (!webhookRes.ok) {
    const errText = await webhookRes.text();
    throw new Error(`Discord Webhook 投稿に失敗しました (${webhookRes.status}): ${errText}`);
  }

  console.log(`定期アーカイブ保存＆Discord投稿完了: ${storagePath} (${postCount}件)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
