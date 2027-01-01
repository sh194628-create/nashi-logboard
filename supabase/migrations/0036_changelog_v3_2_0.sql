-- 0036_changelog_v3_2_0.sql
-- 梨Inc. v3.2.0 アップデート更新履歴
-- 全アプリ UI / アクセシビリティ刷新、モダンWeb標準対応、梨Live配信スタジオ＆OBSオーバーレイ連携、iPhone互換性・CI改善

INSERT INTO public.changelogs (version, release_date_jst, title, items, is_published)
VALUES (
  'v3.2.0',
  (now() AT TIME ZONE 'Asia/Tokyo')::DATE,
  '梨Inc. v3.2.0 アップデート：全アプリUI＆アクセシビリティ全面刷新・モダンWeb標準対応・梨Live配信スタジオ＆OBS連携！',
  '[
    {"system": "梨LogBoard", "category": "改善", "text": "ヘッダー・梨Portal導線・モード切替タブ（通常ボード／セットログ／Twitterモード）の見た目と余白を刷新し、矢印キーによるタブ移動と View Transitions API によるなめらかな表示切替に対応しました。"},
    {"system": "梨LogBoard", "category": "改善", "text": "ズーム操作バー・仮配置ツールバー・インスペクトバー・投稿モーダル（テキスト／画像／手書き）・アーカイブ・ライトボックス・セットログ（カメラ／スライドショー）・Twitterモードの操作性と視認性を統一ブラッシュアップしました。"},
    {"system": "梨LogBoard", "category": "改善", "text": "定期アーカイブのDiscord送信フローを安定化し、新規投稿がない日は不要な定期送信をスキップするよう改善しました。"},
    {"system": "梨Portal", "category": "改善", "text": "ヘッダーデザインと余白を全アプリ共通トーンへ統一し、アプリカード・報酬確認・初期表示設定ボタンの視認性とスマホ44pxタップ操作性を向上しました。"},
    {"system": "梨Live", "category": "新機能", "text": "視聴者デフォルト画面を統一し、メンバー別配信スタジオの排他ロック機能とスチームパンク調OBS透過オーバーレイ連携に対応しました。"},
    {"system": "梨Live", "category": "改善", "text": "ヘッダー・梨Portal導線・同期ステータスPopover・配信設定＆配信開始モーダル・配信スタジオ操作バー・サイドパネル切替UIの見た目とキーボード操作性を刷新しました。"},
    {"system": "梨Arcade", "category": "改善", "text": "ロビーヘッダー・筐体操作ボタン・ランキング・実績コレクション・実績解除お祝い・リアルタイム観戦・回答拡大モーダル、および『タマコロ』『ナシパク』『一致するまで終われまテン』各ゲーム画面の操作バー・スクロール・コントラスト・アクセシビリティを改善しました。"},
    {"system": "共通", "category": "改善", "text": "全モーダルおよびスマホメニューをブラウザ標準のネイティブ <dialog> 要素へ刷新し、Escキーや外側タップでの閉じ動作・フォーカス管理・背面スクロール抑止・Popover API による軽量ツールチップを統一導入しました。"},
    {"system": "共通", "category": "改善", "text": "PC・スマホ双方での文字コントラスト（WCAG AA基準）・スマホ44pxタップ領域・高視認キーボードフォーカスリングを全画面で整備し、デザインシステム仕様書（DESIGN.md）を策定しました。"},
    {"system": "共通", "category": "修正", "text": "iPhone / Safari 環境でのページ読み込み時クラッシュ・フリーズおよび互換性の問題を修正しました。"}
  ]'::jsonb,
  TRUE
)
ON CONFLICT (version) DO UPDATE
SET
  release_date_jst = EXCLUDED.release_date_jst,
  title = EXCLUDED.title,
  items = EXCLUDED.items,
  is_published = EXCLUDED.is_published;
