-- 0007_enable_realtime.sql
-- 1. 複合絵文字（ZWJ結合絵文字等）を含む投稿でもコードポイント長で弾かれないようDB制約を拡張
--    （※実際の120文字/80文字上限は create-post Edge Function の Intl.Segmenter で厳密検証）
ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_body_text_check;
ALTER TABLE public.posts ADD CONSTRAINT posts_body_text_check CHECK (char_length(body_text) <= 1000);

-- 2. posts テーブルの INSERT イベントを Supabase Realtime で配信可能にする
--    （※ Fail-Closed RLS (is_active_guild_member) がそのまま適用されるため、サーバー所属メンバーのみ受信可能）
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'posts'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.posts;
  END IF;
END;
$$;
