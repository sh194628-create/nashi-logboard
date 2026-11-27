-- 0002_rls_and_security.sql
-- Fail-Closed（原則拒否）RLS・共通所属検証関数・Private Storage 設定

-- 1. 全テーブルの RLS 有効化＆強制
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.access_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_overrides FORCE ROW LEVEL SECURITY;

ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.posts FORCE ROW LEVEL SECURITY;

ALTER TABLE public.xp_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.xp_ledger FORCE ROW LEVEL SECURITY;

ALTER TABLE public.daily_topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_topics FORCE ROW LEVEL SECURITY;

ALTER TABLE public.archives ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.archives FORCE ROW LEVEL SECURITY;

ALTER TABLE public.changelogs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.changelogs FORCE ROW LEVEL SECURITY;

-- 2. anon ロールの全権限剥奪、authenticated の書き込み権限剥奪
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public FROM authenticated;

-- 3. 共通サーバー所属有効検証関数（有効期限: 120分）
CREATE OR REPLACE FUNCTION public.is_active_guild_member()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.user_id = auth.uid()
      AND p.is_guild_member = TRUE
      AND p.guild_verified_at IS NOT NULL
      AND p.guild_verified_at > (now() - interval '120 minutes')
      AND NOT EXISTS (
        SELECT 1
        FROM public.access_overrides ao
        WHERE ao.discord_id = p.discord_id
          AND ao.mode = 'deny'
          AND (ao.expires_at IS NULL OR ao.expires_at > now())
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_active_guild_member() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_guild_member() TO authenticated, service_role;

-- 4. SELECT ポリシー（有効所属メンバーのみ許可／書き込みポリシーは一切作らない）
-- access_overrides にはポリシーを一切作らない（クライアントから完全不可視）

DROP POLICY IF EXISTS "members_select_profiles" ON public.profiles;
CREATE POLICY "members_select_profiles"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (public.is_active_guild_member());

DROP POLICY IF EXISTS "members_select_posts" ON public.posts;
CREATE POLICY "members_select_posts"
  ON public.posts
  FOR SELECT
  TO authenticated
  USING (public.is_active_guild_member());

DROP POLICY IF EXISTS "members_select_xp_ledger" ON public.xp_ledger;
CREATE POLICY "members_select_xp_ledger"
  ON public.xp_ledger
  FOR SELECT
  TO authenticated
  USING (public.is_active_guild_member());

DROP POLICY IF EXISTS "members_select_daily_topics" ON public.daily_topics;
CREATE POLICY "members_select_daily_topics"
  ON public.daily_topics
  FOR SELECT
  TO authenticated
  USING (public.is_active_guild_member() AND is_active = TRUE);

DROP POLICY IF EXISTS "members_select_archives" ON public.archives;
CREATE POLICY "members_select_archives"
  ON public.archives
  FOR SELECT
  TO authenticated
  USING (public.is_active_guild_member());

DROP POLICY IF EXISTS "members_select_changelogs" ON public.changelogs;
CREATE POLICY "members_select_changelogs"
  ON public.changelogs
  FOR SELECT
  TO authenticated
  USING (public.is_active_guild_member() AND is_published = TRUE);

-- 5. Storage バケット完全 Private 化（クライアントからの直接操作ポリシーは作成しない）
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('post-media', 'post-media', FALSE, 5242880, ARRAY['image/png', 'image/jpeg', 'image/webp']),
  ('board-archives', 'board-archives', FALSE, 10485760, ARRAY['image/png'])
ON CONFLICT (id) DO UPDATE
SET
  public = FALSE,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;
