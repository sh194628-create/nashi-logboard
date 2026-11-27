-- 0004_seed_v1_0_0.sql
-- v1.0.0 初期データ（更新履歴 v1.0.0 ＋ 汎用お題サンプル）
-- ※ 身内固有の情報や実在メンバー名はここにも含めないこと

INSERT INTO public.changelogs (version, release_date_jst, title, items, is_published)
VALUES (
  'v1.0.0',
  (now() AT TIME ZONE 'Asia/Tokyo')::DATE,
  '梨LogBoard 正式リリース',
  '[
    {"category": "新機能", "text": "1200×1200px 正方形仮想キャンバスによる PC・スマホ完全一致ボードを公開しました。"},
    {"category": "新機能", "text": "テキスト付箋・画像（任意ひとことキャプション付き）・手書き文字の3種類の投稿に対応しました。"},
    {"category": "新機能", "text": "経験値・レベル・初投稿ログインボーナス・レベル解放デコレーション・4種ランキングを実装しました。"},
    {"category": "新機能", "text": "今日のお題・直近の投稿ログ・過去ボードのアーカイブ（タイムラプス再生）・更新履歴ページを追加しました。"},
    {"category": "セキュリティ", "text": "Discord サーバー所属検証・Fail-Closed RLS・Private Storage 短寿命署名URL・EXIF自動削除・マジックバイト検証を導入しました。"}
  ]'::jsonb,
  TRUE
)
ON CONFLICT (version) DO NOTHING;

-- 初期お題（運用開始後に UPDATE_GUIDE.md の手順で自由に追加・差し替え可能）
INSERT INTO public.daily_topics (topic_text, is_active, sort_order)
SELECT v.topic_text, TRUE, v.sort_order
FROM (
  VALUES
    ('今日ちょっと嬉しかったことをひとこと', 1),
    ('最近食べたおいしかったもの', 2),
    ('いまの気分を1枚のメモか落書きで', 3),
    ('最近ハマっている曲・動画・ゲーム', 4),
    ('今週のゆるい目標を貼ってみよう', 5),
    ('机のまわりや散歩で見かけたお気に入り', 6),
    ('疲れたときに食べたくなるもの', 7)
) AS v(topic_text, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM public.daily_topics);
