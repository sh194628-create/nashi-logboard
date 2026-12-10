// src/utils/urlLinks.ts
// Twitterモード・詳細バー用の安全なURL検出・自動リンク化・YouTubeプレビューカード生成
// ・XSS防止のため innerHTML 等を一切使わず DOM ノード（Text / el）のみで構築
// ・http:// および https:// のみ許可し、YouTube動画IDは11文字厳格パターンで検証

import { clearChildren, el, svgEl } from './dom';

export interface ParsedYouTubeInfo {
  videoId: string;
  startSec: number | null;
  canonicalUrl: string;
  thumbnailUrl: string;
  embedUrl: string;
  isShorts: boolean;
}

export interface DetectedLinkItem {
  raw: string;
  href: string;
  host: string;
  displayLabel: string;
  youtube: ParsedYouTubeInfo | null;
}

const URL_FIND_RE = /https?:\/\/[^\s<>"'`\u3000]+/gi;
const TRAILING_PUNCT_RE = /[),.!?;:'"\]}）】」』》〉、。！？]+$/;
const YT_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

function parseYouTubeStartSeconds(raw: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (/^\d+$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isFinite(n) && n > 0 && n < 86400 ? n : null;
  }
  const match = trimmed.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  if (!match) return null;
  const h = Number(match[1] || 0);
  const m = Number(match[2] || 0);
  const s = Number(match[3] || 0);
  const total = h * 3600 + m * 60 + s;
  return total > 0 && total < 86400 ? total : null;
}

export function parseYouTubeUrl(urlStr: string): ParsedYouTubeInfo | null {
  let u: URL;
  try {
    u = new URL(urlStr);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;

  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  let videoId = '';
  let isShorts = false;

  if (host === 'youtu.be') {
    videoId = u.pathname.replace(/^\/+/, '').split('/')[0] ?? '';
  } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
    const path = u.pathname;
    if (path === '/watch') {
      videoId = u.searchParams.get('v') ?? '';
    } else if (path.startsWith('/shorts/')) {
      videoId = path.slice('/shorts/'.length).split('/')[0] ?? '';
      isShorts = true;
    } else if (path.startsWith('/live/')) {
      videoId = path.slice('/live/'.length).split('/')[0] ?? '';
    } else if (path.startsWith('/embed/')) {
      videoId = path.slice('/embed/'.length).split('/')[0] ?? '';
    }
  } else {
    return null;
  }

  if (!YT_VIDEO_ID_RE.test(videoId)) return null;

  const startSec = parseYouTubeStartSeconds(u.searchParams.get('t') ?? u.searchParams.get('start'));
  const startQuery = startSec ? `&start=${startSec}` : '';

  return {
    videoId,
    startSec,
    canonicalUrl: isShorts
      ? `https://www.youtube.com/shorts/${videoId}`
      : `https://www.youtube.com/watch?v=${videoId}${startSec ? `&t=${startSec}s` : ''}`,
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0${startQuery}`,
    isShorts,
  };
}

function normalizeSafeHttpUrl(rawMatch: string): { cleanRaw: string; trailing: string; url: URL } | null {
  let cleanRaw = rawMatch;
  let trailing = '';
  const punctMatch = rawMatch.match(TRAILING_PUNCT_RE);
  if (punctMatch) {
    trailing = punctMatch[0];
    cleanRaw = rawMatch.slice(0, rawMatch.length - trailing.length);
  }
  if (!cleanRaw) return null;

  try {
    const url = new URL(cleanRaw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (!url.hostname || !url.hostname.includes('.')) return null;
    return { cleanRaw, trailing, url };
  } catch {
    return null;
  }
}

export function extractDetectedLinks(text: string): DetectedLinkItem[] {
  const results: DetectedLinkItem[] = [];
  const seen = new Set<string>();
  URL_FIND_RE.lastIndex = 0;

  let m: RegExpExecArray | null;
  while ((m = URL_FIND_RE.exec(text)) !== null) {
    const parsed = normalizeSafeHttpUrl(m[0]);
    if (!parsed) continue;
    const href = parsed.url.toString();
    const yt = parseYouTubeUrl(href);
    const dedupeKey = yt ? `yt:${yt.videoId}` : href;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const host = parsed.url.hostname.replace(/^www\./, '');
    const pathPart = `${parsed.url.pathname}${parsed.url.search}`;
    const shortPath = pathPart.length > 36 ? `${pathPart.slice(0, 36)}…` : pathPart;
    const displayLabel = pathPart === '/' ? host : `${host}${shortPath}`;

    results.push({
      raw: parsed.cleanRaw,
      href,
      host,
      displayLabel,
      youtube: yt,
    });
  }
  return results;
}

/**
 * 本文テキスト中のURLを安全な <a> タグ（target=_blank, rel=noopener noreferrer）に変換した Fragment を返す
 */
export function buildLinkedTextFragment(
  text: string,
  linkClassName = 'text-nashi-700 hover:text-nashi-600 underline decoration-nashi-400 underline-offset-2 break-all font-bold',
): DocumentFragment {
  const frag = document.createDocumentFragment();
  URL_FIND_RE.lastIndex = 0;

  let lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = URL_FIND_RE.exec(text)) !== null) {
    if (m.index > lastIndex) {
      frag.appendChild(document.createTextNode(text.slice(lastIndex, m.index)));
    }
    const parsed = normalizeSafeHttpUrl(m[0]);
    if (parsed) {
      const a = el('a', {
        className: linkClassName,
        text: parsed.cleanRaw,
        attrs: {
          href: parsed.url.toString(),
          target: '_blank',
          rel: 'noopener noreferrer',
        },
      });
      a.addEventListener('click', (e) => e.stopPropagation());
      frag.appendChild(a);
      if (parsed.trailing) {
        frag.appendChild(document.createTextNode(parsed.trailing));
      }
    } else {
      frag.appendChild(document.createTextNode(m[0]));
    }
    lastIndex = m.index + m[0].length;
  }

  if (lastIndex < text.length) {
    frag.appendChild(document.createTextNode(text.slice(lastIndex)));
  }

  return frag;
}

function makeExternalLinkSvg(): SVGSVGElement {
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
      svgEl('path', { attrs: { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' } }),
      svgEl('polyline', { attrs: { points: '15 3 21 3 21 9' } }),
      svgEl('line', { attrs: { x1: '10', y1: '14', x2: '21', y2: '3' } }),
    ],
  });
}

function buildYouTubePreviewCard(yt: ParsedYouTubeInfo, compact = false): HTMLElement {
  const card = el('div', {
    className:
      'rounded-2xl overflow-hidden border border-beige-300 bg-white shadow-sm flex flex-col max-w-md',
  });

  const mediaArea = el('div', {
    className: compact
      ? 'relative w-full aspect-video max-h-44 bg-black overflow-hidden'
      : 'relative w-full aspect-video bg-black overflow-hidden',
  });

  const renderThumbMode = () => {
    clearChildren(mediaArea);
    const thumbBtn = el('button', {
      className: 'group relative w-full h-full block text-left cursor-pointer',
      attrs: {
        type: 'button',
        'aria-label': 'YouTube動画をここで再生する',
      },
      children: [
        el('img', {
          className: 'w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200',
          attrs: {
            src: yt.thumbnailUrl,
            alt: 'YouTube動画サムネイル',
            loading: 'lazy',
            decoding: 'async',
          },
        }),
        el('div', {
          className:
            'absolute inset-0 bg-black/25 group-hover:bg-black/15 transition flex items-center justify-center',
          children: [
            el('span', {
              className:
                'w-12 h-12 rounded-full bg-red-600/95 group-hover:scale-110 transition-transform text-white shadow-lg flex items-center justify-center pl-0.5 text-lg font-black',
              text: '▶',
            }),
          ],
        }),
        el('span', {
          className:
            'absolute left-2.5 top-2.5 rounded-full bg-black/75 text-white px-2.5 py-0.5 text-[10px] font-black',
          text: yt.isShorts ? '▶ YouTube Shorts' : '▶ YouTube',
        }),
      ],
    });
    thumbBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      renderEmbedMode();
    });
    mediaArea.appendChild(thumbBtn);
  };

  const renderEmbedMode = () => {
    clearChildren(mediaArea);
    const iframe = el('iframe', {
      className: 'w-full h-full border-0',
      attrs: {
        src: yt.embedUrl,
        title: 'YouTube 動画プレイヤー',
        allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture',
        allowfullscreen: 'true',
        referrerpolicy: 'strict-origin-when-cross-origin',
      },
    });
    mediaArea.appendChild(iframe);
  };

  renderThumbMode();

  const footer = el('div', {
    className: 'px-3 py-2 bg-beige-50 border-t border-beige-200 flex items-center justify-between gap-2',
    children: [
      el('div', {
        className: 'min-w-0 flex items-center gap-1.5',
        children: [
          el('span', {
            className: 'rounded-md bg-red-100 text-red-700 px-1.5 py-0.5 text-[10px] font-black shrink-0',
            text: 'YouTube',
          }),
          el('span', {
            className: 'text-[11px] font-bold text-beige-800 truncate',
            text: yt.canonicalUrl.replace(/^https?:\/\/(www\.)?/, ''),
          }),
        ],
      }),
      el('a', {
        className:
          'shrink-0 rounded-lg bg-beige-200 hover:bg-nashi-100 px-2.5 py-1 text-[11px] font-black text-beige-900 hover:text-nashi-800 inline-flex items-center gap-1 transition',
        attrs: {
          href: yt.canonicalUrl,
          target: '_blank',
          rel: 'noopener noreferrer',
        },
        children: [el('span', { text: '開く' }), makeExternalLinkSvg()],
      }),
    ],
  });

  card.appendChild(mediaArea);
  card.appendChild(footer);
  return card;
}

function buildGenericLinkCard(item: DetectedLinkItem): HTMLElement {
  const a = el('a', {
    className:
      'rounded-xl bg-white hover:bg-nashi-50 border border-beige-300 hover:border-nashi-500 px-3 py-2 flex items-center justify-between gap-2.5 transition max-w-md shadow-sm',
    attrs: {
      href: item.href,
      target: '_blank',
      rel: 'noopener noreferrer',
    },
    children: [
      el('div', {
        className: 'min-w-0 flex items-center gap-2',
        children: [
          el('span', {
            className:
              'w-7 h-7 rounded-lg bg-nashi-100 text-nashi-800 flex items-center justify-center text-sm shrink-0',
            text: '🔗',
          }),
          el('div', {
            className: 'min-w-0 flex flex-col',
            children: [
              el('span', {
                className: 'text-xs font-black text-beige-900 truncate',
                text: item.host,
              }),
              el('span', {
                className: 'text-[11px] font-bold text-beige-700 truncate',
                text: item.displayLabel,
              }),
            ],
          }),
        ],
      }),
      el('span', {
        className: 'shrink-0 text-nashi-700 inline-flex items-center gap-1 text-[11px] font-black',
        children: [el('span', { text: '開く' }), makeExternalLinkSvg()],
      }),
    ],
  });
  a.addEventListener('click', (e) => e.stopPropagation());
  return a;
}

/**
 * 本文テキスト内のURLから最大2件までのプレビューカード群（YouTubeサムネ＆再生カード / 一般リンクカード）を生成
 */
export function buildUrlPreviewCards(text: string, options?: { compact?: boolean; maxCards?: number }): HTMLElement | null {
  const links = extractDetectedLinks(text);
  if (links.length === 0) return null;

  const maxCards = options?.maxCards ?? 2;
  const wrap = el('div', { className: 'mt-1 flex flex-col gap-2' });

  for (const item of links.slice(0, maxCards)) {
    if (item.youtube) {
      wrap.appendChild(buildYouTubePreviewCard(item.youtube, options?.compact));
    } else {
      wrap.appendChild(buildGenericLinkCard(item));
    }
  }
  return wrap;
}
