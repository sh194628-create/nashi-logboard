// src/features/board-modes/ModeSwitcherBar.ts
// 梨LogBoard 3モード切替UI（通常モード / セットログモード / Twitterモード）
// 完全オリジナルインラインSVGアイコン＆ベージュ・緑デザイン調和

import type { DraftPost, LogboardViewMode } from '../../types/models';
import { el, svgEl } from '../../utils/dom';

function makeBoardIcon(): SVGSVGElement {
  return svgEl('svg', {
    className: 'w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0',
    attrs: {
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2.2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    },
    children: [
      svgEl('rect', { attrs: { x: '3', y: '3', width: '18', height: '18', rx: '3' } }),
      svgEl('rect', { attrs: { x: '7', y: '7', width: '5', height: '5', rx: '1' } }),
      svgEl('rect', { attrs: { x: '13', y: '12', width: '4', height: '5', rx: '1' } }),
    ],
  });
}

function makeCameraGridIcon(): SVGSVGElement {
  return svgEl('svg', {
    className: 'w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0',
    attrs: {
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2.2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    },
    children: [
      svgEl('path', {
        attrs: {
          d: 'M4 7h3l2-2h6l2 2h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z',
        },
      }),
      svgEl('circle', { attrs: { cx: '12', cy: '13', r: '3.5' } }),
    ],
  });
}

function makeTimelineIcon(): SVGSVGElement {
  return svgEl('svg', {
    className: 'w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0',
    attrs: {
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2.2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    },
    children: [
      svgEl('path', {
        attrs: {
          d: 'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z',
        },
      }),
    ],
  });
}

export function renderModeSwitcherBar(params: {
  activeMode: LogboardViewMode;
  draft: DraftPost | null;
  totalCount: number;
  setlogTodayCount: number;
  twitterCount: number;
  onSelectMode: (mode: LogboardViewMode) => void;
}): HTMLElement {
  const isPlacingDraft = Boolean(params.draft);

  const modes: Array<{
    id: LogboardViewMode;
    label: string;
    mobileLabel: string;
    sub: string;
    icon: () => SVGSVGElement;
  }> = [
    {
      id: 'normal',
      label: '通常モード',
      mobileLabel: '通常',
      sub: `全投稿キャンバス (${params.totalCount})`,
      icon: makeBoardIcon,
    },
    {
      id: 'setlog',
      label: 'セットログ',
      mobileLabel: 'セットログ',
      sub: `4:00切替・本日 (${params.setlogTodayCount})`,
      icon: makeCameraGridIcon,
    },
    {
      id: 'twitter',
      label: 'Twitterモード',
      mobileLabel: 'Twitter',
      sub: `つぶやきTL (${params.twitterCount})`,
      icon: makeTimelineIcon,
    },
  ];

  const tabsRow = el('div', {
    className:
      'w-full max-w-3xl mx-auto rounded-2xl bg-beige-200/85 border border-beige-300 p-1 grid grid-cols-3 gap-1',
  });

  for (const m of modes) {
    const active = params.activeMode === m.id;
    const btn = el('button', {
      className: active
        ? 'rounded-xl bg-nashi-700 text-white px-1.5 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-black shadow-sm flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap min-w-0 transition'
        : 'rounded-xl bg-transparent hover:bg-beige-50/80 text-beige-900 px-1.5 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap min-w-0 transition disabled:opacity-45 disabled:cursor-not-allowed',
      attrs: {
        type: 'button',
        'aria-pressed': active ? 'true' : 'false',
      },
      children: [
        m.icon(),
        el('div', {
          className: 'flex flex-col items-start leading-tight min-w-0',
          children: [
            el('span', { className: 'sm:hidden truncate', text: m.mobileLabel }),
            el('span', { className: 'hidden sm:inline truncate', text: m.label }),
            el('span', {
              className: active
                ? 'hidden sm:inline text-[10px] font-bold text-[#E8F8DC] truncate'
                : 'hidden sm:inline text-[10px] font-bold text-beige-700 truncate',
              text: m.sub,
            }),
          ],
        }),
      ],
    });
    if (isPlacingDraft && m.id !== 'normal') {
      btn.disabled = true;
      btn.title = '通常ボードへの手動配置を確定またはキャンセルするとモードを切り替えられます';
    } else {
      btn.addEventListener('click', () => {
        if (params.activeMode !== m.id) {
          params.onSelectMode(m.id);
        }
      });
    }
    tabsRow.appendChild(btn);
  }

  let placementBanner: HTMLElement | null = null;
  if (params.draft && params.draft.boardMode && params.draft.boardMode !== 'normal') {
    const modeLabel =
      params.draft.boardMode === 'setlog'
        ? `📷 セットログ（${params.draft.capturedTimeLabel ?? '撮影時刻確定済み'}）`
        : params.draft.boardMode === 'setlog_reply'
          ? params.draft.replyToPostId
            ? `💬 セットログ返信（↩ ${params.draft.replyToAuthor ?? 'メンバー'}さんへ — オレンジ点滅枠が返信元の写真です）`
            : `💬 セットログ返信（↩ ${params.draft.replyToAuthor ?? 'メンバー'}さんの枠へ）`
          : params.draft.replyToAuthor
            ? `💬 Twitterモード返信（↩ ${params.draft.replyToAuthor}さんへ — オレンジ点滅枠が返信元です）`
            : '💬 Twitterモード投稿';

    placementBanner = el('div', {
      className:
        'w-full max-w-3xl mx-auto mt-1 rounded-xl bg-nashi-100 border border-nashi-400 px-3 py-1.5 text-[11px] sm:text-xs font-black text-nashi-800 flex items-center justify-between gap-2 flex-wrap',
      children: [
        el('span', {
          text: `${modeLabel} を通常ボードへ手動配置中：好きな位置へドラッグして下の「ここに決定！」を押してください`,
        }),
      ],
    });
  }

  return el('div', {
    className: 'w-full px-1 sm:px-3 pt-1 shrink-0',
    children: [tabsRow, placementBanner],
  });
}
