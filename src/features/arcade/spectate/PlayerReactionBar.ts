// src/features/arcade/spectate/PlayerReactionBar.ts
// プレイヤー側：観戦者リアクション控えめ外側表示バー ＆ ワンクリック「集中モード（リアクション表示 ON/OFF）」スイッチ
// ※ ゲーム盤面や操作UI（タッチ領域・仮想十字キー等）に一切被らない外側枠に配置し、pointer-events: none で誤タップを100%防止する

import type { ArcadeReactionEvent, ArcadeSpectatorStampId } from '../../../api/arcadeSpectateApi';
import { clearChildren, el } from '../../../utils/dom';

const FOCUS_MODE_STORAGE_KEY = 'nashi_arcade_focus_mode_v1';

export const ARCADE_STAMP_CATALOG: ReadonlyArray<{
  id: ArcadeSpectatorStampId;
  symbol: string;
  label: string;
}> = [
  { id: 'clap', symbol: '👏', label: 'ナイス！' },
  { id: 'wow', symbol: '😮', label: 'すごい！' },
  { id: 'cheer', symbol: '🔥', label: 'がんばれ！' },
  { id: 'pear', symbol: '🍐', label: '梨神！' },
  { id: 'close', symbol: '🙏', label: 'あぶない！' },
  { id: 'party', symbol: '🎉', label: 'お見事！' },
];

function readInitialFocusMode(): boolean {
  try {
    return localStorage.getItem(FOCUS_MODE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export interface PlayerReactionBarController {
  /** HUDツールバー内に並べるワンクリック集中モード切替ボタン（観戦者数バッジ付き） */
  toggleBtnEl: HTMLButtonElement;
  /** ゲーム盤面の外側に配置する控えめリアクション表示ストリップ（操作阻害ゼロ） */
  outerBarEl: HTMLElement;
  pushReaction: (ev: ArcadeReactionEvent) => void;
  setSpectatorCount: (count: number) => void;
  destroy: () => void;
}

export function createPlayerReactionBar(): PlayerReactionBarController {
  let focusMode = readInitialFocusMode();
  let spectatorCount = 0;
  let activeTimers: number[] = [];

  const toggleBtnEl = el('button', {
    className: 'arcade-nav-btn slope-hud-interactive',
    attrs: {
      type: 'button',
      title: '観戦者のスタンプ・コメント表示をワンクリックでON/OFF（集中モード）できます',
    },
  });

  const outerBarEl = el('div', {
    className:
      'pointer-events-none w-full max-w-2xl mx-auto min-h-[28px] px-2 flex items-center justify-end gap-1.5 overflow-hidden shrink-0 z-10',
  });

  const syncToggleButton = () => {
    const watchPart = spectatorCount > 0 ? ` 👀${spectatorCount}` : '';
    toggleBtnEl.textContent = focusMode
      ? `🔕 集中モード (OFF)${watchPart}`
      : `💬 応援表示: ON${watchPart}`;
    if (focusMode) {
      clearChildren(outerBarEl);
    }
  };

  toggleBtnEl.addEventListener('click', () => {
    focusMode = !focusMode;
    try {
      localStorage.setItem(FOCUS_MODE_STORAGE_KEY, focusMode ? '1' : '0');
    } catch {
      // ignore
    }
    syncToggleButton();
  });

  syncToggleButton();

  return {
    toggleBtnEl,
    outerBarEl,
    setSpectatorCount: (count) => {
      spectatorCount = Math.max(0, count);
      syncToggleButton();
    },
    pushReaction: (ev) => {
      if (focusMode) return;

      const stampMeta = ev.stamp_id
        ? ARCADE_STAMP_CATALOG.find((s) => s.id === ev.stamp_id)
        : null;
      const bodyLabel =
        ev.kind === 'stamp'
          ? `${stampMeta?.symbol ?? '👏'} ${stampMeta?.label ?? ''}`
          : `💬 ${ev.comment_text}`;

      const pill = el('div', {
        className:
          'pointer-events-none rounded-full bg-[#0C2115]/90 border border-[#85C850]/70 px-2.5 py-0.5 text-[11px] font-bold text-[#E8FFAE] shadow flex items-center gap-1.5 max-w-[240px] truncate',
        children: [
          el('span', {
            className: 'text-[#9BD9A8] font-black shrink-0',
            text: `${ev.actor_name}:`,
          }),
          el('span', { className: 'truncate', text: bodyLabel }),
        ],
      });

      while (outerBarEl.childNodes.length >= 3) {
        outerBarEl.removeChild(outerBarEl.firstChild!);
      }
      outerBarEl.appendChild(pill);

      const tid = window.setTimeout(() => {
        pill.remove();
        activeTimers = activeTimers.filter((t) => t !== tid);
      }, 4200);
      activeTimers.push(tid);
    },
    destroy: () => {
      for (const t of activeTimers) window.clearTimeout(t);
      activeTimers = [];
      clearChildren(outerBarEl);
    },
  };
}
