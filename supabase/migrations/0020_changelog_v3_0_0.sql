-- 0020_changelog_v3_0_0.sql
-- v3.0.0 大型統合アップデート更新履歴（梨Portalハブ化・Web/Discord表示完全一致＆Bot定期投稿・3モード切替・新コンテンツ梨Live・梨Arcadeリアルタイム観戦）

INSERT INTO public.changelogs (version, release_date_jst, title, items, is_published)
VALUES (
  'v3.0.0',
  (now() AT TIME ZONE 'Asia/Tokyo')::DATE,
  '梨Inc. v3.0.0 大型統合アップデート：新コンテンツ「梨Live」・LogBoard 3モード・Arcadeリアルタイム観戦実装！',
  '[
    {"system": "梨Portal", "category": "改善", "text": "全4コンテンツ（梨Portal / 梨LogBoard / 梨Arcade / 梨Live）の移動動線を「梨Portal」ハブ経由に統一し、全画面に「梨Portalへ戻る」導線を配置しました。初期表示ページ設定も全4コンテンツに対応しています。"},
    {"system": "梨LogBoard", "category": "新機能", "text": "「通常モード」「セットログモード」「Twitterモード」の3モード切替を追加しました！どのモードからの投稿・リプライも、最終ステップで通常ボード上の好きな位置へ手動配置して永続記録できます。"},
    {"system": "梨LogBoard", "category": "新機能", "text": "セットログモード（朝4:00リセット・24時間×メンバー並列タイムテーブル）を実装しました。その場でのカメラ撮影限定・EXIF完全削除・シャッター時刻での枠確定・未投稿枠「zzz」一言メモ・ミニスライドショー・スタンプ＆一言コメントに対応しています。"},
    {"system": "梨LogBoard", "category": "新機能", "text": "完全オリジナルUIのTwitterモード（タイムライン＆リプライ）を追加しました。リプライを通常ボードへ手動配置する際は、元の投稿の位置がハイライト＆ガイド線表示されます。"},
    {"system": "梨LogBoard", "category": "改善", "text": "Webフォント（Noto Sans JP）を完全セルフホスト化してWeb表示とDiscord定期投稿画像で同一フォント・同一折り返しに統一し、定期投稿をDiscord Bot経由の高解像度1200×1200直接画像添付＋リンクボタン形式へ強化しました。"},
    {"system": "梨Live", "category": "新機能", "text": "新コンテンツ「梨Live」を追加しました！Discordのボイス（Go Live）／ステージチャンネル監視、指定テキストチャンネルとの双方向コメント連携、配信中の梨LogBoard自動実況、レベルアップ・新記録お祝い通知、Liveレベル＆コメント装飾カスタムに対応しています。"},
    {"system": "梨Live", "category": "新機能", "text": "OBS等のブラウザソースへ重ねられる背景透過オーバーレイ（仮実装・閲覧専用256bitトークンURLの発行／再発行／無効化対応）を追加しました。"},
    {"system": "梨Arcade", "category": "新機能", "text": "ロビーに「現在プレイ中のメンバー」をリアルタイム表示し、『タマコロ』『ナシパク』『一致するまで終われまテン』を軽量データ同期で観戦できる機能と、応援スタンプ＆短文コメント・ワンクリック集中モード（ON/OFF）を追加しました。"},
    {"system": "共通", "category": "セキュリティ", "text": "外部CDNへの依存を排除して厳格なCSPを維持し、新設した全テーブル・全APIに対してFail-ClosedなRLS・Discordサーバーメンバー認証・サーバー側レート制限を適用しました。"}
  ]'::jsonb,
  TRUE
)
ON CONFLICT (version) DO UPDATE
SET
  release_date_jst = EXCLUDED.release_date_jst,
  title = EXCLUDED.title,
  items = EXCLUDED.items,
  is_published = EXCLUDED.is_published;
