// src/utils/modernUi.ts
// ブラウザ標準API（ネイティブ <dialog> / View Transitions API / Popover API）の軽量ラッパー
// 外部ライブラリを追加せず、非対応ブラウザへのフォールバックと a11y を統一管理する

let cachedDisplayTransitionSupport: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (cachedDisplayTransitionSupport !== undefined) return cachedDisplayTransitionSupport;
  if (
    typeof window === 'undefined' ||
    !window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
    !document.body
  ) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  void getComputedStyle(probe).display;
  probe.style.display = 'none';
  cachedDisplayTransitionSupport = getComputedStyle(probe).display === 'block';
  probe.remove();
  return cachedDisplayTransitionSupport;
}

function supportsTopLayerExit(): boolean {
  return Boolean(
    typeof window !== 'undefined' &&
      window.CSS?.supports?.('overlay', 'auto') &&
      canTransitionDisplay(),
  );
}

let uidCounter = 0;
export function nextUiId(prefix: string): string {
  uidCounter += 1;
  return `${prefix}-${uidCounter}`;
}

export interface NativeDialogOptions {
  /** ダイアログ要素へ付与する追加クラス（panelサイズや種類など） */
  className?: string;
  /** 右端スライドドロワー表示にするか */
  variant?: 'modal' | 'drawer';
  /** closedby 属性（既定: 'any' で外側クリック＋Esc閉じ） */
  closedby?: 'any' | 'closerequest' | 'none';
  /** 見出し要素のID（aria-labelledby に設定） */
  labelledBy?: string;
  /** 見出しIDが無い場合のアクセシブル名 */
  ariaLabel?: string;
  /** 閉じた際に必ず1回だけ呼ばれるクリーンアップ（キャンセル含む） */
  onClose?: (reason: 'submit' | 'dismiss') => void;
}

export interface NativeDialogHandle {
  dialog: HTMLDialogElement;
  close: (reason?: 'submit' | 'dismiss') => void;
  show: () => void;
}

/**
 * ネイティブ <dialog> モーダル／ドロワーを生成・表示する。
 * - showModal() によるトップレイヤー描画・フォーカストラップ・Esc閉じ・起動元へのフォーカス復帰を標準利用
 * - Safari 等 closedby 非対応ブラウザでは pointerdown/pointerup 座標判定で安全にライトディスミスを補完
 * - 終了アニメーション非対応環境でも data-closing + getAnimations() で滑らかに閉じてから DOM を破棄
 */
export function createNativeDialog(options: NativeDialogOptions = {}): NativeDialogHandle {
  const variant = options.variant ?? 'modal';
  const closedby = options.closedby ?? 'any';

  const dialog = document.createElement('dialog');
  const baseClass =
    variant === 'drawer' ? 'nashi-dialog nashi-dialog--drawer' : 'nashi-dialog';
  dialog.className = options.className ? `${baseClass} ${options.className}` : baseClass;

  if (closedby) {
    dialog.setAttribute('closedby', closedby);
  }
  if (options.labelledBy) {
    dialog.setAttribute('aria-labelledby', options.labelledBy);
  } else if (options.ariaLabel) {
    dialog.setAttribute('aria-label', options.ariaLabel);
  }

  let closed = false;
  let closing = false;
  let closeReason: 'submit' | 'dismiss' = 'dismiss';

  const finalizeCleanup = () => {
    if (closed) return;
    closed = true;
    options.onClose?.(closeReason);
    if (dialog.isConnected) {
      dialog.remove();
    }
  };

  const close = (reason: 'submit' | 'dismiss' = 'dismiss') => {
    if (closed || closing) return;
    closing = true;
    closeReason = reason;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (!dialog.open) {
      finalizeCleanup();
      return;
    }

    if (prefersReduced || supportsTopLayerExit()) {
      dialog.close();
      return;
    }

    dialog.setAttribute('data-closing', '');
    const anims = typeof dialog.getAnimations === 'function'
      ? dialog.getAnimations({ subtree: true })
      : [];
    if (anims.length === 0) {
      dialog.removeAttribute('data-closing');
      dialog.close();
      return;
    }

    void Promise.race([
      Promise.allSettled(anims.map((a) => a.finished)),
      new Promise<void>((resolve) => window.setTimeout(resolve, 260)),
    ]).then(() => {
      if (closed) return;
      dialog.removeAttribute('data-closing');
      if (dialog.open) {
        dialog.close();
      } else {
        finalizeCleanup();
      }
    });
  };

  // Esc 等のネイティブキャンセルも終了アニメ＆クリーンアップ経路へ統一
  dialog.addEventListener('cancel', (e) => {
    if (closedby === 'none') {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    close('dismiss');
  });

  dialog.addEventListener('close', () => {
    // 遷移アニメーション完了後にDOMを除去（allow-discrete 対応環境でのフェードアウトを考慮）
    if (supportsTopLayerExit() && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      const anims = typeof dialog.getAnimations === 'function' ? dialog.getAnimations() : [];
      if (anims.length > 0) {
        void Promise.race([
          Promise.allSettled(anims.map((a) => a.finished)),
          new Promise<void>((resolve) => window.setTimeout(resolve, 260)),
        ]).then(() => finalizeCleanup());
        return;
      }
    }
    finalizeCleanup();
  });

  // Safari 等 closedby 非対応ブラウザ向けライトディスミス補完
  if (closedby === 'any' && !('closedBy' in HTMLDialogElement.prototype)) {
    const isOutside = (e: PointerEvent): boolean => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = isOutside(e);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && isOutside(e)) {
        pressedOutside = false;
        close('dismiss');
      }
    });
  }

  const show = () => {
    if (!dialog.isConnected) {
      document.body.appendChild(dialog);
    }
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  };

  return { dialog, close, show };
}

let activeViewTransitionTarget: HTMLElement | null = null;

/**
 * View Transitions API の安全ラッパー（プログレッシブ・エンハンスメント）。
 * - targetEl が指定された場合、遷移中のみ単一要素へ view-transition-name を付与して重複エラーを防ぐ
 * - 非対応ブラウザや prefers-reduced-motion: reduce 環境では即時に DOM を更新する
 */
export function runViewTransition(
  updateDom: () => void,
  targetEl?: HTMLElement | null,
): void {
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const docWithVt = document as Document & {
    startViewTransition?: (cb: () => void) => {
      ready?: Promise<void>;
      finished?: Promise<void>;
    };
  };

  if (prefersReduced || typeof docWithVt.startViewTransition !== 'function') {
    updateDom();
    return;
  }

  // 進行中のトランジション名が残っていれば先にクリアして重複を防止
  if (activeViewTransitionTarget) {
    activeViewTransitionTarget.style.viewTransitionName = '';
    activeViewTransitionTarget = null;
  }

  const assignedTarget = targetEl && targetEl.isConnected ? targetEl : null;
  if (assignedTarget) {
    assignedTarget.style.viewTransitionName = 'nashi-mode-stage';
    activeViewTransitionTarget = assignedTarget;
  }

  try {
    const transition = docWithVt.startViewTransition(() => {
      updateDom();
    });
    transition?.ready?.catch(() => {});
    transition?.finished
      ?.catch(() => {})
      .finally(() => {
        if (assignedTarget && activeViewTransitionTarget === assignedTarget) {
          assignedTarget.style.viewTransitionName = '';
          activeViewTransitionTarget = null;
        }
      });
  } catch {
    if (assignedTarget) {
      assignedTarget.style.viewTransitionName = '';
      if (activeViewTransitionTarget === assignedTarget) {
        activeViewTransitionTarget = null;
      }
    }
    updateDom();
  }
}

/**
 * ネイティブ Popover API（popover="auto"）をボタンへ接続する。
 * 非対応環境でもクリック開閉・外側クリック閉じ・Esc閉じが機能する軽量フォールバック付き。
 */
export function wirePopoverTrigger(
  trigger: HTMLButtonElement,
  popoverEl: HTMLElement,
): void {
  if (!popoverEl.id) {
    popoverEl.id = nextUiId('nashi-pop');
  }
  popoverEl.classList.add('nashi-popover');
  popoverEl.setAttribute('popover', 'auto');
  trigger.setAttribute('popovertarget', popoverEl.id);
  trigger.setAttribute('aria-controls', popoverEl.id);
  trigger.setAttribute('aria-expanded', 'false');

  const supportsNative = Object.hasOwn(HTMLElement.prototype, 'popover');

  const positionFallbackIfNeeded = () => {
    if (typeof window === 'undefined') return;
    if (window.CSS?.supports?.('position-area', 'block-end')) return;
    const rect = trigger.getBoundingClientRect();
    const popRect = popoverEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 10;
    const width = popRect.width || 280;
    const height = popRect.height || 120;

    let top = rect.bottom + 8;
    if (top + height > vh - margin) {
      top = Math.max(margin, rect.top - height - 8);
    }
    let left = rect.right - width;
    if (left < margin) left = margin;
    if (left + width > vw - margin) left = Math.max(margin, vw - width - margin);

    popoverEl.style.top = `${Math.round(top)}px`;
    popoverEl.style.left = `${Math.round(left)}px`;
  };

  if (supportsNative) {
    popoverEl.addEventListener('toggle', (ev) => {
      const state = (ev as Event & { newState?: string }).newState;
      const isOpen = state === 'open';
      trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      if (isOpen) {
        requestAnimationFrame(positionFallbackIfNeeded);
      }
    });
    return;
  }

  // Popover 非対応ブラウザ向けフォールバック
  popoverEl.hidden = true;
  const closeFallback = () => {
    popoverEl.hidden = true;
    popoverEl.classList.remove('is-fallback-open');
    trigger.setAttribute('aria-expanded', 'false');
  };

  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    const nextOpen = popoverEl.hidden;
    if (nextOpen) {
      popoverEl.hidden = false;
      popoverEl.classList.add('is-fallback-open');
      trigger.setAttribute('aria-expanded', 'true');
      requestAnimationFrame(positionFallbackIfNeeded);
    } else {
      closeFallback();
    }
  });

  document.addEventListener('click', (e) => {
    if (popoverEl.hidden) return;
    const target = e.target as Node | null;
    if (target && !popoverEl.contains(target) && !trigger.contains(target)) {
      closeFallback();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !popoverEl.hidden) {
      closeFallback();
      trigger.focus();
    }
  });
}
