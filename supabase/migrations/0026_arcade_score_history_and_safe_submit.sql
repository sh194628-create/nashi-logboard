-- 0026_arcade_score_history_and_safe_submit.sql
-- 1. 全プレイ記録を永久保全する追記専用履歴テーブル public.arcade_score_history を新設（Fail-Closed RLS）
--    既存 arcade_scores の全行も初期バックフィルし、今後のアップデートやモード追加で過去記録が消失しない構造にする
-- 2. submit_arcade_score_atomic を強化:
--    - セッション有効期限を 240分（4時間）へ拡張（6桁台・長距離ラン完全対応）
--    - 進行中ライブセッション（arcade_live_sessions.started_at）があれば実経過時間のサーバー側正当性確認に活用し、
--      旧タブでセッション再発行が起きた長時間ランのスコア消失（DURATION_MISMATCH）を救済する
--    - セッション検索ゲームID（p_session_game_id）を任意指定可能にし、旧タブからの修行相当プレイを
--      通常記録を上書きせず slope_nashi_assist へ安全に保存できるようにする

-- =========================================================
-- 1. 追記専用スコア履歴テーブル（Fail-Closed RLS）
-- =========================================================
CREATE TABLE IF NOT EXISTS public.arcade_score_history (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  game_id TEXT NOT NULL CHECK (game_id ~ '^[a-z0-9_]{3,40}$'),
  score INTEGER NOT NULL CHECK (score >= 0),
  duration_ms INTEGER NOT NULL CHECK (duration_ms > 0),
  is_new_best BOOLEAN NOT NULL DEFAULT FALSE,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  achieved_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_arcade_score_history_user_game
  ON public.arcade_score_history (user_id, game_id, achieved_at DESC);

CREATE INDEX IF NOT EXISTS idx_arcade_score_history_game_score
  ON public.arcade_score_history (game_id, score DESC, duration_ms ASC);

ALTER TABLE public.arcade_score_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_score_history FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.arcade_score_history FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.arcade_score_history FROM authenticated;
GRANT ALL ON public.arcade_score_history TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.arcade_score_history_id_seq TO service_role;

DROP POLICY IF EXISTS "members_select_arcade_score_history" ON public.arcade_score_history;
CREATE POLICY "members_select_arcade_score_history"
  ON public.arcade_score_history
  FOR SELECT TO authenticated
  USING (public.is_active_guild_member());

DROP POLICY IF EXISTS "service_role_all_arcade_score_history" ON public.arcade_score_history;
CREATE POLICY "service_role_all_arcade_score_history"
  ON public.arcade_score_history
  FOR ALL TO service_role
  USING (TRUE) WITH CHECK (TRUE);

-- 既存の arcade_scores を履歴へ安全に初期バックフィル（冪等）
INSERT INTO public.arcade_score_history (user_id, game_id, score, duration_ms, is_new_best, meta, achieved_at)
SELECT
  s.user_id,
  s.game_id,
  s.best_score,
  GREATEST(1, s.best_duration_ms),
  TRUE,
  COALESCE(s.meta, '{}'::jsonb),
  s.achieved_at
FROM public.arcade_scores s
WHERE s.best_score > 0
  AND NOT EXISTS (
    SELECT 1
    FROM public.arcade_score_history h
    WHERE h.user_id = s.user_id
      AND h.game_id = s.game_id
      AND h.score = s.best_score
      AND h.achieved_at = s.achieved_at
  );

-- =========================================================
-- 2. submit_arcade_score_atomic 更新（240分TTL・履歴永久保存・ライブセッション救済）
-- =========================================================
-- 既存11引数版を維持しつつ、12引数版（p_session_game_id 追加）へ拡張する
DROP FUNCTION IF EXISTS public.submit_arcade_score_atomic(
  UUID, TEXT, UUID, INTEGER, INTEGER, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, JSONB
);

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
  p_meta JSONB DEFAULT '{}'::jsonb,
  p_session_game_id TEXT DEFAULT NULL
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
  v_session_lookup_game_id TEXT := COALESCE(NULLIF(p_session_game_id, ''), p_game_id);
  v_effective_start TIMESTAMPTZ;
  v_live_started TIMESTAMPTZ;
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

  -- 使い捨てセッション検証（行ロック・6桁台長時間ラン対応で240分有効）
  SELECT * INTO v_sess
  FROM public.arcade_sessions
  WHERE user_id = p_user_id AND game_id = v_session_lookup_game_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_sess.session_id IS DISTINCT FROM p_session_id
     OR v_sess.consumed = TRUE
     OR v_sess.issued_at < (v_now - interval '240 minutes') THEN
    RAISE EXCEPTION 'INVALID_OR_CONSUMED_SESSION';
  END IF;

  -- サーバー実経過時間 >= 申告実プレイ時間（旧タブの25分セッション再発行時は進行中ライブ開始時刻も参照して救済）
  v_effective_start := v_sess.issued_at;
  IF to_regclass('public.arcade_live_sessions') IS NOT NULL THEN
    SELECT started_at INTO v_live_started
    FROM public.arcade_live_sessions
    WHERE user_id = p_user_id
      AND last_heartbeat_at >= (v_now - interval '5 minutes')
      AND started_at >= (v_now - interval '240 minutes');
    IF v_live_started IS NOT NULL AND v_live_started < v_effective_start THEN
      v_effective_start := v_live_started;
    END IF;
  END IF;

  v_elapsed_ms := EXTRACT(EPOCH FROM (v_now - v_effective_start)) * 1000.0;
  IF (v_elapsed_ms + 5000.0) < p_duration_ms::NUMERIC THEN
    RAISE EXCEPTION 'DURATION_MISMATCH';
  END IF;

  -- 1セッション1回限りとして即時消費
  UPDATE public.arcade_sessions
  SET consumed = TRUE
  WHERE user_id = p_user_id AND game_id = v_session_lookup_game_id;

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

  -- すべての有効なスコアを追記専用履歴テーブルへ永久保全
  INSERT INTO public.arcade_score_history (
    user_id, game_id, score, duration_ms, is_new_best, meta, achieved_at
  )
  VALUES (
    p_user_id, p_game_id, p_score, p_duration_ms, v_is_record_updated, COALESCE(p_meta, '{}'::jsonb), v_now
  );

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
  UUID, TEXT, UUID, INTEGER, INTEGER, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, JSONB, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_arcade_score_atomic(
  UUID, TEXT, UUID, INTEGER, INTEGER, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, JSONB, TEXT
) TO service_role;
