-- 0010_changelog_v1_3_0.sql
-- v1.3.0 更新履歴エントリ（GIF投稿・閲覧ズーム・アイコン表示・容量モニター＆最適化・スマホメニュー・免責表記）

INSERT INTO public.changelogs (version, release_date_jst, title, items, is_published)
VALUES (
  'v1.3.0',
  (now() AT TIME ZONE 'Asia/Tokyo')::DATE,
  'GIFアニメ投稿・ボード閲覧ズーム・Discordアイコン表示＆容量管理機能の追加',
  '[
    {"category": "新機能", "text": "動くGIFアニメーション画像（最大3MB）の投稿に対応しました。ボード上でも拡大モーダルでもアニメーションのまま表示されます。"},
    {"category": "新機能", "text": "通常閲覧時にボードを100%〜300%まで拡大・ドラッグ移動して見られる機能を追加しました（スマホ2本指ピンチ・PCホイール対応、投稿時は自動で100%固定に戻ります）。"},
    {"category": "新機能", "text": "ランキング・直近ログ・下部確認バー・画像拡大画面に、各メンバーのDiscordアイコンが表示されるようになりました。"},
    {"category": "新機能", "text": "ボード保存容量のリアルタイム表示と、容量がギリギリ（80%以上）になった際の自動お知らせバナーを追加しました。"},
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
