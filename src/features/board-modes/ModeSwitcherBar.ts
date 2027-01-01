// src/features/board-modes/ModeSwitcherBar.ts
// 梨LogBoard 3モード切替UI（通常モード / セットログモード / Twitterモード）
// 完全オリジナルインラインSVGアイコン＆ベージュ・セージグリーン・深緑デザイン調和

import type { DraftPost, LogboardViewMode } from '../../types/models';
import { el, svgEl } from '../../utils/dom';

function makeBoardIcon(): SVGSVGElement {
  return svgEl('svg', {
    className: 'w-4 h-4 shrink-0',
    attrs: {
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2.1',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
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
    className: 'w-4 h-4 shrink-0',
    attrs: {
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2.1',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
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
    className: 'w-4 h-4 shrink-0',
    attrs: {
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2.1',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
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

let pendingKeyboardFocusMode: LogboardViewMode | null = null;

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
    count: number;
    sub: string;
    icon: () => SVGSVGElement;
  }> = [
    {
      id: 'normal',
      label: '通常モード',
      mobileLabel: '通常',
      count: params.totalCount,
      sub: '全投稿ボード',
      icon: makeBoardIcon,
    },
    {
      id: 'setlog',
      label: 'セットログ',
      mobileLabel: 'セットログ',
      count: params.setlogTodayCount,
      sub: '本日4:00〜',
      icon: makeCameraGridIcon,
    },
    {
      id: 'twitter',
      label: 'Twitterモード',
      mobileLabel: 'Twitter',
      count: params.twitterCount,
      sub: 'つぶやきTL',
      icon: makeTimelineIcon,
    },
  ];

  const tabsRow = el('div', {
    className:
      'w-full max-w-3xl mx-auto rounded-2xl bg-beige-200/90 border border-beige-300 p-1 grid grid-cols-3 gap-1 shadow-sm',
    attrs: {
      role: 'tablist',
      'aria-label': '梨LogBoard 表示モード切替',
    },
  });

  const tabButtons: Array<{ mode: LogboardViewMode; btn: HTMLButtonElement }> = [];
  let activeButtonToFocus: HTMLButtonElement | null = null;

  for (const m of modes) {
    const active = params.activeMode === m.id;
    const lockedByDraft = isPlacingDraft && m.id !== 'normal';

    const btn = el('button', {
      className: active
        ? 'nashi-btn-transition min-h-[44px] sm:min-h-[42px] rounded-xl bg-nashi-700 text-white px-2 sm:px-3 py-1.5 text-xs font-black shadow-sm flex items-center justify-center gap-1.5 whitespace-nowrap min-w-0'
        : 'nashi-btn-transition min-h-[44px] sm:min-h-[42px] rounded-xl bg-transparent hover:bg-beige-50/90 text-beige-900 px-2 sm:px-3 py-1.5 text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap min-w-0 disabled:opacity-45 disabled:cursor-not-allowed',
      attrs: {
        type: 'button',
        role: 'tab',
        'aria-selected': active ? 'true' : 'false',
        tabindex: active ? '0' : '-1',
      },
      children: [
        m.icon(),
        el('div', {
          className: 'flex flex-col items-start leading-tight min-w-0',
          children: [
            el('div', {
              className: 'flex items-center gap-1 min-w-0',
              children: [
                el('span', { className: 'sm:hidden truncate', text: m.mobileLabel }),
                el('span', { className: 'hidden sm:inline truncate', text: m.label }),
                el('span', {
                  className: active
                    ? 'rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] font-black leading-none text-white tabular-nums'
                    : 'rounded-full bg-beige-300/70 px-1.5 py-0.5 text-[10px] font-bold leading-none text-beige-800 tabular-nums',
                  text: String(m.count),
                }),
              ],
            }),
            el('span', {
              className: active
                ? 'hidden sm:inline text-[11px] font-bold text-[#E8F8DC] truncate'
                : 'hidden sm:inline text-[11px] font-medium text-beige-700 truncate',
              text: m.sub,
            }),
          ],
        }),
      ],
    });

    if (lockedByDraft) {
      btn.disabled = true;
      btn.title = '通常ボードへの手動配置を確定またはキャンセルするとモードを切り替えられます';
    } else {
      btn.addEventListener('click', () => {
        if (params.activeMode !== m.id) {
          params.onSelectMode(m.id);
        }
      });
    }

    if (active && pendingKeyboardFocusMode === m.id) {
      activeButtonToFocus = btn;
    }

    tabButtons.push({ mode: m.id, btn });
    tabsRow.appendChild(btn);
  }

  if (activeButtonToFocus) {
    pendingKeyboardFocusMode = null;
    const focusTarget = activeButtonToFocus;
    window.requestAnimationFrame(() => {
      if (focusTarget.isConnected) {
        focusTarget.focus();
      }
    });
  }

  // WAI-ARIA Tabs 仕様に沿った左右矢印キー・Home/End キーボード移動（再描画後もフォーカスを維持）
  tabsRow.addEventListener('keydown', (e) => {
    const enabled = tabButtons.filter((entry) => !entry.btn.disabled);
    if (enabled.length <= 1) return;
    const currentIdx = enabled.findIndex((entry) => entry.btn === document.activeElement);
    if (currentIdx === -1) return;

    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (currentIdx + 1) % enabled.length;
    else if (e.key === 'ArrowLeft') nextIdx = (currentIdx - 1 + enabled.length) % enabled.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = enabled.length - 1;

    if (nextIdx !== -1) {
      e.preventDefault();
      const next = enabled[nextIdx];
      pendingKeyboardFocusMode = next.mode;
      next.btn.focus();
      if (params.activeMode !== next.mode) {
        params.onSelectMode(next.mode);
      }
    }
  });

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
        'w-full max-w-3xl mx-auto mt-1.5 rounded-xl bg-nashi-50 border-2 border-nashi-400 px-3.5 py-2 text-xs font-black text-nashi-800 flex items-center justify-between gap-2 flex-wrap shadow-sm',
      attrs: { role: 'status' },
      children: [
        el('span', {
          text: `${modeLabel} を通常ボードへ手動配置中：好きな位置へドラッグして下の「ここに決定！」を押してください`,
        }),
      ],
    });
  }

  return el('div', {
    className: 'w-full px-1 sm:px-3 pt-1.5 shrink-0',
    children: [tabsRow, placementBanner],
  });
}
