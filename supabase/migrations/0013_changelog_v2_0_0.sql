-- 0013_changelog_v2_0_0.sql
-- v2.0.0 大型アップデート更新履歴（梨Portal ＆ 梨Arcade・Slope:梨 Edition 公開・システム統合）

INSERT INTO public.changelogs (version, release_date_jst, title, items, is_published)
VALUES (
  'v2.0.0',
  (now() AT TIME ZONE 'Asia/Tokyo')::DATE,
  '大型アップデート：梨Portal（中継ハブ）＆ 梨Arcade（Slope:梨 Edition）公開！',
  '[
    {"system": "梨Portal", "category": "新機能", "text": "各システムへの移動や現在のレベル・経験値進捗をひと目で確認できる中継ハブ「梨Portal」を新設しました。"},
    {"system": "梨Portal", "category": "新機能", "text": "サイトを開いたときに最初に表示するページ（梨LogBoard / 梨Portal / 梨Arcade）を端末ごとに設定できるようになりました。"},
    {"system": "梨Arcade", "category": "新機能", "text": "深夜のゲームセンター風ロビーと立体アーケード筐体UIを備えたミニゲーム空間「梨Arcade」をオープンしました。"},
    {"system": "梨Arcade", "category": "新機能", "text": "第1弾ゲームとして、加速するネオンスロープを転がり障害物や奈落をかわして最長距離を競うオリジナル3Dランナー『Slope:梨 Edition』（PC・スマホ対応）を公開しました。"},
    {"system": "梨Arcade", "category": "新機能", "text": "梨LogBoardとは独立した「Arcadeレベル・XP制度」および、ゲーム別ハイスコア／総合レベルランキング（Discordアイコン表示対応）を追加しました。"},
    {"system": "梨LogBoard", "category": "改善", "text": "PCヘッダーおよびスマホメニューに「梨Portal」への移動ボタンを追加し、Discord定期便のリンクからは常に直接ボードが開くよう対応しました。"},
    {"system": "共通", "category": "改善", "text": "梨システム全体のバージョン管理を統一し、更新履歴に対象システムラベル（梨Portal / 梨Arcade / 梨LogBoard / 共通）が表示されるようになりました。"}
  ]'::jsonb,
  TRUE
)
ON CONFLICT (version) DO UPDATE
SET
  release_date_jst = EXCLUDED.release_date_jst,
  title = EXCLUDED.title,
  items = EXCLUDED.items,
  is_published = EXCLUDED.is_published;
