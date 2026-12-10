-- 0021_ranking_timestamps.sql
-- 梨LogBoard 4種ランキング（get_rankings）および 梨Arcade レベルランキング（get_arcade_dashboard）に
-- 個人ごとの記録更新日時（updated_at / achieved_at）を返却するよう拡張（非破壊・Fail-Closed維持）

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
    SELECT
      user_id,
      display_name,
      avatar_url,
      level,
      COALESCE(equipped_cosmetics, '{}'::jsonb) AS equipped_cosmetics,
      total_xp AS value,
      COALESCE(last_post_at, updated_at) AS updated_at
    FROM public.profiles
    WHERE is_guild_member = TRUE
    ORDER BY total_xp DESC, level DESC, created_at ASC
    LIMIT 20
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_monthly_xp
  FROM (
    SELECT
      p.user_id,
      p.display_name,
      p.avatar_url,
      p.level,
      COALESCE(p.equipped_cosmetics, '{}'::jsonb) AS equipped_cosmetics,
      COALESCE(SUM(l.amount), 0)::INTEGER AS value,
      COALESCE(MAX(l.created_at), p.last_post_at, p.updated_at) AS updated_at
    FROM public.profiles p
    LEFT JOIN public.xp_ledger l
      ON l.user_id = p.user_id AND l.jst_month = v_jst_month
    WHERE p.is_guild_member = TRUE
    GROUP BY p.user_id, p.display_name, p.avatar_url, p.level, p.equipped_cosmetics, p.total_xp, p.created_at, p.last_post_at, p.updated_at
    ORDER BY value DESC, p.total_xp DESC, p.created_at ASC
    LIMIT 20
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_total_days
  FROM (
    SELECT
      user_id,
      display_name,
      avatar_url,
      level,
      COALESCE(equipped_cosmetics, '{}'::jsonb) AS equipped_cosmetics,
      total_login_days AS value,
      COALESCE(last_post_at, updated_at) AS updated_at
    FROM public.profiles
    WHERE is_guild_member = TRUE
    ORDER BY total_login_days DESC, total_xp DESC, created_at ASC
    LIMIT 20
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_streak
  FROM (
    SELECT
      user_id,
      display_name,
      avatar_url,
      level,
      COALESCE(equipped_cosmetics, '{}'::jsonb) AS equipped_cosmetics,
      current_streak AS value,
      COALESCE(last_post_at, updated_at) AS updated_at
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
      ap.arcade_xp AS value,
      COALESCE(ap.last_submit_at, ap.updated_at) AS achieved_at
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
