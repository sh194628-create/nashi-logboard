-- 0011_avatars_and_storage_usage.sql
-- 1. 4種ランキング集計RPC (get_rankings) に avatar_url を追加
-- 2. Storage 実使用量集計RPC (get_storage_usage) を追加（無料枠1GBに対する逼迫検知用）

CREATE OR REPLACE FUNCTION public.get_rankings()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_jst_month TEXT := to_char(now() AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM');
  v_total_xp JSONB;
  v_monthly_xp JSONB;
  v_total_days JSONB;
  v_streak JSONB;
BEGIN
  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_total_xp
  FROM (
    SELECT user_id, display_name, avatar_url, level, total_xp AS value
    FROM public.profiles
    WHERE is_guild_member = TRUE
    ORDER BY total_xp DESC, level DESC, created_at ASC
    LIMIT 20
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_monthly_xp
  FROM (
    SELECT p.user_id, p.display_name, p.avatar_url, p.level, COALESCE(SUM(l.amount), 0)::INTEGER AS value
    FROM public.profiles p
    LEFT JOIN public.xp_ledger l
      ON l.user_id = p.user_id AND l.jst_month = v_jst_month
    WHERE p.is_guild_member = TRUE
    GROUP BY p.user_id, p.display_name, p.avatar_url, p.level, p.total_xp, p.created_at
    ORDER BY value DESC, p.total_xp DESC, p.created_at ASC
    LIMIT 20
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_total_days
  FROM (
    SELECT user_id, display_name, avatar_url, level, total_login_days AS value
    FROM public.profiles
    WHERE is_guild_member = TRUE
    ORDER BY total_login_days DESC, total_xp DESC, created_at ASC
    LIMIT 20
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_streak
  FROM (
    SELECT user_id, display_name, avatar_url, level, current_streak AS value
    FROM public.profiles
    WHERE is_guild_member = TRUE
    ORDER BY current_streak DESC, longest_streak DESC, total_xp DESC, created_at ASC
    LIMIT 20
  ) t;

  RETURN jsonb_build_object(
    'jst_month', v_jst_month,
    'total_xp', v_total_xp,
    'monthly_xp', v_monthly_xp,
    'total_login_days', v_total_days,
    'current_streak', v_streak
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_rankings() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_rankings() TO service_role;

-- Storage 実使用量集計RPC（1,000MB = 1,048,576,000 bytes を無料枠の安全上限基準として算出）
CREATE OR REPLACE FUNCTION public.get_storage_usage()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, storage, pg_temp
AS $$
DECLARE
  v_used_bytes BIGINT := 0;
  v_limit_bytes CONSTANT BIGINT := 1048576000; -- 1,000 MB (1GB無料枠に対して余裕を持った基準)
  v_pct NUMERIC(5, 1);
BEGIN
  SELECT COALESCE(
    SUM(
      CASE
        WHEN (o.metadata->>'size') ~ '^\d+$' THEN (o.metadata->>'size')::BIGINT
        ELSE 0
      END
    ),
    0
  )
  INTO v_used_bytes
  FROM storage.objects o
  WHERE o.bucket_id IN ('post-media', 'board-archives');

  v_pct := ROUND((v_used_bytes::NUMERIC / v_limit_bytes::NUMERIC) * 100, 1);

  RETURN jsonb_build_object(
    'used_bytes', v_used_bytes,
    'limit_bytes', v_limit_bytes,
    'usage_percent', v_pct
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_storage_usage() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_storage_usage() TO service_role;
