-- 0008_changelog_v1_2_0.sql
-- v1.2.0 更新履歴エントリ（ダークモード・絵文字・画像拡大・リアルタイム更新・アーカイブ詳細拡大・毎日20時定期便・軽量化）

INSERT INTO public.changelogs (version, release_date_jst, title, items, is_published)
VALUES (
  'v1.2.0',
  (now() AT TIME ZONE 'Asia/Tokyo')::DATE,
  'ダークモード・絵文字・画像拡大・リアルタイム更新＆アーカイブ詳細ビューの追加',
  '[
    {"category": "新機能", "text": "目に優しいダークモードを追加しました。ヘッダーやメニューからワンタップで切り替えでき、透過の手書き文字もくっきり表示されます。"},
    {"category": "新機能", "text": "付箋や画像のひとこと入力欄に、ワンタップで使える5カテゴリの絵文字パレットを追加しました（定期便画像でも絵文字が描画されます）。"},
    {"category": "新機能", "text": "貼られている画像や手書きイラストを大きく表示できる拡大モーダルを追加しました（確認バーの「拡大して見る」または2回タップで開きます）。"},
    {"category": "新機能", "text": "リアルタイム自動更新に対応し、他のメンバーが貼った投稿がページを開いたまま自動でボードへ反映されるようになりました。"},
    {"category": "新機能", "text": "過去ボードのアーカイブを「一覧から選択」＆「1枚ずつ最大300%まで拡大・ドラッグ移動」して細かい投稿までじっくり見返せるように強化しました。"},
    {"category": "改善", "text": "Discordへの定期スナップショット投稿＆アーカイブ保存を「毎日 20:00」の自動実行にアップデートしました。"},
    {"category": "改善", "text": "画像のWebP自動軽量圧縮とボードの差分追加描画を導入し、今後たくさんの画像が貼られてもサクサク軽く動くように最適化しました。"},
    {"category": "修正", "text": "スマホで手書き中や仮配置ドラッグ中に、ブラウザの長押しメニュー（コピー等）が出てしまう問題を修正しました。"}
  ]'::jsonb,
  TRUE
)
ON CONFLICT (version) DO UPDATE
SET
  release_date_jst = EXCLUDED.release_date_jst,
  title = EXCLUDED.title,
  items = EXCLUDED.items,
  is_published = EXCLUDED.is_published;
