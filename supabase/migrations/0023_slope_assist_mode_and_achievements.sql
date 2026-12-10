-- 0023_slope_assist_mode_and_achievements.sql
-- 1. タマコロ v3.0.0以降の既存記録を「補助輪モード（slope_nashi_assist）」へ安全に移行し、v3.0.0以前の記録を「通常モード（slope_nashi）」として保持
-- 2. 梨Arcade 実績システム（arcade_achievements テーブル・Fail-Closed RLS・自動バックフィル＆解除RPC・ダッシュボード統合）

-- =========================================================
-- 1. v3.0.0 以降のタマコロ記録を slope_nashi_assist へ移行（冪等）
-- =========================================================
DO $$
DECLARE
  v_v3_at TIMESTAMPTZ;
BEGIN
  SELECT created_at INTO v_v3_at
  FROM public.changelogs
  WHERE version = 'v3.0.0'
  LIMIT 1;

  IF v_v3_at IS NULL THEN
    v_v3_at := TIMESTAMPTZ '2026-12-10 12:00:00+00';
  END IF;

  UPDATE public.arcade_scores s
  SET game_id = 'slope_nashi_assist'
  WHERE s.game_id = 'slope_nashi'
    AND s.achieved_at >= v_v3_at
    AND NOT EXISTS (
      SELECT 1
      FROM public.arcade_scores s2
      WHERE s2.user_id = s.user_id
        AND s2.game_id = 'slope_nashi_assist'
    );
END;
$$;

-- =========================================================
-- 2. 梨Arcade 実績テーブル（Fail-Closed RLS）
-- =========================================================
CREATE TABLE IF NOT EXISTS public.arcade_achievements (
  user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  achievement_id TEXT NOT NULL CHECK (achievement_id ~ '^[a-z0-9_]{3,50}$'),
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, achievement_id)
);

CREATE INDEX IF NOT EXISTS idx_arcade_achievements_aid
  ON public.arcade_achievements (achievement_id);

ALTER TABLE public.arcade_achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_achievements FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.arcade_achievements FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.arcade_achievements FROM authenticated;
GRANT ALL ON public.arcade_achievements TO service_role;

DROP POLICY IF EXISTS "members_select_arcade_achievements" ON public.arcade_achievements;
CREATE POLICY "members_select_arcade_achievements"
  ON public.arcade_achievements
  FOR SELECT TO authenticated
  USING (public.is_active_guild_member());

DROP POLICY IF EXISTS "service_role_all_arcade_achievements" ON public.arcade_achievements;
CREATE POLICY "service_role_all_arcade_achievements"
  ON public.arcade_achievements
  FOR ALL TO service_role
  USING (TRUE) WITH CHECK (TRUE);

-- =========================================================
-- 3. 実績の自動判定＆バックフィル解除RPC（既存記録からも即時解除）
-- =========================================================
CREATE OR REPLACE FUNCTION public.sync_user_arcade_achievements(
  p_user_id UUID,
  p_extra_ids TEXT[] DEFAULT ARRAY[]::TEXT[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_arc public.arcade_profiles%ROWTYPE;
  v_has_arc BOOLEAN := FALSE;
  v_slope_std INTEGER := 0;
  v_slope_ast INTEGER := 0;
  v_np_score INTEGER := 0;
  v_np_time INTEGER := 0;
  v_has_slope BOOLEAN := FALSE;
  v_has_np BOOLEAN := FALSE;
  v_has_icchi_play BOOLEAN := FALSE;
  v_has_icchi_clear BOOLEAN := FALSE;
  v_candidates TEXT[] := ARRAY[]::TEXT[];
  v_newly TEXT[] := ARRAY[]::TEXT[];
  v_aid TEXT;
BEGIN
  SELECT * INTO v_arc FROM public.arcade_profiles WHERE user_id = p_user_id;
  v_has_arc := FOUND;

  SELECT COALESCE(best_score, 0) INTO v_slope_std
  FROM public.arcade_scores
  WHERE user_id = p_user_id AND game_id = 'slope_nashi';
  v_slope_std := COALESCE(v_slope_std, 0);

  SELECT COALESCE(best_score, 0) INTO v_slope_ast
  FROM public.arcade_scores
  WHERE user_id = p_user_id AND game_id = 'slope_nashi_assist';
  v_slope_ast := COALESCE(v_slope_ast, 0);

  SELECT COALESCE(best_score, 0) INTO v_np_score
  FROM public.arcade_scores
  WHERE user_id = p_user_id AND game_id = 'nashipaku_score';
  v_np_score := COALESCE(v_np_score, 0);

  SELECT COALESCE(best_score, 0) INTO v_np_time
  FROM public.arcade_scores
  WHERE user_id = p_user_id AND game_id = 'nashipaku_time';
  v_np_time := COALESCE(v_np_time, 0);

  v_has_slope := (v_slope_std > 0 OR v_slope_ast > 0);
  v_has_np := (v_np_score > 0 OR v_np_time > 0);

  IF to_regclass('public.arcade_icchi_players') IS NOT NULL THEN
    SELECT EXISTS(
      SELECT 1 FROM public.arcade_icchi_players WHERE user_id = p_user_id
    ) INTO v_has_icchi_play;

    SELECT EXISTS(
      SELECT 1
      FROM public.arcade_icchi_players ip
      INNER JOIN public.arcade_icchi_rooms r ON r.id = ip.room_id
      WHERE ip.user_id = p_user_id AND r.clear_count > 0
    ) INTO v_has_icchi_clear;
  END IF;

  -- Arcade 総合
  IF v_has_arc THEN
    IF v_arc.total_plays >= 1 THEN v_candidates := array_append(v_candidates, 'arc_first_play'); END IF;
    IF v_arc.total_plays >= 10 THEN v_candidates := array_append(v_candidates, 'arc_plays_10'); END IF;
    IF v_arc.total_plays >= 50 THEN v_candidates := array_append(v_candidates, 'arc_plays_50'); END IF;
    IF v_arc.total_plays >= 100 THEN v_candidates := array_append(v_candidates, 'arc_plays_100'); END IF;
    IF v_arc.arcade_level >= 10 THEN v_candidates := array_append(v_candidates, 'arc_lv_10'); END IF;
    IF v_arc.arcade_level >= 30 THEN v_candidates := array_append(v_candidates, 'arc_lv_30'); END IF;
    IF v_arc.arcade_level >= 50 THEN v_candidates := array_append(v_candidates, 'arc_lv_50'); END IF;
  END IF;
  IF v_has_slope AND v_has_np AND v_has_icchi_play THEN
    v_candidates := array_append(v_candidates, 'arc_all_games');
  END IF;

  -- タマコロ（通常モード）
  IF v_slope_std >= 100 THEN v_candidates := array_append(v_candidates, 'slope_std_100'); END IF;
  IF v_slope_std >= 500 THEN v_candidates := array_append(v_candidates, 'slope_std_500'); END IF;
  IF v_slope_std >= 1000 THEN v_candidates := array_append(v_candidates, 'slope_std_1000'); END IF;
  IF v_slope_std >= 2000 THEN v_candidates := array_append(v_candidates, 'slope_std_2000'); END IF;

  -- タマコロ（補助輪モード）
  IF v_slope_ast >= 10 THEN v_candidates := array_append(v_candidates, 'slope_ast_first'); END IF;
  IF v_slope_ast >= 500 THEN v_candidates := array_append(v_candidates, 'slope_ast_500'); END IF;
  IF v_slope_ast >= 1500 THEN v_candidates := array_append(v_candidates, 'slope_ast_1500'); END IF;
  IF v_slope_ast >= 3000 THEN v_candidates := array_append(v_candidates, 'slope_ast_3000'); END IF;

  -- ナシパク
  IF v_np_score >= 5000 THEN v_candidates := array_append(v_candidates, 'np_score_5000'); END IF;
  IF v_np_score >= 15000 THEN v_candidates := array_append(v_candidates, 'np_score_15000'); END IF;
  IF v_np_score >= 30000 THEN v_candidates := array_append(v_candidates, 'np_score_30000'); END IF;
  IF v_np_time > 0 THEN v_candidates := array_append(v_candidates, 'np_time_clear'); END IF;
  IF v_np_time > 0 AND v_np_time <= 35000 THEN v_candidates := array_append(v_candidates, 'np_time_35s'); END IF;

  -- 終われまテン
  IF v_has_icchi_clear THEN
    v_candidates := array_append(v_candidates, 'icchi_clear');
  END IF;

  -- 追加イベント解除（ギミックマスター・観戦応援など、許可IDのみ反映）
  IF p_extra_ids IS NOT NULL THEN
    FOREACH v_aid IN ARRAY p_extra_ids LOOP
      IF v_aid IN ('slope_ast_gimmick', 'spectate_cheer', 'icchi_clear') THEN
        v_candidates := array_append(v_candidates, v_aid);
      END IF;
    END LOOP;
  END IF;

  -- 未解除分を一括INSERTし、今回新しく解除されたIDだけ返す
  IF array_length(v_candidates, 1) IS NOT NULL THEN
    WITH ins AS (
      INSERT INTO public.arcade_achievements (user_id, achievement_id)
      SELECT p_user_id, DISTINCT_ID
      FROM (SELECT DISTINCT unnest(v_candidates) AS DISTINCT_ID) q
      ON CONFLICT (user_id, achievement_id) DO NOTHING
      RETURNING achievement_id
    )
    SELECT COALESCE(array_agg(achievement_id), ARRAY[]::TEXT[]) INTO v_newly FROM ins;
  END IF;

  RETURN jsonb_build_object(
    'newly_unlocked', to_jsonb(COALESCE(v_newly, ARRAY[]::TEXT[]))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.sync_user_arcade_achievements(UUID, TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_user_arcade_achievements(UUID, TEXT[]) TO service_role;

-- =========================================================
-- 4. get_arcade_dashboard を拡張して my_achievements & achievement_holders も返却
-- =========================================================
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
  v_my_achievements JSONB;
  v_achievement_holders JSONB;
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

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'achievement_id', a.achievement_id,
        'unlocked_at', a.unlocked_at
      )
      ORDER BY a.unlocked_at DESC
    ),
    '[]'::jsonb
  ) INTO v_my_achievements
  FROM public.arcade_achievements a
  WHERE a.user_id = p_user_id;

  SELECT COALESCE(
    jsonb_object_agg(t.achievement_id, t.cnt),
    '{}'::jsonb
  ) INTO v_achievement_holders
  FROM (
    SELECT a.achievement_id, COUNT(*)::INTEGER AS cnt
    FROM public.arcade_achievements a
    INNER JOIN public.profiles p ON p.user_id = a.user_id
    WHERE p.is_guild_member = TRUE
    GROUP BY a.achievement_id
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
    'level_ranking', v_level_ranking,
    'my_achievements', v_my_achievements,
    'achievement_holders', v_achievement_holders
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_arcade_dashboard(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_arcade_dashboard(UUID, TEXT, TEXT) TO service_role;
