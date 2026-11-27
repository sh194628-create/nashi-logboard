-- 0010_changelog_v1_3_0.sql
-- v1.3.0 更新履歴エントリ（GIFアニメ投稿・閲覧時ボード拡大移動・スマホメニュー改善・免責表記追加）

INSERT INTO public.changelogs (version, release_date_jst, title, items, is_published)
VALUES (
  'v1.3.0',
  (now() AT TIME ZONE 'Asia/Tokyo')::DATE,
  'GIFアニメ投稿対応＆ボード閲覧ズーム機能の追加',
  '[
    {"category": "新機能", "text": "動くGIFアニメーション画像（最大3MB）の投稿に対応しました。ボード上でも拡大モーダルでもアニメーションのまま表示されます。"},
    {"category": "新機能", "text": "通常閲覧時にボードを100%〜300%まで拡大・ドラッグ移動して見られる機能を追加しました（スマホ2本指ピンチ・PCホイール対応、投稿時は自動で100%固定に戻ります）。"},
    {"category": "改善", "text": "スマホ画面のヘッダーメニューを、すっきり押しやすい3本線（ハンバーガーメニュー）アイコンに変更しました。"},
    {"category": "改善", "text": "ログイン画面およびサイト内に、投稿内容に関する免責事項の案内を明記しました。"}
  ]'::jsonb,
  TRUE
)
ON CONFLICT (version) DO UPDATE
SET
  release_date_jst = EXCLUDED.release_date_jst,
  title = EXCLUDED.title,
  items = EXCLUDED.items,
  is_published = EXCLUDED.is_published;
