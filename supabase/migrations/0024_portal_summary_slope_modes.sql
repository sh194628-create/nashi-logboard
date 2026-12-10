-- 0024_portal_summary_slope_modes.sql
-- 梨Portal サマリーRPCを更新し、タマコロの「通常モード」「修行モード」双方の個人記録（自己ベスト）を表示する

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
  v_lp public.live_profiles%ROWTYPE;
  v_arc_level INTEGER := 1;
  v_arc_xp INTEGER := 0;
  v_live_level INTEGER := 1;
  v_live_xp INTEGER := 0;
  v_live_comments INTEGER := 0;
  v_tamakoro_normal_best INTEGER := 0;
  v_tamakoro_assist_best INTEGER := 0;
  v_latest_ver TEXT;
BEGIN
  SELECT * INTO v_prof FROM public.profiles WHERE user_id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PROFILE_NOT_FOUND';
  END IF;

  SELECT * INTO v_arc FROM public.arcade_profiles WHERE user_id = p_user_id;
  IF FOUND THEN
    v_arc_level := v_arc.arcade_level;
    v_arc_xp := v_arc.arcade_xp;
  END IF;

  SELECT * INTO v_lp FROM public.live_profiles WHERE user_id = p_user_id;
  IF FOUND THEN
    v_live_level := v_lp.live_level;
    v_live_xp := v_lp.live_xp;
    v_live_comments := v_lp.total_comments;
  END IF;

  SELECT COALESCE(best_score, 0) INTO v_tamakoro_normal_best
  FROM public.arcade_scores
  WHERE user_id = p_user_id AND game_id = 'slope_nashi';
  v_tamakoro_normal_best := COALESCE(v_tamakoro_normal_best, 0);

  SELECT COALESCE(best_score, 0) INTO v_tamakoro_assist_best
  FROM public.arcade_scores
  WHERE user_id = p_user_id AND game_id = 'slope_nashi_assist';
  v_tamakoro_assist_best := COALESCE(v_tamakoro_assist_best, 0);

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
      'live_level', v_live_level,
      'equipped_cosmetics', COALESCE(v_prof.equipped_cosmetics, '{}'::jsonb)
    ),
    'overall_rank', (v_prof.level + v_arc_level + GREATEST(0, v_live_level - 1)),
    'latest_version', COALESCE(v_latest_ver, 'v3.1.0'),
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
        'sub_metric_label', 'タマコロ 個人記録',
        'sub_metric_value', '通常 ' || v_tamakoro_normal_best || 'm / 修行 ' || v_tamakoro_assist_best || 'm'
      ),
      'live', jsonb_build_object(
        'level', v_live_level,
        'total_xp', v_live_xp,
        'sub_metric_label', '累計配信コメント',
        'sub_metric_value', v_live_comments || '回'
      )
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_portal_summary(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_portal_summary(UUID) TO service_role;
