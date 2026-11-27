-- 0006_changelog_v1_1_0.sql
-- v1.1.0 更新履歴エントリの追加（定期便リンクボタン・差分描画による操作感改善・各種修正）

INSERT INTO public.changelogs (version, release_date_jst, title, items, is_published)
VALUES (
  'v1.1.0',
  (now() AT TIME ZONE 'Asia/Tokyo')::DATE,
  'Discord定期便リンクボタン追加＆ボード操作感ブラッシュアップ',
  '[
    {"category": "新機能", "text": "週2回のDiscord定期便メッセージに、ワンタップでボードへ移動できる「🍐 梨LogBoard を開く ↗」リンクボタンを追加しました。"},
    {"category": "改善", "text": "画面の差分更新方式を導入し、仮配置中の傾きスライダー・ひとこと編集やクールタイム中の描画をより滑らかに改善しました。"},
    {"category": "修正", "text": "投稿確定時のスタンプ演出で傾き角度（±15°）がそのまま維持されるように修正しました。"},
    {"category": "修正", "text": "複数行の画像ひとことキャプション表示と、定期スナップショットPNG合成のレイアウト一致精度を向上しました。"},
    {"category": "セキュリティ", "text": "Discordログイン復帰時のセッション処理およびエラー案内表示を強化しました。"}
  ]'::jsonb,
  TRUE
)
ON CONFLICT (version) DO UPDATE
SET
  release_date_jst = EXCLUDED.release_date_jst,
  title = EXCLUDED.title,
  items = EXCLUDED.items,
  is_published = EXCLUDED.is_published;
