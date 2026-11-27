-- 0007_enable_realtime.sql
-- posts テーブルの INSERT イベントを Supabase Realtime で配信可能にする
-- ※ Fail-Closed RLS (is_active_guild_member) がそのまま適用されるため、サーバー所属メンバーのみ受信可能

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
