-- 0003_rpc_functions.sql
-- 行ロック付きアトミック投稿/XP/ログボRPC および 4種ランキング集計RPC

-- 1. レベル計算関数（shared/game-config.json の levelThresholds と完全一致）
CREATE OR REPLACE FUNCTION public.calculate_level(p_xp INTEGER)
RETURNS INTEGER
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_thresholds INTEGER[] := ARRAY[0, 40, 100, 180, 280, 400, 540, 700, 880, 1080];
  v_len INTEGER := array_length(v_thresholds, 1);
  v_idx INTEGER;
  v_xp INTEGER := GREATEST(COALESCE(p_xp, 0), 0);
BEGIN
  IF v_xp >= v_thresholds[v_len] THEN
    RETURN v_len + FLOOR((v_xp - v_thresholds[v_len])::NUMERIC / 220)::INTEGER;
  END IF;

  FOR v_idx IN REVERSE v_len..1 LOOP
    IF v_xp >= v_thresholds[v_idx] THEN
      RETURN v_idx;
    END IF;
  END LOOP;

  RETURN 1;
END;
$$;

-- 2. 投稿確定・クールタイム・1日10回XP上限・初投稿ログボ・レベル計算のアトミックRPC
CREATE OR REPLACE FUNCTION public.commit_post_atomic(
  p_user_id UUID,
  p_post_type TEXT,
  p_body_text TEXT,
  p_image_path TEXT,
  p_size_tier TEXT,
  p_pos_x NUMERIC,
  p_pos_y NUMERIC,
  p_rotation NUMERIC,
  p_deco_id TEXT,
  p_meta JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_now TIMESTAMPTZ := now();
  v_jst_now TIMESTAMP := (v_now AT TIME ZONE 'Asia/Tokyo');
  v_jst_date DATE := v_jst_now::DATE;
  v_jst_month TEXT := to_char(v_jst_now, 'YYYY-MM');
  v_cooldown_sec CONSTANT INTEGER := 60;
  v_daily_limit CONSTANT INTEGER := 10;
  v_elapsed NUMERIC;
  v_remaining INTEGER;
  v_today_xp_posts INTEGER;
  v_base_xp INTEGER := 0;
  v_post_xp INTEGER := 0;
  v_login_bonus_xp INTEGER := 0;
  v_is_first_today BOOLEAN := FALSE;
  v_new_total_days INTEGER;
  v_new_streak INTEGER;
  v_new_longest INTEGER;
  v_new_total_xp INTEGER;
  v_old_level INTEGER;
  v_new_level INTEGER;
  v_inserted_post public.posts%ROWTYPE;
  v_denied BOOLEAN := FALSE;
BEGIN
  -- 排他行ロックで連打・並列リクエストの競合を完全防止
  SELECT * INTO v_profile
  FROM public.profiles
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MEMBERSHIP_REQUIRED';
  END IF;

  -- 所属有効状態・期限（120分）・拒否リストを再確認
  SELECT EXISTS (
    SELECT 1 FROM public.access_overrides ao
    WHERE ao.discord_id = v_profile.discord_id
      AND ao.mode = 'deny'
      AND (ao.expires_at IS NULL OR ao.expires_at > v_now)
  ) INTO v_denied;

  IF v_denied
     OR NOT v_profile.is_guild_member
     OR v_profile.guild_verified_at IS NULL
     OR v_profile.guild_verified_at <= (v_now - interval '120 minutes') THEN
    RAISE EXCEPTION 'MEMBERSHIP_EXPIRED';
  END IF;

  -- 1分クールタイム判定
  IF v_profile.last_post_at IS NOT NULL THEN
    v_elapsed := EXTRACT(EPOCH FROM (v_now - v_profile.last_post_at));
    IF v_elapsed < v_cooldown_sec THEN
      v_remaining := CEIL(v_cooldown_sec - v_elapsed)::INTEGER;
      RAISE EXCEPTION 'COOLDOWN_ACTIVE:%', v_remaining;
    END IF;
  END IF;

  -- 投稿レコード挿入
  INSERT INTO public.posts (
    user_id, post_type, body_text, image_path, size_tier,
    pos_x, pos_y, rotation, deco_id, meta
  )
  VALUES (
    p_user_id, p_post_type, COALESCE(p_body_text, ''), p_image_path, p_size_tier,
    p_pos_x, p_pos_y, p_rotation, p_deco_id, COALESCE(p_meta, '{}'::jsonb)
  )
  RETURNING * INTO v_inserted_post;

  -- 投稿種別ごとの基本XP
  IF p_post_type = 'text' THEN
    v_base_xp := 10;
  ELSIF p_post_type = 'image' THEN
    v_base_xp := 20;
  ELSIF p_post_type = 'draw' THEN
    v_base_xp := 25;
  ELSE
    RAISE EXCEPTION 'INVALID_POST_TYPE';
  END IF;

  -- 本日のXP獲得済み投稿回数をカウント（1日10回上限）
  SELECT COUNT(*) INTO v_today_xp_posts
  FROM public.xp_ledger
  WHERE user_id = p_user_id
    AND jst_date = v_jst_date
    AND reason = 'post';

  IF v_today_xp_posts < v_daily_limit THEN
    v_post_xp := v_base_xp;
    INSERT INTO public.xp_ledger (user_id, post_id, reason, amount, jst_date, jst_month)
    VALUES (p_user_id, v_inserted_post.id, 'post', v_post_xp, v_jst_date, v_jst_month);
    v_today_xp_posts := v_today_xp_posts + 1;
  END IF;

  -- 初投稿ログインボーナス（JST 0:00切替）
  v_new_total_days := v_profile.total_login_days;
  v_new_streak := v_profile.current_streak;
  v_new_longest := v_profile.longest_streak;

  IF v_profile.last_login_date_jst IS DISTINCT FROM v_jst_date THEN
    v_is_first_today := TRUE;
    v_login_bonus_xp := 10;
    INSERT INTO public.xp_ledger (user_id, post_id, reason, amount, jst_date, jst_month)
    VALUES (p_user_id, v_inserted_post.id, 'daily_first_post', v_login_bonus_xp, v_jst_date, v_jst_month);

    v_new_total_days := v_profile.total_login_days + 1;
    IF v_profile.last_login_date_jst = (v_jst_date - 1) THEN
      v_new_streak := v_profile.current_streak + 1;
    ELSE
      v_new_streak := 1;
    END IF;
    v_new_longest := GREATEST(v_profile.longest_streak, v_new_streak);
  END IF;

  v_old_level := v_profile.level;
  v_new_total_xp := v_profile.total_xp + v_post_xp + v_login_bonus_xp;
  v_new_level := public.calculate_level(v_new_total_xp);

  UPDATE public.profiles
  SET
    total_xp = v_new_total_xp,
    level = v_new_level,
    total_login_days = v_new_total_days,
    current_streak = v_new_streak,
    longest_streak = v_new_longest,
    last_post_at = v_now,
    last_login_date_jst = CASE WHEN v_is_first_today THEN v_jst_date ELSE last_login_date_jst END
  WHERE user_id = p_user_id;

  RETURN jsonb_build_object(
    'post', jsonb_build_object(
      'id', v_inserted_post.id,
      'user_id', v_inserted_post.user_id,
      'author_name', v_profile.display_name,
      'post_type', v_inserted_post.post_type,
      'body_text', v_inserted_post.body_text,
      'image_path', v_inserted_post.image_path,
      'size_tier', v_inserted_post.size_tier,
      'pos_x', v_inserted_post.pos_x,
      'pos_y', v_inserted_post.pos_y,
      'rotation', v_inserted_post.rotation,
      'deco_id', v_inserted_post.deco_id,
      'z_index', v_inserted_post.z_index,
      'meta', v_inserted_post.meta,
      'created_at', v_inserted_post.created_at
    ),
    'rewards', jsonb_build_object(
      'post_xp', v_post_xp,
      'login_bonus_xp', v_login_bonus_xp,
      'total_gained_xp', v_post_xp + v_login_bonus_xp,
      'daily_xp_capped', (v_post_xp = 0),
      'today_xp_posts', v_today_xp_posts,
      'daily_xp_limit', v_daily_limit,
      'is_first_today', v_is_first_today,
      'leveled_up', (v_new_level > v_old_level),
      'old_level', v_old_level,
      'new_level', v_new_level,
      'total_xp', v_new_total_xp,
      'total_login_days', v_new_total_days,
      'current_streak', v_new_streak,
      'cooldown_seconds', v_cooldown_sec
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.commit_post_atomic(
  UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_post_atomic(
  UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, JSONB
) TO service_role;

-- 3. 4種ランキング集計RPC（累計XP / 月間XP / 累計ログイン日数 / 連続ログイン日数）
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
    SELECT user_id, display_name, level, total_xp AS value
    FROM public.profiles
    WHERE is_guild_member = TRUE
    ORDER BY total_xp DESC, level DESC, created_at ASC
    LIMIT 20
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_monthly_xp
  FROM (
    SELECT p.user_id, p.display_name, p.level, COALESCE(SUM(l.amount), 0)::INTEGER AS value
    FROM public.profiles p
    LEFT JOIN public.xp_ledger l
      ON l.user_id = p.user_id AND l.jst_month = v_jst_month
    WHERE p.is_guild_member = TRUE
    GROUP BY p.user_id, p.display_name, p.level, p.created_at
    ORDER BY value DESC, p.total_xp DESC, p.created_at ASC
    LIMIT 20
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_total_days
  FROM (
    SELECT user_id, display_name, level, total_login_days AS value
    FROM public.profiles
    WHERE is_guild_member = TRUE
    ORDER BY total_login_days DESC, total_xp DESC, created_at ASC
    LIMIT 20
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_streak
  FROM (
    SELECT user_id, display_name, level, current_streak AS value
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
