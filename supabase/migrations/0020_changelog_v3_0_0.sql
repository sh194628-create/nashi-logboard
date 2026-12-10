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
    {"system": "共通", "category": "セキュリティ", "text": "外部CDNへの依存を排除して厳格なCSPを維持し、新設した全テーブル・全APIに対してFail-ClosedなRLS・Discordサーバーメンバー認証・サーバー側レート制限を適用しました。"},
    {"system": "共通", "category": "軽量化", "text": "セルフホストWebフォントを.woff2バリアブルフォントへ一本化して配信サイズ・初回CSSを大幅に削減し、各モード画面やモーダルの遅延読み込み（コード分割）とRealtime HTTP Broadcast配信により表示速度と通信効率を最適化しました。"},
    {"system": "共通", "category": "セキュリティ", "text": "梨Liveのギルド内チャンネル実在検証・管理者権限オプション・原子的同期ロック＆レート制限バックオフ、梨Arcade観戦ルームの使い捨てセッショントークン保護、常駐BotのGatewayセッション再開（RESUME）＆指数バックオフ再接続、およびSIL OFL 1.1ライセンス全文同梱に対応しました。"},
    {"system": "共通", "category": "改善", "text": "OBS透過オーバーレイの省エネポーリング間隔調整＆差分スキップ描画、梨Live・梨Arcadeロビーのバックグラウンド同期最適化により、配信PC負荷とサーバー無料枠の消費を大幅に抑えました。"},
    {"system": "梨Live", "category": "改善", "text": "コメントカードと名前色・お祝い通知・OBS透過オーバーレイの配色をライト／ダーク両モード対応＆自動コントラスト補正に調整し、どのフレーム色や名前色に変更しても文字がくっきり読めるようにしました。"},
    {"system": "共通", "category": "改善", "text": "スマホ幅でのヘッダー・3モード切替バー・梨Live入力欄・セットログツールバー・Twitterモード・梨Portal・絵文字パレット・Arcade観戦画面の表記ズレや折り返し崩れを見やすく調整しました。"},
    {"system": "共通", "category": "新機能", "text": "ログイン時に未読のアップデート内容がある場合、自動で「新しいアップデート」ポップアップを表示して最新変更点を確認できるようにしました。"}
  ]'::jsonb,
  TRUE
)
ON CONFLICT (version) DO UPDATE
SET
  release_date_jst = EXCLUDED.release_date_jst,
  title = EXCLUDED.title,
  items = EXCLUDED.items,
  is_published = EXCLUDED.is_published;
