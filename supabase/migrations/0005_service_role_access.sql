-- 0005_service_role_access.sql
-- FORCE ROW LEVEL SECURITY 環境下でも Edge Functions (service_role) が確実に読み書きできるよう明示許可
-- ※ anon / authenticated への Fail-Closed 制限は一切緩めない

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO service_role;

DROP POLICY IF EXISTS "service_role_all_profiles" ON public.profiles;
CREATE POLICY "service_role_all_profiles"
  ON public.profiles FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_access_overrides" ON public.access_overrides;
CREATE POLICY "service_role_all_access_overrides"
  ON public.access_overrides FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_posts" ON public.posts;
CREATE POLICY "service_role_all_posts"
  ON public.posts FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_xp_ledger" ON public.xp_ledger;
CREATE POLICY "service_role_all_xp_ledger"
  ON public.xp_ledger FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_daily_topics" ON public.daily_topics;
CREATE POLICY "service_role_all_daily_topics"
  ON public.daily_topics FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_archives" ON public.archives;
CREATE POLICY "service_role_all_archives"
  ON public.archives FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_changelogs" ON public.changelogs;
CREATE POLICY "service_role_all_changelogs"
  ON public.changelogs FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);
