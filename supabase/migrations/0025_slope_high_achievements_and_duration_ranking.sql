-- 0025_slope_high_achievements_and_duration_ranking.sql
-- 1. タマコロ修行モードの5桁台・6桁台実績（10,000m / 50,000m / 100,000m）を解除RPCへ追加
-- 2. submit_arcade_score_atomic:
--    - 6桁台ラン対応のためセッション有効期限を 120分 へ拡張
--    - 同スコア（同距離）時にプレイ時間（duration_ms）が短い場合は個人記録（best_duration_ms / achieved_at）を更新
-- 3. get_arcade_dashboard:
--    - my_bests / game_ranking に best_duration_ms を含めて返却
--    - 高スコア順（desc）ランキングの同スコア時タイブレーカーを「試合時間が短い方（best_duration_ms ASC）」へ変更

-- =========================================================
-- 1. submit_arcade_score_atomic 更新（120分セッション ＆ 同スコア最速タイム更新）
-- =========================================================
CREATE OR REPLACE FUNCTION public.submit_arcade_score_atomic(
  p_user_id UUID,
  p_game_id TEXT,
  p_session_id UUID,
  p_score INTEGER,
  p_duration_ms INTEGER,
  p_score_order TEXT,
  p_base_xp INTEGER,
  p_daily_xp_limit INTEGER,
  p_first_play_bonus INTEGER,
  p_new_best_bonus INTEGER,
  p_meta JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_jst_date DATE := (v_now AT TIME ZONE 'Asia/Tokyo')::DATE;
  v_arc public.arcade_profiles%ROWTYPE;
  v_sess public.arcade_sessions%ROWTYPE;
  v_existing_score public.arcade_scores%ROWTYPE;
  v_has_existing_score BOOLEAN := FALSE;
  v_elapsed_ms NUMERIC;
  v_is_record_updated BOOLEAN := FALSE;
  v_had_previous_best BOOLEAN := FALSE;
  v_is_first_today BOOLEAN := FALSE;
  v_daily_before INTEGER := 0;
  v_raw_xp INTEGER := 0;
  v_granted_xp INTEGER := 0;
  v_bonus_first_xp INTEGER := 0;
  v_bonus_best_xp INTEGER := 0;
  v_old_level INTEGER;
  v_new_xp INTEGER;
  v_new_level INTEGER;
  v_best_after INTEGER;
BEGIN
  -- 初回プレイ時は arcade_profiles 行を用意してから排他行ロック
  INSERT INTO public.arcade_profiles (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_arc
  FROM public.arcade_profiles
  WHERE user_id = p_user_id
  FOR UPDATE;

  -- 5秒連打レート制限
  IF v_arc.last_submit_at IS NOT NULL AND (v_now - v_arc.last_submit_at) < interval '5 seconds' THEN
    RAISE EXCEPTION 'RATE_LIMITED';
  END IF;

  -- 使い捨てセッション検証（行ロック・6桁台ラン対応で120分有効）
  SELECT * INTO v_sess
  FROM public.arcade_sessions
  WHERE user_id = p_user_id AND game_id = p_game_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_sess.session_id IS DISTINCT FROM p_session_id
     OR v_sess.consumed = TRUE
     OR v_sess.issued_at < (v_now - interval '120 minutes') THEN
    RAISE EXCEPTION 'INVALID_OR_CONSUMED_SESSION';
  END IF;

  -- サーバー実経過時間 >= 申告実プレイ時間（通信・時計ジッター 2000ms 許容）
  v_elapsed_ms := EXTRACT(EPOCH FROM (v_now - v_sess.issued_at)) * 1000.0;
  IF (v_elapsed_ms + 2000.0) < p_duration_ms::NUMERIC THEN
    RAISE EXCEPTION 'DURATION_MISMATCH';
  END IF;

  -- 1セッション1回限りとして即時消費
  UPDATE public.arcade_sessions
  SET consumed = TRUE
  WHERE user_id = p_user_id AND game_id = p_game_id;

  -- 既存ハイスコア確認
  SELECT * INTO v_existing_score
  FROM public.arcade_scores
  WHERE user_id = p_user_id AND game_id = p_game_id
  FOR UPDATE;
  v_has_existing_score := FOUND;

  IF NOT v_has_existing_score THEN
    v_is_record_updated := TRUE;
    v_best_after := p_score;
    INSERT INTO public.arcade_scores (
      user_id, game_id, best_score, best_duration_ms, play_count, meta, achieved_at
    )
    VALUES (
      p_user_id, p_game_id, p_score, p_duration_ms, 1, COALESCE(p_meta, '{}'::jsonb), v_now
    );
  ELSE
    v_had_previous_best := (v_existing_score.best_score > 0);
    IF (p_score_order = 'asc' AND p_score < v_existing_score.best_score)
       OR (
         p_score_order <> 'asc'
         AND (
           p_score > v_existing_score.best_score
           OR (
             p_score = v_existing_score.best_score
             AND (
               v_existing_score.best_duration_ms <= 0
               OR p_duration_ms < v_existing_score.best_duration_ms
             )
           )
         )
       ) THEN
      v_is_record_updated := TRUE;
      v_best_after := p_score;
      UPDATE public.arcade_scores
      SET
        best_score = p_score,
        best_duration_ms = p_duration_ms,
        play_count = v_existing_score.play_count + 1,
        meta = COALESCE(p_meta, '{}'::jsonb),
        achieved_at = v_now
      WHERE user_id = p_user_id AND game_id = p_game_id;
    ELSE
      v_best_after := v_existing_score.best_score;
      UPDATE public.arcade_scores
      SET play_count = v_existing_score.play_count + 1
      WHERE user_id = p_user_id AND game_id = p_game_id;
    END IF;
  END IF;

  -- Arcade XP 計算（1日上限キャップ付き）
  IF v_arc.daily_xp_date_jst = v_jst_date THEN
    v_daily_before := v_arc.daily_xp_earned;
  ELSE
    v_daily_before := 0;
  END IF;

  IF v_arc.last_first_play_date_jst IS DISTINCT FROM v_jst_date THEN
    v_is_first_today := TRUE;
    v_bonus_first_xp := p_first_play_bonus;
  END IF;

  IF v_had_previous_best AND v_is_record_updated THEN
    v_bonus_best_xp := p_new_best_bonus;
  END IF;

  v_raw_xp := GREATEST(0, p_base_xp) + v_bonus_first_xp + v_bonus_best_xp;
  v_granted_xp := LEAST(v_raw_xp, GREATEST(0, p_daily_xp_limit - v_daily_before));

  v_old_level := v_arc.arcade_level;
  v_new_xp := v_arc.arcade_xp + v_granted_xp;
  v_new_level := public.calculate_arcade_level(v_new_xp);

  UPDATE public.arcade_profiles
  SET
    arcade_xp = v_new_xp,
    arcade_level = v_new_level,
    total_plays = v_arc.total_plays + 1,
    daily_xp_earned = v_daily_before + v_granted_xp,
    daily_xp_date_jst = v_jst_date,
    last_first_play_date_jst = CASE WHEN v_is_first_today THEN v_jst_date ELSE last_first_play_date_jst END,
    last_submit_at = v_now
  WHERE user_id = p_user_id;

  RETURN jsonb_build_object(
    'score', p_score,
    'best_score', v_best_after,
    'is_new_best', v_is_record_updated,
    'gained_xp', v_granted_xp,
    'base_xp', p_base_xp,
    'first_play_bonus_xp', v_bonus_first_xp,
    'new_best_bonus_xp', v_bonus_best_xp,
    'daily_xp_capped', (v_granted_xp < v_raw_xp),
    'daily_xp_earned', v_daily_before + v_granted_xp,
    'daily_xp_limit', p_daily_xp_limit,
    'leveled_up', (v_new_level > v_old_level),
    'old_level', v_old_level,
    'new_level', v_new_level,
    'arcade_xp', v_new_xp
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_arcade_score_atomic(
  UUID, TEXT, UUID, INTEGER, INTEGER, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_arcade_score_atomic(
  UUID, TEXT, UUID, INTEGER, INTEGER, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, JSONB
) TO service_role;

-- =========================================================
-- 2. sync_user_arcade_achievements 更新（修行モード 10,000m / 50,000m / 100,000m 追加）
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

  -- タマコロ（修行モード：5桁台・6桁台実績を追加）
  IF v_slope_ast >= 10 THEN v_candidates := array_append(v_candidates, 'slope_ast_first'); END IF;
  IF v_slope_ast >= 500 THEN v_candidates := array_append(v_candidates, 'slope_ast_500'); END IF;
  IF v_slope_ast >= 1500 THEN v_candidates := array_append(v_candidates, 'slope_ast_1500'); END IF;
  IF v_slope_ast >= 3000 THEN v_candidates := array_append(v_candidates, 'slope_ast_3000'); END IF;
  IF v_slope_ast >= 10000 THEN v_candidates := array_append(v_candidates, 'slope_ast_10000'); END IF;
  IF v_slope_ast >= 50000 THEN v_candidates := array_append(v_candidates, 'slope_ast_50000'); END IF;
  IF v_slope_ast >= 100000 THEN v_candidates := array_append(v_candidates, 'slope_ast_100000'); END IF;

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
-- 3. get_arcade_dashboard 更新（best_duration_ms 返却 ＆ 同スコア時は試合時間が短い方を上位）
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
        'best_duration_ms', s.best_duration_ms,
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
        s.best_duration_ms,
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
        s.best_duration_ms,
        s.achieved_at
      FROM public.arcade_scores s
      INNER JOIN public.profiles p ON p.user_id = s.user_id
      LEFT JOIN public.arcade_profiles ap ON ap.user_id = s.user_id
      WHERE p.is_guild_member = TRUE
        AND s.game_id = p_game_id
        AND s.best_score > 0
      ORDER BY s.best_score DESC, NULLIF(s.best_duration_ms, 0) ASC NULLS LAST, s.achieved_at ASC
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
