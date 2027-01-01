// src/features/board-modes/TwitterModeView.ts
// Twitterモード画面（完全オリジナルの梨Inc.ベージュ＆緑タイムラインUI・テキスト＆任意画像・リプライ対応）
// ・Twitterモード専用投稿のみ表示（通常投稿やセットログ投稿は混在させない）
// ・投稿およびリプライ確定時は必ず通常ボード（1200x1200）上の配置ステップへ進み、リプライ時は返信元投稿をハイライト表示する

import { GAME_CONFIG, type SizeTier } from '../../config/gameConfig';
import type { BoardPost, DraftPost, UserProfile } from '../../types/models';
import {
  renderStyledDisplayName,
  renderUserAvatar,
  renderUserTitleBadge,
} from '../../utils/avatar';
import { clearChildren, el, svgEl } from '../../utils/dom';
import { countChars } from '../../utils/emoji';
import { stripExifAndResize } from '../../utils/exifStrip';
import { formatJstDateTime, formatRelativeTime } from '../../utils/time';
import {
  buildLinkedTextFragment,
  buildUrlPreviewCards,
  extractDetectedLinks,
} from '../../utils/urlLinks';
import { openImageLightboxModal } from '../board/ImageLightboxModal';
import { createEmojiPicker } from '../composer/EmojiPicker';
import { showToast } from '../layout/ToastAndConfetti';

function makeReplySvg(): SVGSVGElement {
  return svgEl('svg', {
    className: 'w-3.5 h-3.5 shrink-0',
    attrs: {
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2.2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    },
    children: [
      svgEl('polyline', { attrs: { points: '9 17 4 12 9 7' } }),
      svgEl('path', { attrs: { d: 'M20 18v-2a4 4 0 0 0-4-4H4' } }),
    ],
  });
}

function makePinSvg(): SVGSVGElement {
  return svgEl('svg', {
    className: 'w-3.5 h-3.5 shrink-0',
    attrs: {
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2.2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    },
    children: [
      svgEl('circle', { attrs: { cx: '12', cy: '10', r: '3' } }),
      svgEl('path', {
        attrs: { d: 'M12 21.7C17.3 17 20 13 20 10a8 8 0 1 0-16 0c0 3 2.7 6.9 8 11.7z' },
      }),
    ],
  });
}

function computeNearParentPosition(parent: BoardPost): { x: number; y: number } {
  const margin = 56;
  const maxC = GAME_CONFIG.limits.canvasSize - margin;
  const offsetX = parent.pos_x > 960 ? -74 : 74;
  const offsetY = parent.pos_y > 960 ? -68 : 68;
  return {
    x: Math.min(maxC, Math.max(margin, Math.round(parent.pos_x + offsetX))),
    y: Math.min(maxC, Math.max(margin, Math.round(parent.pos_y + offsetY))),
  };
}

export interface TwitterModeController {
  rootEl: HTMLElement;
  update: (params: {
    posts: BoardPost[];
    me: UserProfile;
    cooldownRemaining: number;
  }) => void;
  destroy: () => void;
}

export function createTwitterModeView(callbacks: {
  me: UserProfile;
  initialPosts: BoardPost[];
  cooldownRemaining: number;
  onStartBoardPlacement: (draft: DraftPost) => void;
  onLocateOnBoard: (postId: string) => void;
}): TwitterModeController {
  let currentMe = callbacks.me;
  let allPosts = callbacks.initialPosts;
  let cooldownSec = callbacks.cooldownRemaining;

  // 投稿コンポーザー状態
  let replyTarget: BoardPost | null = null;
  let attachedFile: File | null = null;
  let attachedPreviewUrl: string | null = null;
  let selectedSize: SizeTier = 'md';
  let selectedStickyId = GAME_CONFIG.decorations.sticky[0].id;
  let selectedFrameId = GAME_CONFIG.decorations.frame[0].id;

  const rootEl = el('div', {
    className:
      'flex-1 min-h-0 w-full max-w-2xl mx-auto flex flex-col gap-2.5 px-2 sm:px-3 py-1.5 overflow-hidden',
  });

  const maxTwitterChars = GAME_CONFIG.limits.twitterMaxChars ?? 200;

  // 1. オリジナル会話投稿コンポーザー
  const replyBannerHost = el('div');

  const textarea = el('textarea', {
    className:
      'w-full rounded-2xl border-2 border-beige-300 bg-white px-3.5 py-2.5 text-sm font-medium text-beige-900 focus:border-nashi-600 resize-none leading-relaxed',
    attrs: {
      rows: '3',
      'aria-label': 'Twitterモードの投稿本文',
      maxlength: String(maxTwitterChars * 3),
      placeholder:
        'いまのひとことや YouTube・WebのURL を貼ろう（確定時に通常ボードへ手動配置します）',
    },
  });

  const charCounter = el('span', {
    className: 'text-xs font-bold text-beige-700 tabular-nums',
    text: `0 / ${maxTwitterChars}`,
  });

  const linkDetectPreviewHost = el('div');

  const fileInput = el('input', {
    className: 'hidden',
    attrs: {
      type: 'file',
      accept: 'image/png,image/jpeg,image/webp,image/gif',
      'aria-label': '添付する画像を選択',
      'aria-hidden': 'true',
      tabindex: '-1',
    },
  });

  const mediaPreviewHost = el('div');

  const decoSelect = el('select', {
    className:
      'min-w-0 max-w-full min-h-[40px] rounded-xl border border-beige-300 bg-white px-2.5 py-1.5 text-xs font-bold text-beige-900',
    attrs: { 'aria-label': '付箋カラーまたは写真フレームを選択' },
  });

  const sizeSelect = el('select', {
    className:
      'shrink-0 min-h-[40px] rounded-xl border border-beige-300 bg-white px-2.5 py-1.5 text-xs font-bold text-beige-900',
    attrs: { 'aria-label': '配置サイズを選択' },
    children: [
      el('option', { text: 'サイズ: 小', attrs: { value: 'sm' } }),
      el('option', { text: 'サイズ: 中', attrs: { value: 'md' } }),
      el('option', { text: 'サイズ: 大', attrs: { value: 'lg' } }),
    ],
  });
  sizeSelect.value = 'md';
  sizeSelect.addEventListener('change', () => {
    selectedSize = sizeSelect.value as SizeTier;
  });

  const submitToBoardBtn = el('button', {
    className:
      'nashi-btn-transition min-h-[44px] shrink-0 whitespace-nowrap rounded-xl bg-gradient-to-r from-nashi-700 to-nashi-600 hover:from-nashi-800 hover:to-nashi-700 text-white font-black px-4 py-2 text-xs sm:text-sm shadow-soft disabled:opacity-45',
    text: 'ボードへ配置 →',
    attrs: { type: 'button', disabled: 'true' },
  });

  const rebuildDecoOptions = () => {
    clearChildren(decoSelect);
    if (attachedFile) {
      for (const f of GAME_CONFIG.decorations.frame) {
        if (currentMe.level < f.requiredLevel) continue;
        decoSelect.appendChild(el('option', { text: `枠: ${f.label}`, attrs: { value: f.id } }));
      }
      decoSelect.value = selectedFrameId;
    } else {
      for (const s of GAME_CONFIG.decorations.sticky) {
        if (currentMe.level < s.requiredLevel) continue;
        decoSelect.appendChild(el('option', { text: `付箋: ${s.label}`, attrs: { value: s.id } }));
      }
      decoSelect.value = selectedStickyId;
    }
  };
  decoSelect.addEventListener('change', () => {
    if (attachedFile) {
      selectedFrameId = decoSelect.value;
    } else {
      selectedStickyId = decoSelect.value;
    }
  });

  const syncComposerState = () => {
    const trimmed = textarea.value.trim();
    const textLen = countChars(trimmed);
    const over = textLen > maxTwitterChars || trimmed.length > 200;
    const hasContent = textLen > 0 || Boolean(attachedFile);

    charCounter.textContent = `${countChars(textarea.value)} / ${maxTwitterChars}`;
    charCounter.className = over
      ? 'text-xs font-black text-red-600 tabular-nums'
      : 'text-xs font-bold text-beige-700 tabular-nums';

    submitToBoardBtn.disabled = !hasContent || over || cooldownSec > 0;
    submitToBoardBtn.textContent =
      cooldownSec > 0
        ? `クールタイム (${cooldownSec}秒)`
        : replyTarget
          ? '返信を配置へ →'
          : '通常ボードへ配置 →';

    // 入力中のURL / YouTubeリンク検出フィードバック
    clearChildren(linkDetectPreviewHost);
    const detectedLinks = extractDetectedLinks(trimmed);
    if (detectedLinks.length > 0) {
      const ytCount = detectedLinks.filter((l) => l.youtube !== null).length;
      const webCount = detectedLinks.length - ytCount;
      const parts: string[] = [];
      if (ytCount > 0) parts.push(`▶ YouTube動画 ${ytCount}件（タイムライン上でプレビュー再生できます）`);
      if (webCount > 0) parts.push(`🔗 Webリンク ${webCount}件（クリック可能なリンクカードになります）`);
      linkDetectPreviewHost.appendChild(
        el('div', {
          className:
            'rounded-xl bg-nashi-50 border border-nashi-300 px-3 py-1.5 text-[11px] font-bold text-nashi-800 flex items-center gap-1.5 flex-wrap',
          text: parts.join(' ／ '),
        }),
      );
    }

    clearChildren(replyBannerHost);
    if (replyTarget) {
      const cancelReplyBtn = el('button', {
        className:
          'rounded-lg bg-beige-200 hover:bg-beige-300 px-2 py-0.5 text-[11px] font-black text-beige-900 shrink-0',
        text: '返信解除',
        attrs: { type: 'button' },
      });
      cancelReplyBtn.addEventListener('click', () => {
        replyTarget = null;
        textarea.placeholder =
          'いまのひとことや YouTube・WebのURL を貼ろう（確定時に通常ボードへ手動配置します）';
        syncComposerState();
      });

      replyBannerHost.appendChild(
        el('div', {
          className:
            'rounded-xl bg-nashi-50 border border-nashi-400 px-3 py-1.5 flex items-center justify-between gap-2 text-xs',
          children: [
            el('span', {
              className: 'font-black text-nashi-800 leading-snug break-words min-w-0',
              text: `↩ ${replyTarget.author_name}さんへの返信（配置画面で元投稿がハイライト表示されます）`,
            }),
            cancelReplyBtn,
          ],
        }),
      );
    }

    clearChildren(mediaPreviewHost);
    if (attachedFile && attachedPreviewUrl) {
      const removeImgBtn = el('button', {
        className:
          'rounded-lg bg-beige-200 hover:bg-beige-300 px-2.5 py-1 text-xs font-black text-beige-900',
        text: '✕ 画像を外す',
        attrs: { type: 'button' },
      });
      removeImgBtn.addEventListener('click', () => {
        if (attachedPreviewUrl) URL.revokeObjectURL(attachedPreviewUrl);
        attachedPreviewUrl = null;
        attachedFile = null;
        fileInput.value = '';
        rebuildDecoOptions();
        syncComposerState();
      });

      mediaPreviewHost.appendChild(
        el('div', {
          className:
            'rounded-xl bg-beige-100 border border-beige-300 p-2 flex items-center justify-between gap-2',
          children: [
            el('div', {
              className: 'flex items-center gap-2 min-w-0',
              children: [
                el('img', {
                  className: 'w-12 h-12 rounded-lg object-cover border border-beige-300',
                  attrs: { src: attachedPreviewUrl, alt: '添付画像プレビュー' },
                }),
                el('span', {
                  className: 'text-xs font-bold text-beige-800 truncate',
                  text: `EXIF削除済み画像 (${Math.round(attachedFile.size / 1024)} KB)`,
                }),
              ],
            }),
            removeImgBtn,
          ],
        }),
      );
    }
  };

  textarea.addEventListener('input', syncComposerState);

  const attachImgBtn = el('button', {
    className:
      'shrink-0 whitespace-nowrap rounded-xl bg-beige-150 hover:bg-beige-200 border border-beige-300 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-black text-beige-900 transition',
    text: '🖼️ 画像',
    attrs: { type: 'button' },
  });
  attachImgBtn.addEventListener('click', () => fileInput.click());

  fileInput.addEventListener('change', async () => {
    const raw = fileInput.files?.[0];
    if (!raw) return;
    try {
      const stripped = await stripExifAndResize(raw);
      if (attachedPreviewUrl) URL.revokeObjectURL(attachedPreviewUrl);
      attachedFile = stripped.cleanFile;
      attachedPreviewUrl = stripped.previewUrl;
      rebuildDecoOptions();
      syncComposerState();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '画像の添付に失敗しました。', 'error');
    }
  });

  submitToBoardBtn.addEventListener('click', () => {
    const text = textarea.value.trim();
    const len = countChars(text);
    if (len > maxTwitterChars || text.length > 200) return;
    if (len === 0 && !attachedFile) return;

    const coords = replyTarget ? computeNearParentPosition(replyTarget) : { x: 600, y: 600 };
    const isImage = Boolean(attachedFile && attachedPreviewUrl);

    const draft: DraftPost = {
      post_type: isImage ? 'image' : 'text',
      body_text: text,
      size_tier: selectedSize,
      pos_x: coords.x,
      pos_y: coords.y,
      rotation: 0,
      deco_id: isImage ? selectedFrameId : selectedStickyId,
      file: isImage ? attachedFile! : undefined,
      previewUrl: isImage ? attachedPreviewUrl! : undefined,
      boardMode: 'twitter',
      replyToPostId: replyTarget?.id,
      replyToAuthor: replyTarget?.author_name,
      returnToMode: 'twitter',
    };

    // URLの所有権をドラフトへ移譲してフォームをリセット
    attachedFile = null;
    attachedPreviewUrl = null;
    fileInput.value = '';
    textarea.value = '';
    replyTarget = null;
    rebuildDecoOptions();
    syncComposerState();

    callbacks.onStartBoardPlacement(draft);
  });

  rebuildDecoOptions();

  const composerCard = el('section', {
    className:
      'shrink-0 rounded-3xl bg-beige-50 border-2 border-beige-300 p-3.5 shadow-sm flex flex-col gap-2',
    children: [
      replyBannerHost,
      textarea,
      linkDetectPreviewHost,
      mediaPreviewHost,
      el('div', {
        className: 'flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2',
        children: [
          el('div', {
            className: 'flex items-center gap-1.5 flex-wrap min-w-0',
            children: [
              attachImgBtn,
              createEmojiPicker(textarea, { compact: true }),
              sizeSelect,
              decoSelect,
            ],
          }),
          el('div', {
            className: 'flex items-center justify-between sm:justify-end gap-2.5 shrink-0',
            children: [charCounter, submitToBoardBtn],
          }),
        ],
      }),
    ],
  });

  // 2. Twitterモード専用タイムライン一覧
  const feedList = el('div', {
    className: 'flex-1 min-h-0 overflow-y-auto flex flex-col gap-2.5 pb-4 pr-0.5',
  });

  const renderFeed = () => {
    clearChildren(feedList);

    // Twitterモード専用の投稿・リプライのみフィルタリング（通常投稿やセットログ投稿は一切混在させない）
    const twitterPosts = allPosts.filter((p) => p.meta?.board_mode === 'twitter');

    if (twitterPosts.length === 0) {
      feedList.appendChild(
        el('div', {
          className:
            'rounded-3xl bg-beige-50 border-2 border-dashed border-beige-300 p-8 text-center flex flex-col items-center gap-2',
          children: [
            el('p', {
              className: 'text-sm font-black text-beige-900',
              text: 'まだTwitterモードのつぶやきがありません',
            }),
            el('p', {
              className: 'text-xs font-bold text-beige-700',
              text: '上のフォームから最初のひとことを書いて、通常ボードの好きな場所に貼ってみましょう！',
            }),
          ],
        }),
      );
      return;
    }

    const postById = new Map<string, BoardPost>();
    const replyCountMap = new Map<string, number>();
    for (const p of twitterPosts) {
      postById.set(p.id, p);
      const rId = typeof p.meta?.reply_to_post_id === 'string' ? p.meta.reply_to_post_id : '';
      if (rId) {
        replyCountMap.set(rId, (replyCountMap.get(rId) ?? 0) + 1);
      }
    }

    // 新しい順（タイムライン表示）
    const newestFirst = [...twitterPosts].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );

    const cardElsById = new Map<string, HTMLElement>();

    for (const post of newestFirst) {
      const parentId =
        typeof post.meta?.reply_to_post_id === 'string' ? post.meta.reply_to_post_id : null;
      const parentPost = parentId ? postById.get(parentId) ?? null : null;
      const replyAuthorLabel =
        parentPost?.author_name ??
        (typeof post.meta?.reply_to_author === 'string' ? post.meta.reply_to_author : null);
      const repliesCount = replyCountMap.get(post.id) ?? 0;

      const replyContextPill = replyAuthorLabel
        ? el('button', {
            className:
              'self-start rounded-full bg-nashi-50 hover:bg-nashi-100 border border-nashi-300 px-2.5 py-0.5 text-[11px] font-black text-nashi-800 flex items-center gap-1 transition',
            attrs: { type: 'button' },
            children: [
              el('span', {
                text: parentPost
                  ? `↩ ${replyAuthorLabel}さんへの返信：「${parentPost.body_text.slice(0, 22) || '画像投稿'}」`
                  : `↩ ${replyAuthorLabel}さんへの返信`,
              }),
            ],
          })
        : null;

      if (replyContextPill && parentId) {
        replyContextPill.addEventListener('click', () => {
          const targetCard = cardElsById.get(parentId);
          if (targetCard) {
            targetCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
            targetCard.classList.add('ring-4', 'ring-amber-400');
            window.setTimeout(() => {
              targetCard.classList.remove('ring-4', 'ring-amber-400');
            }, 1600);
          }
        });
      }

      const replyBtn = el('button', {
        className:
          'rounded-xl bg-beige-100 hover:bg-nashi-100 border border-beige-300 hover:border-nashi-400 px-3 py-1 text-xs font-black text-beige-900 hover:text-nashi-800 inline-flex items-center gap-1.5 transition',
        attrs: { type: 'button' },
        children: [
          makeReplySvg(),
          el('span', { text: repliesCount > 0 ? `返信 (${repliesCount})` : '返信する' }),
        ],
      });
      replyBtn.addEventListener('click', () => {
        replyTarget = post;
        textarea.placeholder = `${post.author_name}さんへの返信を入力...（通常ボード上で元投稿がハイライトされます）`;
        syncComposerState();
        textarea.focus();
      });

      const locateBtn = el('button', {
        className:
          'rounded-xl bg-beige-100 hover:bg-beige-200 border border-beige-300 px-3 py-1 text-xs font-bold text-beige-800 inline-flex items-center gap-1 transition',
        attrs: { type: 'button', title: '通常ボードでの貼り付け位置を確認する' },
        children: [makePinSvg(), el('span', { text: 'ボード位置を見る' })],
      });
      locateBtn.addEventListener('click', () => callbacks.onLocateOnBoard(post.id));

      let mediaEl: HTMLElement | null = null;
      if (post.post_type === 'image' && post.signed_image_url) {
        const imgBtn = el('button', {
          className:
            'mt-1 rounded-2xl overflow-hidden border border-beige-300 bg-beige-150 max-h-64 self-start block',
          attrs: { type: 'button' },
          children: [
            el('img', {
              className: 'max-h-64 w-auto object-contain',
              attrs: {
                src: post.signed_image_url,
                alt: `${post.author_name}の添付画像`,
                loading: 'lazy',
              },
            }),
          ],
        });
        imgBtn.addEventListener('click', () => openImageLightboxModal(post));
        mediaEl = imgBtn;
      }

      const trimmedBody = post.body_text.trim();
      let bodyEl: HTMLElement | null = null;
      if (trimmedBody) {
        const pEl = el('p', {
          className:
            'text-sm font-medium text-beige-900 whitespace-pre-wrap break-words leading-relaxed',
        });
        pEl.appendChild(buildLinkedTextFragment(trimmedBody));
        bodyEl = pEl;
      }
      const linkPreviewCardsEl = trimmedBody ? buildUrlPreviewCards(trimmedBody) : null;

      const titleBadge = renderUserTitleBadge(post.author_cosmetics, true);

      const card = el('article', {
        className:
          'rounded-2xl bg-beige-50 border border-beige-300 p-3.5 shadow-sm flex items-start gap-3 transition',
        children: [
          renderUserAvatar(
            post.author_name,
            post.author_avatar_url,
            'w-9 h-9 text-xs mt-0.5',
            post.author_cosmetics,
          ),
          el('div', {
            className: 'flex-1 min-w-0 flex flex-col gap-1.5',
            children: [
              replyContextPill,
              el('div', {
                className: 'flex items-center justify-between gap-2 flex-wrap',
                children: [
                  el('div', {
                    className: 'flex items-center gap-1.5 min-w-0 flex-wrap',
                    children: [
                      renderStyledDisplayName(
                        post.author_name,
                        post.author_cosmetics,
                        'text-sm font-black text-beige-900 truncate',
                      ),
                      titleBadge,
                    ],
                  }),
                  el('span', {
                    className: 'text-[11px] font-bold text-beige-700 shrink-0',
                    text: formatRelativeTime(post.created_at),
                    attrs: { title: formatJstDateTime(post.created_at) },
                  }),
                ],
              }),
              bodyEl,
              linkPreviewCardsEl,
              mediaEl,
              el('div', {
                className: 'pt-1 flex items-center gap-2 flex-wrap',
                children: [replyBtn, locateBtn],
              }),
            ],
          }),
        ],
      });

      cardElsById.set(post.id, card);
      feedList.appendChild(card);
    }
  };

  rootEl.appendChild(composerCard);
  rootEl.appendChild(feedList);

  syncComposerState();
  renderFeed();

  return {
    rootEl,
    update: ({ posts, me, cooldownRemaining }) => {
      allPosts = posts;
      const lvChanged = me.level !== currentMe.level;
      currentMe = me;
      cooldownSec = cooldownRemaining;
      if (lvChanged) rebuildDecoOptions();
      syncComposerState();
      renderFeed();
    },
    destroy: () => {
      if (attachedPreviewUrl) {
        URL.revokeObjectURL(attachedPreviewUrl);
        attachedPreviewUrl = null;
      }
    },
  };
}
