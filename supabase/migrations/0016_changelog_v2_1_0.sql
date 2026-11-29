-- 0016_changelog_v2_1_0.sql
-- v2.1.0 大型拡張アップデート更新履歴（終われまテン・ナシパク・タマコロ改名・Lv1〜100全200種報酬・Portal全体容量モニター・定期画像一致修正）

INSERT INTO public.changelogs (version, release_date_jst, title, items, is_published)
VALUES (
  'v2.1.0',
  (now() AT TIME ZONE 'Asia/Tokyo')::DATE,
  '大型拡張：新ゲーム『終われまテン』『ナシパク』追加・『タマコロ』改名＆Lv.1〜100報酬実装！',
  '[
    {"system": "梨Arcade", "category": "新機能", "text": "2〜最大20人で同時プレイできる『一致するまで終われまテン』を追加しました！全8ジャンル260問超のお題にテキストまたは手書きイラストで回答し、全員一致を目指せます。"},
    {"system": "梨Arcade", "category": "新機能", "text": "4体の個性派ライバルを避けながら梨ドットを集める2Dアクション『ナシパク』を追加しました！エンドレスのスコアアタックと、1ステージ最速を競うタイムアタックの2モードで遊べます。"},
    {"system": "梨Arcade", "category": "改善", "text": "3Dボールランナーの名称を『タマコロ』にリニューアルし、ボールスキンや走行トレイル（軌跡）の着せ替えに対応しました（従来のハイスコア記録はそのまま引き継がれます）。"},
    {"system": "共通", "category": "新機能", "text": "梨LogBoard・梨Arcadeそれぞれに「Lv.1〜100 全段階報酬＆着せ替えシステム（合計200種）」を導入しました！称号バッジ・アイコン枠・ネーム装飾・各ゲーム専用スキン・ボード新デコが毎レベル解放されます。"},
    {"system": "梨Portal", "category": "新機能", "text": "「総合梨ランク」「次のレベル報酬プレビュー」および、システム別の内訳がひと目でわかる「サーバー全体のストレージ・データ使用状況モニター」を追加しました。"},
    {"system": "梨LogBoard", "category": "新機能", "text": "レベル報酬として方眼紙・クラフト紙・黒板・夜空・ホログラム付箋や、35mmフィルム・木目・金箔額縁・レインボーペンなど多数の新デコレーションを追加しました。"},
    {"system": "梨LogBoard", "category": "修正", "text": "毎日20時の定期スナップショット画像で、付箋・キャプションの枠線幅や禁則処理による改行位置・カードサイズが実際のボード表示と完全一致するよう修正しました。"}
  ]'::jsonb,
  TRUE
)
ON CONFLICT (version) DO UPDATE
SET
  release_date_jst = EXCLUDED.release_date_jst,
  title = EXCLUDED.title,
  items = EXCLUDED.items,
  is_published = EXCLUDED.is_published;
