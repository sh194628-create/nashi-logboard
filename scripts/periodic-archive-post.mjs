// scripts/periodic-archive-post.mjs
// 毎日定期実行: 1200x1200正方形ボード合成（バンドル同一Webフォント Noto Sans JP / border-box / 禁則処理 / 行高と100%一致）
// → Private Storage保存(WebP) → archives登録 → 古い埋没画像の自動整理 → Discord Bot直接画像添付＋リンクボタン投稿

import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';

const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
// 万一 Secret に "Bot " 接頭辞込みで登録されていても安全に正規化する
const DISCORD_BOT_TOKEN = (process.env.DISCORD_BOT_TOKEN || '').trim().replace(/^Bot\s+/i, '');
const DISCORD_CHANNEL_ID = (process.env.DISCORD_CHANNEL_ID || '').trim();
const DISCORD_WEBHOOK_URL = (process.env.DISCORD_WEBHOOK_URL || '').trim();
const PUBLIC_SITE_URL = (process.env.PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');

const DISCORD_USER_AGENT = 'DiscordBot (https://github.com/sh194628-create/nashi-logboard, 1.0)';
const MAX_DISCORD_PNG_BYTES = 8 * 1024 * 1024; // 8MB 超時は自動で軽量WebP添付へフォールバック

const hasBotConfig = Boolean(DISCORD_BOT_TOKEN && DISCORD_CHANNEL_ID);
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !PUBLIC_SITE_URL || (!hasBotConfig && !DISCORD_WEBHOOK_URL)) {
  console.error(
    '必須環境変数（SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, PUBLIC_SITE_URL, および DISCORD_BOT_TOKEN + DISCORD_CHANNEL_ID）が不足しています。',
  );
  process.exit(1);
}

const gameConfig = JSON.parse(fs.readFileSync('shared/game-config.json', 'utf8'));

// Web画面と完全に同一のプロジェクト内バンドルフォント（Noto Sans JP Bold）を最優先で登録
const BUNDLED_NOTO_BOLD = path.resolve(
  'node_modules/@expo-google-fonts/noto-sans-jp/700Bold/NotoSansJP_700Bold.ttf',
);
const FONT_CANDIDATES = [
  BUNDLED_NOTO_BOLD,
  '/usr/share/fonts/truetype/noto/NotoSansJP-Bold.ttf',
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',
  'C:\\Windows\\Fonts\\YuGothB.ttc',
];
let fontFamily = 'sans-serif';
for (const fp of FONT_CANDIDATES) {
  if (fs.existsSync(fp)) {
    try {
      GlobalFonts.registerFromPath(fp, 'Noto Sans JP');
      fontFamily = 'Noto Sans JP';
      console.log(`[font] バンドルWebフォント登録完了: ${fp}`);
      break;
    } catch (fontErr) {
      console.warn(`フォント登録スキップ (${fp}):`, fontErr);
    }
  }
}

// 絵文字フォントも登録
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

const graphemeSegmenter = new Intl.Segmenter('ja', { granularity: 'grapheme' });

// ブラウザ（Chromium / WebKit）の日本語禁則処理セット
const NO_LINE_START = new Set([
  ...'、。，．・：；！？!?‼⁇⁉ー〜～…‥）」』】〕〉》｝］"\'’”ゝゞ々ァィゥェォッャュョヮヵヶぁぃぅぇぉっゃゅょゎ',
]);
const NO_LINE_END = new Set([...'（「『【〔〈《｛［“‘']);
const ASCII_WORD_CHAR_RE = /^[A-Za-z0-9_@/:.%#?&+=-]$/;

function getJstDateString(d = new Date()) {
  const jst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  return jst.toISOString().slice(0, 10);
}

function splitGraphemes(str) {
  const out = [];
  for (const seg of graphemeSegmenter.segment(String(str || ''))) {
    out.push(seg.segment);
  }
  return out;
}

/**
 * ブラウザの CSS (white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere;) と同じく
 * 1) 英数字の単語まとまり保持、2) 日本語の行頭・行末禁則処理、3) 単一長大トークンの文字単位折り返し を行う
 */
function tokenizeForBrowserWrap(paragraph) {
  const graphemes = splitGraphemes(paragraph);
  if (graphemes.length === 0) return [];

  // Step 1: 連続する半角英数字・記号は1つの単語にまとめる
  const rawUnits = [];
  for (const g of graphemes) {
    if (
      ASCII_WORD_CHAR_RE.test(g) &&
      rawUnits.length > 0 &&
      ASCII_WORD_CHAR_RE.test(rawUnits[rawUnits.length - 1][0])
    ) {
      rawUnits[rawUnits.length - 1] += g;
    } else {
      rawUnits.push(g);
    }
  }

  // Step 2: 行末禁則（開き括弧など）を次の文字へ結合
  const forwardBound = [];
  let pendingPrefix = '';
  for (const u of rawUnits) {
    if (u.length === 1 && NO_LINE_END.has(u)) {
      pendingPrefix += u;
    } else {
      forwardBound.push(pendingPrefix + u);
      pendingPrefix = '';
    }
  }
  if (pendingPrefix) {
    if (forwardBound.length > 0) {
      forwardBound[forwardBound.length - 1] += pendingPrefix;
    } else {
      forwardBound.push(pendingPrefix);
    }
  }

  // Step 3: 行頭禁則（句読点・！・？・ー・促音拗音・閉じ括弧など）を前のトークンへ結合
  const tokens = [];
  for (const u of forwardBound) {
    const firstChar = splitGraphemes(u)[0] || '';
    if (tokens.length > 0 && NO_LINE_START.has(firstChar) && !/^\s+$/.test(tokens[tokens.length - 1])) {
      tokens[tokens.length - 1] += u;
    } else {
      tokens.push(u);
    }
  }

  return tokens;
}

function wrapBrowserLikeText(ctx, text, maxWidth) {
  const paragraphs = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const lines = [];
  // サブピクセル丸め誤差（0.25px程度）でブラウザより早く折り返さないための微小許容値
  const limitW = maxWidth + 0.35;

  const pushOversizedTokenByGrapheme = (token, initialLine = '') => {
    let cur = initialLine;
    for (const g of splitGraphemes(token)) {
      const test = cur + g;
      if (cur && ctx.measureText(test).width > limitW) {
        lines.push(cur);
        cur = g;
      } else {
        cur = test;
      }
    }
    return cur;
  };

  let wrappedAnyLine = false;

  for (const para of paragraphs) {
    const tokens = tokenizeForBrowserWrap(para);
    if (tokens.length === 0) {
      lines.push('');
      continue;
    }

    let line = '';
    for (const token of tokens) {
      if (!line) {
        if (ctx.measureText(token).width <= limitW) {
          line = token;
        } else {
          wrappedAnyLine = true;
          line = pushOversizedTokenByGrapheme(token, '');
        }
        continue;
      }

      const candidate = line + token;
      if (ctx.measureText(candidate).width <= limitW) {
        line = candidate;
      } else {
        wrappedAnyLine = true;
        lines.push(line);
        const trimmedNext = token.replace(/^ /, '');
        if (!trimmedNext) {
          line = '';
        } else if (ctx.measureText(trimmedNext).width <= limitW) {
          line = trimmedNext;
        } else {
          line = pushOversizedTokenByGrapheme(trimmedNext, '');
        }
      }
    }
    lines.push(line);
  }

  return { lines, wrappedAnyLine };
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawStickyPatternOverlay(ctx, x, y, w, h, r, pattern) {
  if (!pattern || pattern === 'none') return;
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, r);
  ctx.clip();

  if (pattern === 'grid') {
    ctx.strokeStyle = 'rgba(60, 100, 150, 0.12)';
    ctx.lineWidth = 1;
    for (let gx = x; gx <= x + w; gx += 18) {
      ctx.beginPath();
      ctx.moveTo(gx, y);
      ctx.lineTo(gx, y + h);
      ctx.stroke();
    }
    for (let gy = y; gy <= y + h; gy += 18) {
      ctx.beginPath();
      ctx.moveTo(x, gy);
      ctx.lineTo(x + w, gy);
      ctx.stroke();
    }
  } else if (pattern === 'lined') {
    ctx.strokeStyle = 'rgba(120, 100, 80, 0.20)';
    ctx.lineWidth = 1;
    for (let gy = y + 28; gy < y + h; gy += 28) {
      ctx.beginPath();
      ctx.moveTo(x, gy);
      ctx.lineTo(x + w, gy);
      ctx.stroke();
    }
  } else if (pattern === 'dots' || pattern === 'goldleaf') {
    ctx.fillStyle =
      pattern === 'goldleaf' ? 'rgba(218, 165, 32, 0.28)' : 'rgba(140, 80, 110, 0.18)';
    const step = pattern === 'goldleaf' ? 20 : 14;
    for (let gy = y + 8; gy < y + h; gy += step) {
      for (let gx = x + 8; gx < x + w; gx += step) {
        ctx.beginPath();
        ctx.arc(gx, gy, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (pattern === 'stars') {
    ctx.fillStyle = 'rgba(255, 255, 220, 0.48)';
    for (let gy = y + 10; gy < y + h; gy += 24) {
      for (let gx = x + 10; gx < x + w; gx += 24) {
        ctx.beginPath();
        ctx.arc(gx, gy, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (pattern === 'kraft') {
    ctx.fillStyle = 'rgba(90, 60, 30, 0.10)';
    for (let gy = y + 6; gy < y + h; gy += 12) {
      for (let gx = x + 6; gx < x + w; gx += 12) {
        ctx.beginPath();
        ctx.arc(gx, gy, 1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (pattern === 'chalk') {
    ctx.strokeStyle = '#8B693E';
    ctx.lineWidth = 6;
    drawRoundedRect(ctx, x, y, w, h, r);
    ctx.stroke();
  } else if (pattern === 'holo') {
    const holoGrad = ctx.createLinearGradient(x, y, x + w, y + h);
    holoGrad.addColorStop(0, 'rgba(255, 210, 245, 0.45)');
    holoGrad.addColorStop(0.5, 'rgba(210, 240, 255, 0.45)');
    holoGrad.addColorStop(1, 'rgba(230, 255, 210, 0.45)');
    ctx.fillStyle = holoGrad;
    ctx.fillRect(x, y, w, h);
  }

  ctx.restore();
}

function drawModePillBadge(ctx, x, y, height, padX, fontSize, bg, borderColor, textColor, label) {
  ctx.save();
  ctx.font = `700 ${fontSize}px ${canvasFontStack}`;
  const textW = ctx.measureText(label).width;
  const pillW = Math.ceil(textW) + padX * 2 + 4;
  const radius = height / 2;
  drawRoundedRect(ctx, x, y, pillW, height, radius);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = borderColor;
  drawRoundedRect(ctx, x + 1, y + 1, pillW - 2, height - 2, radius - 1);
  ctx.stroke();
  ctx.fillStyle = textColor;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + padX + 2, y + height / 2);
  ctx.restore();
}

async function compositeBoardPng(supabase, posts) {
  const SIZE = gameConfig.limits.canvasSize; // 1200
  const canvas = createCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d');

  // ベース背景（.board-canvas の CSS と完全一致）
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

  // 画像・手書きメディアを最大8並列で事前取得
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

        const borderW = 3; // .sticky-card { border-width: 3px; box-sizing: border-box; }
        ctx.font = `700 ${spec.fontSize}px ${canvasFontStack}`;

        // 重要: border-box のため、テキスト領域最大幅は maxWidth - padding*2 - borderW*2
        const contentMaxW = spec.maxWidth - spec.padding * 2 - borderW * 2;
        const { lines, wrappedAnyLine } = wrapBrowserLikeText(ctx, post.body_text, contentMaxW);

        // 浮動小数の行高（CSS line-height: 1.45 と完全一致）
        const lineH = spec.fontSize * 1.45;
        const maxLineW = Math.max(0, ...lines.map((l) => ctx.measureText(l).width));
        const minOuterW = Math.round(spec.maxWidth * 0.55); // BoardItemRenderer.ts の minWidth と完全一致

        const boxW = wrappedAnyLine
          ? spec.maxWidth
          : Math.min(
              spec.maxWidth,
              Math.max(minOuterW, Math.ceil(maxLineW) + spec.padding * 2 + borderW * 2),
            );
        const boxH = lines.length * lineH + spec.padding * 2 + borderW * 2;

        // 外枠と影の描画（border-box に合わせて枠線を内側へ収める）
        ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
        ctx.shadowBlur = 22;
        ctx.shadowOffsetY = 8;
        drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 14);
        ctx.fillStyle = deco.bg;
        ctx.fill();
        ctx.shadowColor = 'transparent';

        drawStickyPatternOverlay(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 14, deco.pattern);

        ctx.lineWidth = borderW;
        ctx.strokeStyle = deco.border;
        drawRoundedRect(
          ctx,
          -boxW / 2 + borderW / 2,
          -boxH / 2 + borderW / 2,
          boxW - borderW,
          boxH - borderW,
          14 - borderW / 2,
        );
        ctx.stroke();

        // テキスト描画（CSSの half-leading に合わせて各行ボックス中央に配置）
        ctx.fillStyle = deco.text;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const textStartX = -boxW / 2 + borderW + spec.padding;
        const textStartY = -boxH / 2 + borderW + spec.padding;
        lines.forEach((line, i) => {
          ctx.fillText(line, textStartX, textStartY + i * lineH + lineH / 2);
        });

        // Twitterモード返信先ピルバッジ（Webの .twitter-reply-badge と同一座標）
        const replyToAuthor =
          typeof post.meta?.reply_to_author === 'string' ? post.meta.reply_to_author.trim() : '';
        if (replyToAuthor) {
          const shortAuthor = splitGraphemes(replyToAuthor).slice(0, 12).join('');
          drawModePillBadge(
            ctx,
            -boxW / 2 + 12,
            -boxH / 2 - 12,
            22,
            8,
            12,
            '#1B4D2E',
            '#85C850',
            '#FBF7EE',
            `↩ ${shortAuthor}`,
          );
        }
      } else if ((post.post_type === 'image' || post.post_type === 'draw') && post.image_path) {
        const img = imageCache.get(post.image_path);
        if (img) {
          const spec = gameConfig.sizeSpecs.media[post.size_tier] || gameConfig.sizeSpecs.media.md;
          const cardW = spec.width;
          const isDraw = post.post_type === 'draw';

          if (isDraw) {
            const paperBg = post.deco_id === 'paper' || Boolean(post.meta?.paperBg);
            if (paperBg) {
              // .draw-card.draw-paper { width: spec.width; box-sizing: border-box; border: 3px; padding: 10px; }
              const borderW = 3;
              const pad = 10;
              const innerW = cardW - (borderW + pad) * 2;
              const innerH = (img.height / Math.max(1, img.width)) * innerW;
              const cardH = innerH + (borderW + pad) * 2;

              ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
              ctx.shadowBlur = 22;
              ctx.shadowOffsetY = 8;
              drawRoundedRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 12);
              ctx.fillStyle = '#FFFDF5';
              ctx.fill();
              ctx.shadowColor = 'transparent';

              ctx.lineWidth = borderW;
              ctx.strokeStyle = '#E5D8BF';
              drawRoundedRect(
                ctx,
                -cardW / 2 + borderW / 2,
                -cardH / 2 + borderW / 2,
                cardW - borderW,
                cardH - borderW,
                12 - borderW / 2,
              );
              ctx.stroke();

              ctx.drawImage(img, -innerW / 2, -innerH / 2, innerW, innerH);
            } else {
              const drawW = cardW;
              const drawH = (img.height / Math.max(1, img.width)) * drawW;
              ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
            }
          } else {
            // ブラウザの .photo-card（width: spec.width, box-sizing: border-box）とピクセル単位で一致させる
            const frame =
              gameConfig.decorations.frame.find((f) => f.id === post.deco_id) ||
              gameConfig.decorations.frame[0];
            const caption = String(post.body_text || '').trim();
            const isCustomRewardFrame = Boolean(frame.frameBg);

            let borderW = 3;
            let padX = 10;
            let padTop = 10;
            let padBottom = 10;

            if (isCustomRewardFrame) {
              borderW = 3;
              padX = frame.captionMode === 'inside' ? 10 : 8;
              padTop = padX;
              padBottom = frame.captionMode === 'inside' ? 14 : 8;
            } else if (frame.id === 'cheki') {
              borderW = 2;
              padX = 14;
              padTop = 14;
              padBottom = caption ? 18 : 44;
            } else if (frame.id === 'gold') {
              borderW = 4;
              padX = 14;
              padTop = 14;
              padBottom = caption ? 18 : 46;
            }

            const innerW = cardW - (borderW + padX) * 2;
            const imgH = (img.height / Math.max(1, img.width)) * innerW;

            const capFontSize = 18;
            const capLineH = capFontSize * 1.35; // .caption-* { font-size: 18px; line-height: 1.35; }
            ctx.font = `700 ${capFontSize}px ${canvasFontStack}`;

            // inside は padding なし（幅 = innerW）、attached は padding: 8px 12px + border: 2px（幅 = innerW - 28）
            const capTextMaxW =
              frame.captionMode === 'inside' ? innerW : innerW - (12 + 2) * 2;
            const capLines = caption ? wrapBrowserLikeText(ctx, caption, capTextMaxW).lines : [];

            let captionSectionH = 0;
            let attachedBoxH = 0;
            if (capLines.length > 0) {
              if (frame.captionMode === 'inside') {
                const insideTextH = Math.max(26, capLines.length * capLineH);
                captionSectionH = 12 + insideTextH; // margin-top: 12px
              } else {
                attachedBoxH = capLines.length * capLineH + (8 + 2) * 2; // padding 8px + border 2px
                captionSectionH = 8 + attachedBoxH; // margin-top: 8px
              }
            }

            const cardH = borderW * 2 + padTop + imgH + captionSectionH + padBottom;
            const radius = frame.id === 'cheki' ? 8 : 10;

            ctx.shadowColor = 'rgba(0, 0, 0, 0.26)';
            ctx.shadowBlur = 26;
            ctx.shadowOffsetY = 10;
            drawRoundedRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, radius);
            ctx.fillStyle = frame.frameBg || (frame.id === 'gold' ? '#FBF0CB' : '#FFFFFF');
            ctx.fill();
            ctx.shadowColor = 'transparent';

            ctx.lineWidth = borderW;
            ctx.strokeStyle =
              frame.frameBorder ||
              (frame.id === 'gold'
                ? '#C8A24A'
                : frame.id === 'cheki'
                  ? '#E5D8BF'
                  : frame.id === 'tape_green' || frame.id === 'tape_double'
                    ? '#C4E6B4'
                    : '#DCCAB0');
            drawRoundedRect(
              ctx,
              -cardW / 2 + borderW / 2,
              -cardH / 2 + borderW / 2,
              cardW - borderW,
              cardH - borderW,
              radius - borderW / 2,
            );
            ctx.stroke();

            const imgTopY = -cardH / 2 + borderW + padTop;
            ctx.save();
            drawRoundedRect(ctx, -innerW / 2, imgTopY, innerW, imgH, 6);
            ctx.clip();
            ctx.drawImage(img, -innerW / 2, imgTopY, innerW, imgH);
            ctx.restore();

            // セットログ撮影時刻ピルバッジ（Webの .setlog-time-badge と完全同一座標）
            const setlogTime =
              post.meta?.board_mode === 'setlog' && typeof post.meta?.captured_time_label === 'string'
                ? post.meta.captured_time_label.trim()
                : '';
            if (setlogTime) {
              drawModePillBadge(
                ctx,
                -innerW / 2 + 8,
                imgTopY + 8,
                24,
                9,
                14,
                'rgba(18, 56, 32, 0.88)',
                '#85C850',
                '#FBF7EE',
                setlogTime,
              );
            }

            // Twitterモード画像返信時の返信先ピルバッジ
            const imgReplyAuthor =
              typeof post.meta?.reply_to_author === 'string' ? post.meta.reply_to_author.trim() : '';
            if (imgReplyAuthor) {
              const shortAuthor = splitGraphemes(imgReplyAuthor).slice(0, 12).join('');
              drawModePillBadge(
                ctx,
                -cardW / 2 + 12,
                -cardH / 2 - 12,
                22,
                8,
                12,
                '#1B4D2E',
                '#85C850',
                '#FBF7EE',
                `↩ ${shortAuthor}`,
              );
            }

            // マステ装飾
            if (frame.id === 'tape_green') {
              ctx.save();
              ctx.translate(0, -cardH / 2 - 2);
              ctx.rotate((-3 * Math.PI) / 180);
              ctx.fillStyle = 'rgba(133, 200, 80, 0.78)';
              ctx.fillRect(-48, -14, 96, 28);
              ctx.restore();
            } else if (frame.id === 'tape_double') {
              ctx.fillStyle = 'rgba(93, 166, 62, 0.8)';
              ctx.save();
              ctx.translate(-cardW / 2 + 46, -cardH / 2 - 1);
              ctx.rotate((-18 * Math.PI) / 180);
              ctx.fillRect(-36, -13, 72, 26);
              ctx.restore();
              ctx.save();
              ctx.translate(cardW / 2 - 46, -cardH / 2 - 1);
              ctx.rotate((18 * Math.PI) / 180);
              ctx.fillRect(-36, -13, 72, 26);
              ctx.restore();
            } else if (frame.tapeColor) {
              ctx.fillStyle = frame.tapeColor;
              ctx.fillRect(-40, -cardH / 2 - 10, 80, 20);
            }

            // キャプション描画
            if (capLines.length > 0) {
              ctx.textBaseline = 'middle';
              if (frame.captionMode === 'inside') {
                const isDarkFrame =
                  frame.frameBg &&
                  (frame.frameBg.startsWith('#1') || frame.frameBg.startsWith('#0'));
                ctx.fillStyle = isDarkFrame ? '#F3F4F6' : '#494034';
                ctx.textAlign = 'center';
                const capStartY = imgTopY + imgH + 12;
                capLines.forEach((line, idx) => {
                  ctx.fillText(line, 0, capStartY + idx * capLineH + capLineH / 2);
                });
                ctx.textAlign = 'left';
              } else {
                const boxX = -innerW / 2;
                const boxY = imgTopY + imgH + 8;
                drawRoundedRect(ctx, boxX, boxY, innerW, attachedBoxH, 8);
                ctx.fillStyle = '#F6EFE2';
                ctx.fill();
                ctx.lineWidth = 2;
                ctx.strokeStyle = '#DCCAB0';
                drawRoundedRect(ctx, boxX + 1, boxY + 1, innerW - 2, attachedBoxH - 2, 7);
                ctx.stroke();

                ctx.fillStyle = '#494034';
                ctx.textAlign = 'left';
                const textX = boxX + 2 + 12;
                const textTopY = boxY + 2 + 8;
                capLines.forEach((line, idx) => {
                  ctx.fillText(line, textX, textTopY + idx * capLineH + capLineH / 2);
                });
              }
            }
          }
        }
      }
    } catch (e) {
      console.warn(`投稿描画スキップ (${post.id}):`, e);
    } finally {
      ctx.restore();
    }
  }

  let webpBuffer;
  try {
    webpBuffer = canvas.toBuffer('image/webp', 84);
  } catch {
    webpBuffer = canvas.toBuffer('image/png');
  }

  return {
    webpBuffer,
    pngBuffer: canvas.toBuffer('image/png'),
  };
}

/**
 * 表示上限（最新400件）より下に完全に埋もれた古い投稿の Storage 画像ファイルだけを自動削除して容量を空ける
 */
async function cleanupBuriedPostMedia(supabase, oldestVisibleZIndex) {
  const { data: buriedMediaPosts, error } = await supabase
    .from('posts')
    .select('id, image_path, meta')
    .lt('z_index', oldestVisibleZIndex)
    .not('image_path', 'is', null)
    .limit(200);

  if (error || !buriedMediaPosts || buriedMediaPosts.length === 0) {
    return 0;
  }

  const pathsToRemove = buriedMediaPosts
    .map((p) => p.image_path)
    .filter((p) => typeof p === 'string' && p.length > 0);

  if (pathsToRemove.length === 0) return 0;

  const { error: rmErr } = await supabase.storage.from('post-media').remove(pathsToRemove);
  if (rmErr) {
    console.warn('古い埋没画像の削除をスキップしました:', rmErr.message);
    return 0;
  }

  const cleanedAt = new Date().toISOString();
  await Promise.all(
    buriedMediaPosts.map((p) => {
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

/**
 * 終われまテンの12時間以上放置された一時部屋＆手書きファイルも定期便のついでに自動お掃除
 */
async function cleanupStaleIcchiData(supabase) {
  try {
    const cutoff = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
    const { data: staleRooms } = await supabase
      .from('arcade_icchi_rooms')
      .select('id')
      .lt('updated_at', cutoff)
      .limit(50);

    const ids = (staleRooms || []).map((r) => r.id);
    if (ids.length === 0) return;

    const { data: ans } = await supabase
      .from('arcade_icchi_answers')
      .select('drawing_path')
      .in('room_id', ids)
      .not('drawing_path', 'is', null);

    const paths = (ans || []).map((a) => a.drawing_path).filter(Boolean);
    if (paths.length > 0) {
      await supabase.storage.from('icchi-drawings').remove(paths);
    }
    await supabase.from('arcade_icchi_rooms').delete().in('id', ids);
  } catch {
    // 0015マイグレーション適用前などは安全に無視
  }
}

async function main() {
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const jstDate = getJstDateString();

  if (process.env.GITHUB_EVENT_NAME === 'schedule') {
    const [{ data: existingToday, error: existErr }, { data: latestArch }, { data: latestPost }] =
      await Promise.all([
        supabase
          .from('archives')
          .select('id')
          .eq('snapshot_date_jst', jstDate)
          .limit(1),
        supabase
          .from('archives')
          .select('id, snapshot_date_jst, created_at')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('posts')
          .select('id, created_at')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

    if (!existErr && existingToday && existingToday.length > 0) {
      console.log(`本日 (${jstDate}) の定期スナップショットはすでに保存・投稿済みのためスキップします。`);
      return;
    }

    if (!latestPost) {
      console.log('ボードに投稿がないため本日の定期投稿をスキップします。');
      return;
    }

    if (
      latestArch?.created_at &&
      latestPost.created_at &&
      new Date(latestPost.created_at).getTime() <= new Date(latestArch.created_at).getTime()
    ) {
      console.log(
        `前回の定期投稿 (${latestArch.snapshot_date_jst}) 以降に新しい投稿がないためスキップします。`,
      );
      return;
    }
  }

  await cleanupStaleIcchiData(supabase);

  const KEEP_VISIBLE_POSTS = gameConfig.limits.visibleBoardPosts || 400;
  const { data: recentDesc, count: totalPostCount, error } = await supabase
    .from('posts')
    .select(
      'id, post_type, body_text, image_path, size_tier, pos_x, pos_y, rotation, deco_id, z_index, meta',
      { count: 'exact' },
    )
    .order('z_index', { ascending: false })
    .limit(KEEP_VISIBLE_POSTS);

  if (error) {
    throw new Error(`投稿データの取得に失敗しました: ${error.message}`);
  }

  const posts = (recentDesc || []).reverse();
  const postCount = totalPostCount ?? posts.length;
  const stamp = Date.now();
  const { webpBuffer, pngBuffer } = await compositeBoardPng(supabase, posts);

  const portalUrl = `${PUBLIC_SITE_URL}/?app=portal`;
  const logboardDirectUrl = `${PUBLIC_SITE_URL}/?app=logboard`;
  const useWebpForDiscord = pngBuffer.length > MAX_DISCORD_PNG_BYTES;
  const discordImageBuf = useWebpForDiscord ? webpBuffer : pngBuffer;
  const discordImageMime = useWebpForDiscord ? 'image/webp' : 'image/png';
  const filename = `nashi-logboard-${jstDate}.${useWebpForDiscord ? 'webp' : 'png'}`;

  const messageContent =
    `🍐 **梨LogBoard 定期スナップショット（${jstDate}）**\n` +
    `累計投稿数: **${postCount}件** — 下のボタンからワンタップでサイトを開けます👇`;
  const fallbackLinksContent =
    `🍐 **梨LogBoard 定期スナップショット（${jstDate}）**\n` +
    `累計投稿数: **${postCount}件**\n` +
    `🍐 梨Portalを開く → <${portalUrl}>\n` +
    `📌 梨LogBoardを開く → <${logboardDirectUrl}>`;

  const buildMultipartForm = (payload) => {
    const f = new FormData();
    f.append('payload_json', JSON.stringify(payload));
    f.append('files[0]', new Blob([discordImageBuf], { type: discordImageMime }), filename);
    return f;
  };

  const postWithRateLimitRetry = async (url, initFactory) => {
    let res = await fetch(url, initFactory());
    if (res.status === 429) {
      const rateBody = await res.json().catch(() => ({}));
      const waitMs = Math.min(15_000, Math.ceil((Number(rateBody.retry_after) || 2) * 1000) + 250);
      console.warn(`[Discord RateLimit] ${waitMs}ms 待機後に再送します...`);
      await new Promise((r) => setTimeout(r, waitMs));
      res = await fetch(url, initFactory());
    }
    return res;
  };

  // =========================================================================
  // 重要: 先に Discord 投稿を完了させてから archives テーブルへ登録する
  // （Discord送信失敗時に archives だけ先に登録されて後続の予備枠が全スキップされるのを防ぐ）
  // =========================================================================
  const failureLogs = [];
  let discordDeliveredMode = '';

  if (hasBotConfig) {
    const botEndpoint = `https://discord.com/api/v10/channels/${encodeURIComponent(DISCORD_CHANNEL_ID)}/messages`;
    const botHeaders = {
      Authorization: `Bot ${DISCORD_BOT_TOKEN}`,
      'User-Agent': DISCORD_USER_AGENT,
    };

    // 1) Discord Bot 直接画像添付 ＋ リンクボタン（User-Agent必須）
    const botPayload = {
      content: messageContent,
      attachments: [
        {
          id: 0,
          filename,
          description: `梨LogBoard 1200x1200 スナップショット (${jstDate})`,
        },
      ],
      components: [
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 5,
              label: '梨Portalを開く',
              emoji: { name: '🍐' },
              url: portalUrl,
            },
            {
              type: 2,
              style: 5,
              label: '梨LogBoardを開く',
              emoji: { name: '📌' },
              url: logboardDirectUrl,
            },
          ],
        },
      ],
      allowed_mentions: { parse: [] },
    };

    const botRes = await postWithRateLimitRetry(botEndpoint, () => ({
      method: 'POST',
      headers: botHeaders,
      body: buildMultipartForm(botPayload),
    }));

    if (botRes.ok) {
      discordDeliveredMode = 'Discord Bot（1200x1200直接添付＋リンクボタン）';
    } else {
      const botErrText = await botRes.text().catch(() => '');
      const summary = `Discord Bot 送信失敗 (${botRes.status}): ${botErrText.slice(0, 300)}`;
      console.warn(`[warn] ${summary}`);
      failureLogs.push(summary);

      // 400 系（components/attachments フォーマット起因等）の場合は Bot シンプル形式で1回再試行
      if (botRes.status === 400) {
        const botSimplePayload = {
          content: fallbackLinksContent,
          allowed_mentions: { parse: [] },
        };
        const botSimpleRes = await postWithRateLimitRetry(botEndpoint, () => ({
          method: 'POST',
          headers: botHeaders,
          body: buildMultipartForm(botSimplePayload),
        }));
        if (botSimpleRes.ok) {
          discordDeliveredMode = 'Discord Bot（直接添付・通常リンク形式）';
        } else {
          const simpleErr = await botSimpleRes.text().catch(() => '');
          const simpleSummary = `Discord Bot シンプル形式も失敗 (${botSimpleRes.status}): ${simpleErr.slice(0, 300)}`;
          console.warn(`[warn] ${simpleSummary}`);
          failureLogs.push(simpleSummary);
        }
      }
    }
  }

  // Bot 未設定 または Bot 送信失敗時は、設定済みの Discord Webhook へ自動フォールバックして確実に届ける
  if (!discordDeliveredMode && DISCORD_WEBHOOK_URL) {
    if (hasBotConfig) {
      console.warn('[fallback] Discord Bot 送信が失敗したため DISCORD_WEBHOOK_URL へフォールバック送信します。');
    } else {
      console.warn(
        '[notice] DISCORD_BOT_TOKEN / DISCORD_CHANNEL_ID が未設定のため Webhook 経由で送信します。',
      );
    }

    const logoPublicUrl = `${PUBLIC_SITE_URL}/assets/Gemini_Generated_Image.jpeg`;
    const webhookDirectPayload = {
      username: '梨LogBoard 定期便',
      avatar_url: logoPublicUrl,
      content: fallbackLinksContent,
      allowed_mentions: { parse: [] },
    };

    const webhookRes = await postWithRateLimitRetry(DISCORD_WEBHOOK_URL, () => ({
      method: 'POST',
      headers: { 'User-Agent': DISCORD_USER_AGENT },
      body: buildMultipartForm(webhookDirectPayload),
    }));

    if (webhookRes.ok) {
      discordDeliveredMode = 'Discord Webhook（直接画像添付）';
    } else {
      const whErrText = await webhookRes.text().catch(() => '');
      const whSummary = `Discord Webhook 直接添付失敗 (${webhookRes.status}): ${whErrText.slice(0, 300)}`;
      console.warn(`[warn] ${whSummary}`);
      failureLogs.push(whSummary);

      // 最終フォールバック: 実績のある Embed 添付形式
      const webhookEmbedPayload = {
        username: '梨LogBoard 定期便',
        avatar_url: logoPublicUrl,
        content: fallbackLinksContent,
        embeds: [
          {
            title: `🍐 梨LogBoard 定期スナップショット（${jstDate}）`,
            description: `累計投稿数: **${postCount}件**`,
            color: 0x2e723c,
            image: { url: `attachment://${filename}` },
          },
        ],
        allowed_mentions: { parse: [] },
      };
      const webhookEmbedRes = await postWithRateLimitRetry(DISCORD_WEBHOOK_URL, () => ({
        method: 'POST',
        headers: { 'User-Agent': DISCORD_USER_AGENT },
        body: buildMultipartForm(webhookEmbedPayload),
      }));
      if (webhookEmbedRes.ok) {
        discordDeliveredMode = 'Discord Webhook（Embedフォールバック）';
      } else {
        const whEmbedErr = await webhookEmbedRes.text().catch(() => '');
        failureLogs.push(
          `Discord Webhook Embed形式も失敗 (${webhookEmbedRes.status}): ${whEmbedErr.slice(0, 300)}`,
        );
      }
    }
  }

  if (!discordDeliveredMode) {
    throw new Error(`すべてのDiscord送信手段が失敗しました:\n${failureLogs.join('\n')}`);
  }

  // Discord 送信成功後にアーカイブ画像を Private Storage へ保存し archives へ登録する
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

  const { error: dbErr } = await supabase.from('archives').insert({
    snapshot_date_jst: jstDate,
    storage_path: storagePath,
    post_count: postCount,
    caption: '定期スナップショット',
  });

  if (dbErr) {
    throw new Error(`archives テーブルへの登録に失敗しました: ${dbErr.message}`);
  }

  if (posts.length >= KEEP_VISIBLE_POSTS) {
    const oldestVisibleZ = Number(posts[0].z_index);
    const cleanedCount = await cleanupBuriedPostMedia(supabase, oldestVisibleZ);
    if (cleanedCount > 0) {
      console.log(`埋もれた古い画像ファイルを ${cleanedCount} 件整理しました`);
    }
  }

  console.log(
    `定期Discord投稿＆アーカイブ保存完了 [${discordDeliveredMode}]: ${storagePath} (累計 ${postCount} 件)`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
