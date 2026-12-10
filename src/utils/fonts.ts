// src/utils/fonts.ts
// バンドル済みセルフホスト Web フォント（Noto Sans JP）の読み込み完了待機ヘルパー
// Web表示とDiscord書き出し画像の文字幅・改行位置を完全一致させるため、描画・計測前に完了を保証する

let fontReadyPromise: Promise<void> | null = null;

export function ensureBoardFontReady(timeoutMs = 3500): Promise<void> {
  if (fontReadyPromise) return fontReadyPromise;

  fontReadyPromise = (async () => {
    if (typeof document === 'undefined' || !('fonts' in document)) return;
    try {
      const loadTasks = Promise.all([
        document.fonts.load('700 24px "Noto Sans JP Variable"', '梨LogBoardあいうえお123ABC'),
        document.fonts.load('700 32px "Noto Sans JP Variable"', '梨LogBoardあいうえお123ABC'),
        document.fonts.load('700 42px "Noto Sans JP Variable"', '梨LogBoardあいうえお123ABC'),
        document.fonts.load('700 18px "Noto Sans JP Variable"', '14:46キャプション'),
        document.fonts.ready,
      ]);

      await Promise.race([
        loadTasks,
        new Promise((resolve) => window.setTimeout(resolve, timeoutMs)),
      ]);
    } catch {
      // フォントAPI例外時は安全に続行
    }
  })();

  return fontReadyPromise;
}
