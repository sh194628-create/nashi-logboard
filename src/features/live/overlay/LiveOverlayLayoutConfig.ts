// src/features/live/overlay/LiveOverlayLayoutConfig.ts
// 【仮実装・デザイン差し替え用設定ファイル】
// 梨Live OBS透過オーバーレイの配置領域・サイズ・フォント・表示件数定義
// ※ 後からデザイン・フォントサイズ・配置領域を変更する際は、このファイルと src/styles/live-overlay.css のみを編集すれば完了する疎結合構造です。

export interface LiveOverlayLayoutSpec {
  /** 画面内のコメント配置アンカー（'bottom-left' | 'bottom-right' | 'top-left' | 'top-right'） */
  anchorPosition: 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right';
  /** コメント欄の最大幅 (px) */
  columnMaxWidthPx: number;
  /** 画面端からの余白 (px) */
  viewportPaddingPx: number;
  /** 画面上に同時表示する最大アイテム数 */
  maxVisibleItems: number;
  /** 各コメントの自動フェードアウト秒数（0 にすると常時表示） */
  autoHideAfterSeconds: number;
  /** 名前フォントサイズ (px) */
  authorFontSizePx: number;
  /** コメント本文フォントサイズ (px) */
  bodyFontSizePx: number;
  /** カード間の縦スペース (px) */
  itemGapPx: number;
  /** 上部に小さくON AIRステータスピルを表示するか */
  showStatusPill: boolean;
  /** Broadcast接続中の省エネ補完ポーリング間隔 (ミリ秒・45秒で無料枠を大幅節約) */
  fallbackPollIntervalMs: number;
}

export const DEFAULT_LIVE_OVERLAY_LAYOUT: LiveOverlayLayoutSpec = {
  anchorPosition: 'bottom-left',
  columnMaxWidthPx: 420,
  viewportPaddingPx: 20,
  maxVisibleItems: 8,
  autoHideAfterSeconds: 45,
  authorFontSizePx: 14,
  bodyFontSizePx: 17,
  itemGapPx: 10,
  showStatusPill: true,
  fallbackPollIntervalMs: 45_000,
};
