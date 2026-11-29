-- 0014_level100_cosmetics_and_storage.sql
-- 1. Lv.1〜100 経験値テーブル拡張（LogBoard / Arcade 両対応・既存ユーザーのLv低下ゼロ保証）
-- 2. profiles.equipped_cosmetics カラム追加（着せ替え装備のDB保存）
-- 3. サーバー全体ストレージ使用量＆内訳集計RPC (get_storage_usage) 拡張
-- 4. Portalサマリー・ランキング・Arcadeダッシュボードへの装備情報＆『タマコロ』表記反映

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS equipped_cosmetics JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 1. LogBoard レベル計算関数（Lv.1〜Lv.100 上限）
CREATE OR REPLACE FUNCTION public.calculate_level(p_xp INTEGER)
RETURNS INTEGER
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_thresholds INTEGER[] := ARRAY[0, 40, 100, 180, 280, 400, 540, 700, 880, 1080, 1260, 1440, 1620, 1800, 1980, 2160, 2340, 2520, 2700, 2880, 3090, 3300, 3510, 3720, 3930, 4140, 4350, 4560, 4770, 4980, 5190, 5400, 5610, 5820, 6030, 6270, 6510, 6750, 6990, 7230, 7470, 7710, 7950, 8190, 8430, 8670, 8910, 9150, 9390, 9630, 9870, 10110, 10350, 10590, 10830, 11110, 11390, 11670, 11950, 12230, 12510, 12790, 13070, 13350, 13630, 13910, 14190, 14470, 14750, 15030, 15310, 15590, 15870, 16150, 16430, 16760, 17090, 17420, 17750, 18080, 18410, 18740, 19070, 19400, 19730, 20060, 20390, 20720, 21050, 21380, 21710, 22040, 22370, 22700, 23030, 23360, 23690, 24020, 24350, 24680];
  v_len INTEGER := array_length(v_thresholds, 1);
  v_idx INTEGER;
  v_xp INTEGER := GREATEST(COALESCE(p_xp, 0), 0);
BEGIN
  IF v_xp >= v_thresholds[v_len] THEN
    RETURN v_len;
  END IF;

  FOR v_idx IN REVERSE v_len..1 LOOP
    IF v_xp >= v_thresholds[v_idx] THEN
      RETURN v_idx;
    END IF;
  END LOOP;

  RETURN 1;
END;
$$;

-- 2. Arcade レベル計算関数（Lv.1〜Lv.100 上限）
CREATE OR REPLACE FUNCTION public.calculate_arcade_level(p_xp INTEGER)
RETURNS INTEGER
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_thresholds INTEGER[] := ARRAY[0, 50, 120, 220, 350, 520, 720, 960, 1240, 1560, 1800, 2040, 2280, 2520, 2760, 3000, 3240, 3480, 3720, 3960, 4200, 4440, 4680, 4920, 5160, 5460, 5760, 6060, 6360, 6660, 6960, 7260, 7560, 7860, 8160, 8460, 8760, 9060, 9360, 9660, 9960, 10260, 10560, 10860, 11160, 11460, 11760, 12060, 12360, 12660, 13020, 13380, 13740, 14100, 14460, 14820, 15180, 15540, 15900, 16260, 16620, 16980, 17340, 17700, 18060, 18420, 18780, 19140, 19500, 19860, 20220, 20580, 20940, 21300, 21660, 22100, 22540, 22980, 23420, 23860, 24300, 24740, 25180, 25620, 26060, 26500, 26940, 27380, 27820, 28260, 28700, 29140, 29580, 30020, 30460, 30900, 31340, 31780, 32220, 32660];
  v_len INTEGER := array_length(v_thresholds, 1);
  v_idx INTEGER;
  v_xp INTEGER := GREATEST(COALESCE(p_xp, 0), 0);
BEGIN
  IF v_xp >= v_thresholds[v_len] THEN
    RETURN v_len;
  END IF;

  FOR v_idx IN REVERSE v_len..1 LOOP
    IF v_xp >= v_thresholds[v_idx] THEN
      RETURN v_idx;
    END IF;
  END LOOP;

  RETURN 1;
END;
$$;

-- 既存ユーザーのレベルを新100段階カーブへ安全に同期
UPDATE public.profiles
SET level = public.calculate_level(total_xp)
WHERE level IS DISTINCT FROM public.calculate_level(total_xp);

UPDATE public.arcade_profiles
SET arcade_level = public.calculate_arcade_level(arcade_xp)
WHERE arcade_level IS DISTINCT FROM public.calculate_arcade_level(arcade_xp);

-- 3. サーバー全体のストレージ使用量＋バケット別内訳＋DB件数集計RPC
CREATE OR REPLACE FUNCTION public.get_storage_usage()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, storage, pg_temp
AS $$
DECLARE
  v_limit_bytes CONSTANT BIGINT := 1048576000; -- 1,000 MB (Supabase無料枠1GBに対する安全基準)
  v_post_bytes BIGINT := 0;
  v_post_count BIGINT := 0;
  v_arch_bytes BIGINT := 0;
  v_arch_count BIGINT := 0;
  v_icchi_bytes BIGINT := 0;
  v_icchi_count BIGINT := 0;
  v_total_bytes BIGINT := 0;
  v_pct NUMERIC(5, 1);
  v_db_posts BIGINT := 0;
  v_db_archives BIGINT := 0;
  v_db_scores BIGINT := 0;
BEGIN
  SELECT
    COALESCE(SUM(CASE WHEN o.bucket_id = 'post-media' AND (o.metadata->>'size') ~ '^\d+$' THEN (o.metadata->>'size')::BIGINT ELSE 0 END), 0),
    COALESCE(COUNT(*) FILTER (WHERE o.bucket_id = 'post-media'), 0),
    COALESCE(SUM(CASE WHEN o.bucket_id = 'board-archives' AND (o.metadata->>'size') ~ '^\d+$' THEN (o.metadata->>'size')::BIGINT ELSE 0 END), 0),
    COALESCE(COUNT(*) FILTER (WHERE o.bucket_id = 'board-archives'), 0),
    COALESCE(SUM(CASE WHEN o.bucket_id = 'icchi-drawings' AND (o.metadata->>'size') ~ '^\d+$' THEN (o.metadata->>'size')::BIGINT ELSE 0 END), 0),
    COALESCE(COUNT(*) FILTER (WHERE o.bucket_id = 'icchi-drawings'), 0)
  INTO
    v_post_bytes, v_post_count,
    v_arch_bytes, v_arch_count,
    v_icchi_bytes, v_icchi_count
  FROM storage.objects o
  WHERE o.bucket_id IN ('post-media', 'board-archives', 'icchi-drawings');

  v_total_bytes := v_post_bytes + v_arch_bytes + v_icchi_bytes;
  v_pct := ROUND((v_total_bytes::NUMERIC / v_limit_bytes::NUMERIC) * 100, 1);

  SELECT COUNT(*) INTO v_db_posts FROM public.posts;
  SELECT COUNT(*) INTO v_db_archives FROM public.archives;
  SELECT COUNT(*) INTO v_db_scores FROM public.arcade_scores;

  RETURN jsonb_build_object(
    'used_bytes', v_total_bytes,
    'limit_bytes', v_limit_bytes,
    'usage_percent', v_pct,
    'buckets', jsonb_build_object(
      'post_media_bytes', v_post_bytes,
      'post_media_count', v_post_count,
      'board_archives_bytes', v_arch_bytes,
      'board_archives_count', v_arch_count,
      'icchi_drawings_bytes', v_icchi_bytes,
      'icchi_drawings_count', v_icchi_count
    ),
    'db_counts', jsonb_build_object(
      'posts', v_db_posts,
      'archives', v_db_archives,
      'arcade_scores', v_db_scores
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_storage_usage() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_storage_usage() TO service_role;

-- 4. 梨Portal サマリーRPC更新（総合梨ランク・装備情報・サーバー全体ストレージ内訳・タマコロ表記）
CREATE OR REPLACE FUNCTION public.get_portal_summary(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_prof public.profiles%ROWTYPE;
  v_arc public.arcade_profiles%ROWTYPE;
  v_has_arc BOOLEAN := FALSE;
  v_arc_level INTEGER := 1;
  v_arc_xp INTEGER := 0;
  v_tamakoro_best INTEGER := 0;
  v_latest_ver TEXT;
BEGIN
  SELECT * INTO v_prof FROM public.profiles WHERE user_id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PROFILE_NOT_FOUND';
  END IF;

  SELECT * INTO v_arc FROM public.arcade_profiles WHERE user_id = p_user_id;
  v_has_arc := FOUND;
  IF v_has_arc THEN
    v_arc_level := v_arc.arcade_level;
    v_arc_xp := v_arc.arcade_xp;
  END IF;

  SELECT COALESCE(best_score, 0) INTO v_tamakoro_best
  FROM public.arcade_scores
  WHERE user_id = p_user_id AND game_id = 'slope_nashi';
  v_tamakoro_best := COALESCE(v_tamakoro_best, 0);

  SELECT version INTO v_latest_ver
  FROM public.changelogs
  WHERE is_published = TRUE
  ORDER BY release_date_jst DESC, created_at DESC
  LIMIT 1;

  RETURN jsonb_build_object(
    'me', jsonb_build_object(
      'user_id', v_prof.user_id,
      'display_name', v_prof.display_name,
      'avatar_url', v_prof.avatar_url,
      'logboard_level', v_prof.level,
      'arcade_level', v_arc_level,
      'equipped_cosmetics', COALESCE(v_prof.equipped_cosmetics, '{}'::jsonb)
    ),
    'overall_rank', (v_prof.level + v_arc_level),
    'latest_version', COALESCE(v_latest_ver, 'v2.1.0'),
    'storage_usage', public.get_storage_usage(),
    'systems', jsonb_build_object(
      'logboard', jsonb_build_object(
        'level', v_prof.level,
        'total_xp', v_prof.total_xp,
        'sub_metric_label', '連続ログイン',
        'sub_metric_value', v_prof.current_streak || '日'
      ),
      'arcade', jsonb_build_object(
        'level', v_arc_level,
        'total_xp', v_arc_xp,
        'sub_metric_label', 'タマコロ 自己ベスト',
        'sub_metric_value', v_tamakoro_best || 'm'
      )
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_portal_summary(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_portal_summary(UUID) TO service_role;

-- 5. LogBoard 4種ランキングRPC（称号・アイコン枠・ネーム装飾を返却）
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
    SELECT user_id, display_name, avatar_url, level, COALESCE(equipped_cosmetics, '{}'::jsonb) AS equipped_cosmetics, total_xp AS value
    FROM public.profiles
    WHERE is_guild_member = TRUE
    ORDER BY total_xp DESC, level DESC, created_at ASC
    LIMIT 20
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_monthly_xp
  FROM (
    SELECT p.user_id, p.display_name, p.avatar_url, p.level, COALESCE(p.equipped_cosmetics, '{}'::jsonb) AS equipped_cosmetics, COALESCE(SUM(l.amount), 0)::INTEGER AS value
    FROM public.profiles p
    LEFT JOIN public.xp_ledger l
      ON l.user_id = p.user_id AND l.jst_month = v_jst_month
    WHERE p.is_guild_member = TRUE
    GROUP BY p.user_id, p.display_name, p.avatar_url, p.level, p.equipped_cosmetics, p.total_xp, p.created_at
    ORDER BY value DESC, p.total_xp DESC, p.created_at ASC
    LIMIT 20
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_total_days
  FROM (
    SELECT user_id, display_name, avatar_url, level, COALESCE(equipped_cosmetics, '{}'::jsonb) AS equipped_cosmetics, total_login_days AS value
    FROM public.profiles
    WHERE is_guild_member = TRUE
    ORDER BY total_login_days DESC, total_xp DESC, created_at ASC
    LIMIT 20
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_streak
  FROM (
    SELECT user_id, display_name, avatar_url, level, COALESCE(equipped_cosmetics, '{}'::jsonb) AS equipped_cosmetics, current_streak AS value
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

-- 6. Arcade ダッシュボードRPC（装備情報および logboard_level もあわせて返却）
CREATE OR REPLACE FUNCTION public.get_arcade_dashboard(
  p_user_id UUID,
  p_game_id TEXT DEFAULT 'slope_nashi',
  p_score_order TEXT DEFAULT 'desc'
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_prof public.profiles%ROWTYPE;
  v_arc public.arcade_profiles%ROWTYPE;
  v_has_arc BOOLEAN := FALSE;
  v_jst_date DATE := (now() AT TIME ZONE 'Asia/Tokyo')::DATE;
  v_today_xp INTEGER := 0;
  v_my_bests JSONB;
  v_game_ranking JSONB;
  v_level_ranking JSONB;
BEGIN
  SELECT * INTO v_prof FROM public.profiles WHERE user_id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PROFILE_NOT_FOUND';
  END IF;

  SELECT * INTO v_arc FROM public.arcade_profiles WHERE user_id = p_user_id;
  v_has_arc := FOUND;

  IF v_has_arc AND v_arc.daily_xp_date_jst = v_jst_date THEN
    v_today_xp := v_arc.daily_xp_earned;
  END IF;

  SELECT COALESCE(
    jsonb_object_agg(
      s.game_id,
      jsonb_build_object(
        'best_score', s.best_score,
        'play_count', s.play_count,
        'achieved_at', s.achieved_at
      )
    ),
    '{}'::jsonb
  ) INTO v_my_bests
  FROM public.arcade_scores s
  WHERE s.user_id = p_user_id;

  IF p_score_order = 'asc' THEN
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_game_ranking
    FROM (
      SELECT
        s.user_id,
        p.display_name,
        p.avatar_url,
        COALESCE(p.equipped_cosmetics, '{}'::jsonb) AS equipped_cosmetics,
        COALESCE(ap.arcade_level, 1) AS arcade_level,
        s.best_score AS value,
        s.achieved_at
      FROM public.arcade_scores s
      INNER JOIN public.profiles p ON p.user_id = s.user_id
      LEFT JOIN public.arcade_profiles ap ON ap.user_id = s.user_id
      WHERE p.is_guild_member = TRUE
        AND s.game_id = p_game_id
        AND s.best_score > 0
      ORDER BY s.best_score ASC, s.achieved_at ASC
      LIMIT 20
    ) t;
  ELSE
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_game_ranking
    FROM (
      SELECT
        s.user_id,
        p.display_name,
        p.avatar_url,
        COALESCE(p.equipped_cosmetics, '{}'::jsonb) AS equipped_cosmetics,
        COALESCE(ap.arcade_level, 1) AS arcade_level,
        s.best_score AS value,
        s.achieved_at
      FROM public.arcade_scores s
      INNER JOIN public.profiles p ON p.user_id = s.user_id
      LEFT JOIN public.arcade_profiles ap ON ap.user_id = s.user_id
      WHERE p.is_guild_member = TRUE
        AND s.game_id = p_game_id
        AND s.best_score > 0
      ORDER BY s.best_score DESC, s.achieved_at ASC
      LIMIT 20
    ) t;
  END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_level_ranking
  FROM (
    SELECT
      ap.user_id,
      p.display_name,
      p.avatar_url,
      COALESCE(p.equipped_cosmetics, '{}'::jsonb) AS equipped_cosmetics,
      ap.arcade_level,
      ap.arcade_xp AS value
    FROM public.arcade_profiles ap
    INNER JOIN public.profiles p ON p.user_id = ap.user_id
    WHERE p.is_guild_member = TRUE
      AND ap.arcade_xp > 0
    ORDER BY ap.arcade_xp DESC, ap.arcade_level DESC, ap.created_at ASC
    LIMIT 20
  ) t;

  RETURN jsonb_build_object(
    'me', jsonb_build_object(
      'user_id', v_prof.user_id,
      'display_name', v_prof.display_name,
      'avatar_url', v_prof.avatar_url,
      'logboard_level', v_prof.level,
      'equipped_cosmetics', COALESCE(v_prof.equipped_cosmetics, '{}'::jsonb),
      'arcade_level', CASE WHEN v_has_arc THEN v_arc.arcade_level ELSE 1 END,
      'arcade_xp', CASE WHEN v_has_arc THEN v_arc.arcade_xp ELSE 0 END,
      'total_plays', CASE WHEN v_has_arc THEN v_arc.total_plays ELSE 0 END,
      'daily_xp_earned', v_today_xp,
      'daily_xp_limit', 300
    ),
    'my_bests', v_my_bests,
    'game_id', p_game_id,
    'game_ranking', v_game_ranking,
    'level_ranking', v_level_ranking
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_arcade_dashboard(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_arcade_dashboard(UUID, TEXT, TEXT) TO service_role;
