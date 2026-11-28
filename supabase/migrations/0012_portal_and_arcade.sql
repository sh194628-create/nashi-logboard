-- 0012_portal_and_arcade.sql
-- 梨Portal サマリー取得 ＆ 梨Arcade（複数ゲーム対応・専用XP/Lv・使い捨てセッション検証・Fail-Closed RLS）

-- 1. Arcade 共通プロフィール（全ミニゲームのXP・レベルがここへ合流 / LogBoardとは完全分離）
CREATE TABLE IF NOT EXISTS public.arcade_profiles (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  arcade_xp INTEGER NOT NULL DEFAULT 0 CHECK (arcade_xp >= 0),
  arcade_level INTEGER NOT NULL DEFAULT 1 CHECK (arcade_level >= 1),
  total_plays INTEGER NOT NULL DEFAULT 0 CHECK (total_plays >= 0),
  daily_xp_earned INTEGER NOT NULL DEFAULT 0 CHECK (daily_xp_earned >= 0),
  daily_xp_date_jst DATE,
  last_first_play_date_jst DATE,
  last_submit_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. ゲームタイトル別ハイスコア（1ユーザー×1ゲーム1行のみ上書き保持しDB肥大化を防止）
CREATE TABLE IF NOT EXISTS public.arcade_scores (
  user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  game_id TEXT NOT NULL CHECK (game_id ~ '^[a-z0-9_]{2,40}$'),
  best_score INTEGER NOT NULL DEFAULT 0 CHECK (best_score >= 0),
  best_duration_ms INTEGER NOT NULL DEFAULT 0 CHECK (best_duration_ms >= 0),
  play_count INTEGER NOT NULL DEFAULT 0 CHECK (play_count >= 0),
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  achieved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, game_id)
);

-- 3. 使い捨てプレイセッション（1ユーザー×1ゲームにつき最新1件のみ UPSERT 管理しDB肥大化を完全防止）
CREATE TABLE IF NOT EXISTS public.arcade_sessions (
  user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  game_id TEXT NOT NULL CHECK (game_id ~ '^[a-z0-9_]{2,40}$'),
  session_id UUID NOT NULL UNIQUE,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  consumed BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (user_id, game_id)
);

CREATE INDEX IF NOT EXISTS idx_arcade_profiles_xp
  ON public.arcade_profiles (arcade_xp DESC, arcade_level DESC);
CREATE INDEX IF NOT EXISTS idx_arcade_scores_game_desc
  ON public.arcade_scores (game_id, best_score DESC, achieved_at ASC);
CREATE INDEX IF NOT EXISTS idx_arcade_scores_game_asc
  ON public.arcade_scores (game_id, best_score ASC, achieved_at ASC);

DROP TRIGGER IF EXISTS trg_arcade_profiles_touch_updated_at ON public.arcade_profiles;
CREATE TRIGGER trg_arcade_profiles_touch_updated_at
  BEFORE UPDATE ON public.arcade_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_arcade_scores_touch_updated_at ON public.arcade_scores;
CREATE TRIGGER trg_arcade_scores_touch_updated_at
  BEFORE UPDATE ON public.arcade_scores
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

-- 4. Fail-Closed RLS（原則拒否）の徹底
ALTER TABLE public.arcade_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.arcade_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_scores FORCE ROW LEVEL SECURITY;

ALTER TABLE public.arcade_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_sessions FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.arcade_profiles, public.arcade_scores, public.arcade_sessions FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.arcade_profiles, public.arcade_scores, public.arcade_sessions FROM authenticated;

GRANT ALL ON public.arcade_profiles, public.arcade_scores, public.arcade_sessions TO service_role;

-- 有効サーバー所属メンバーのみ SELECT 可（arcade_sessions はクライアントから完全不可視）
DROP POLICY IF EXISTS "members_select_arcade_profiles" ON public.arcade_profiles;
CREATE POLICY "members_select_arcade_profiles"
  ON public.arcade_profiles
  FOR SELECT TO authenticated
  USING (public.is_active_guild_member());

DROP POLICY IF EXISTS "members_select_arcade_scores" ON public.arcade_scores;
CREATE POLICY "members_select_arcade_scores"
  ON public.arcade_scores
  FOR SELECT TO authenticated
  USING (public.is_active_guild_member());

-- service_role 明示許可（FORCE ROW LEVEL SECURITY 対応）
DROP POLICY IF EXISTS "service_role_all_arcade_profiles" ON public.arcade_profiles;
CREATE POLICY "service_role_all_arcade_profiles"
  ON public.arcade_profiles FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_arcade_scores" ON public.arcade_scores;
CREATE POLICY "service_role_all_arcade_scores"
  ON public.arcade_scores FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_arcade_sessions" ON public.arcade_sessions;
CREATE POLICY "service_role_all_arcade_sessions"
  ON public.arcade_sessions FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

-- 5. Arcade専用レベル計算関数（shared/arcade-config.json と完全一致）
CREATE OR REPLACE FUNCTION public.calculate_arcade_level(p_xp INTEGER)
RETURNS INTEGER
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_thresholds INTEGER[] := ARRAY[0, 50, 120, 220, 350, 520, 720, 960, 1240, 1560];
  v_len INTEGER := array_length(v_thresholds, 1);
  v_idx INTEGER;
  v_xp INTEGER := GREATEST(COALESCE(p_xp, 0), 0);
BEGIN
  IF v_xp >= v_thresholds[v_len] THEN
    RETURN v_len + FLOOR((v_xp - v_thresholds[v_len])::NUMERIC / 350)::INTEGER;
  END IF;

  FOR v_idx IN REVERSE v_len..1 LOOP
    IF v_xp >= v_thresholds[v_idx] THEN
      RETURN v_idx;
    END IF;
  END LOOP;

  RETURN 1;
END;
$$;

-- 6. 梨Portal用：各システムレベルまとめサマリー一括取得RPC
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
  v_slope_best INTEGER := 0;
  v_latest_ver TEXT;
BEGIN
  SELECT * INTO v_prof FROM public.profiles WHERE user_id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PROFILE_NOT_FOUND';
  END IF;

  SELECT * INTO v_arc FROM public.arcade_profiles WHERE user_id = p_user_id;
  v_has_arc := FOUND;

  SELECT COALESCE(best_score, 0) INTO v_slope_best
  FROM public.arcade_scores
  WHERE user_id = p_user_id AND game_id = 'slope_nashi';
  v_slope_best := COALESCE(v_slope_best, 0);

  SELECT version INTO v_latest_ver
  FROM public.changelogs
  WHERE is_published = TRUE
  ORDER BY release_date_jst DESC, created_at DESC
  LIMIT 1;

  RETURN jsonb_build_object(
    'me', jsonb_build_object(
      'user_id', v_prof.user_id,
      'display_name', v_prof.display_name,
      'avatar_url', v_prof.avatar_url
    ),
    'latest_version', COALESCE(v_latest_ver, 'v2.0.0'),
    'systems', jsonb_build_object(
      'logboard', jsonb_build_object(
        'level', v_prof.level,
        'total_xp', v_prof.total_xp,
        'sub_metric_label', '連続ログイン',
        'sub_metric_value', v_prof.current_streak || '日'
      ),
      'arcade', jsonb_build_object(
        'level', CASE WHEN v_has_arc THEN v_arc.arcade_level ELSE 1 END,
        'total_xp', CASE WHEN v_has_arc THEN v_arc.arcade_xp ELSE 0 END,
        'sub_metric_label', 'Slope 自己ベスト',
        'sub_metric_value', v_slope_best || 'm'
      )
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_portal_summary(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_portal_summary(UUID) TO service_role;

-- 7. 梨Arcade ロビー＆ランキング一括取得RPC（scoreOrder 'desc' / 'asc' 両対応）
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

-- 8. 使い捨てプレイセッション発行RPC（1ユーザー×1ゲーム1行 UPSERT）
CREATE OR REPLACE FUNCTION public.issue_arcade_session(
  p_user_id UUID,
  p_game_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_sid UUID := gen_random_uuid();
  v_now TIMESTAMPTZ := now();
BEGIN
  INSERT INTO public.arcade_sessions (user_id, game_id, session_id, issued_at, consumed)
  VALUES (p_user_id, p_game_id, v_sid, v_now, FALSE)
  ON CONFLICT (user_id, game_id) DO UPDATE
  SET
    session_id = EXCLUDED.session_id,
    issued_at = EXCLUDED.issued_at,
    consumed = FALSE;

  RETURN jsonb_build_object(
    'session_id', v_sid,
    'game_id', p_game_id,
    'issued_at', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.issue_arcade_session(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_arcade_session(UUID, TEXT) TO service_role;

-- 9. スコア検証・ハイスコア更新・Arcade XP/Lv加算のアトミック行ロックRPC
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

  -- 使い捨てセッション検証（行ロック）
  SELECT * INTO v_sess
  FROM public.arcade_sessions
  WHERE user_id = p_user_id AND game_id = p_game_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_sess.session_id IS DISTINCT FROM p_session_id
     OR v_sess.consumed = TRUE
     OR v_sess.issued_at < (v_now - interval '30 minutes') THEN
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
       OR (p_score_order <> 'asc' AND p_score > v_existing_score.best_score) THEN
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
