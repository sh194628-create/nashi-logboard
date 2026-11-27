-- 0010_changelog_v1_3_0.sql
-- v1.3.0 更新履歴エントリ（GIF投稿・閲覧ズーム・スマホメニュー・免責表記・ストレージ容量自動最適化）

INSERT INTO public.changelogs (version, release_date_jst, title, items, is_published)
VALUES (
  'v1.3.0',
  (now() AT TIME ZONE 'Asia/Tokyo')::DATE,
  'GIFアニメ投稿・ボード閲覧ズーム＆長期運用向け容量最適化の追加',
  '[
    {"category": "新機能", "text": "動くGIFアニメーション画像（最大3MB）の投稿に対応しました。ボード上でも拡大モーダルでもアニメーションのまま表示されます。"},
    {"category": "新機能", "text": "通常閲覧時にボードを100%〜300%まで拡大・ドラッグ移動して見られる機能を追加しました（スマホ2本指ピンチ・PCホイール対応、投稿時は自動で100%固定に戻ります）。"},
    {"category": "改善", "text": "長期運用でも容量を圧迫しないよう、毎日のアーカイブ画像を軽量なWebP形式で保存し、完全に下へ埋もれた古い画像データを自動整理する仕組みを導入しました。"},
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
