-- 0018_nashi_live.sql
-- Phase 4: 新コンテンツ「梨Live」（Discord配信連動・双方向コメント・ログボ実況・お祝い通知・レベル＆装飾・OBS透過オーバーレイ）
-- Fail-Closed RLS（全テーブルで anon 権限完全剥奪・OBSトークンは SHA-256 ハッシュのみ service_role 専用テーブルで保持）

-- 1. 梨Live チャンネル連携設定テーブル（シングルトン id = 1）
CREATE TABLE IF NOT EXISTS public.live_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  watched_voice_channel_ids TEXT[] NOT NULL DEFAULT '{}'::text[],
  watched_stage_channel_ids TEXT[] NOT NULL DEFAULT '{}'::text[],
  comment_channel_id TEXT NOT NULL DEFAULT '',
  updated_by UUID REFERENCES public.profiles(user_id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.live_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- 2. 梨Live 現在の配信ステータス（シングルトン id = 1・Realtime同期対象）
CREATE TABLE IF NOT EXISTS public.live_status (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  is_live BOOLEAN NOT NULL DEFAULT FALSE,
  active_channel_id TEXT NOT NULL DEFAULT '',
  active_channel_name TEXT NOT NULL DEFAULT '',
  active_channel_type TEXT NOT NULL DEFAULT '' CHECK (active_channel_type IN ('', 'voice', 'stage', 'manual')),
  stream_title TEXT NOT NULL DEFAULT '',
  streamer_names TEXT[] NOT NULL DEFAULT '{}'::text[],
  started_at TIMESTAMPTZ,
  last_bot_heartbeat_at TIMESTAMPTZ,
  last_discord_sync_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.live_status (id, is_live)
VALUES (1, FALSE)
ON CONFLICT (id) DO NOTHING;

-- 3. 梨Live メンバー別プロフィール（Live専用XP・Lv.1〜100・コメント表示スタイル・サーバー側クールダウン管理）
CREATE TABLE IF NOT EXISTS public.live_profiles (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  live_xp INTEGER NOT NULL DEFAULT 0 CHECK (live_xp >= 0),
  live_level INTEGER NOT NULL DEFAULT 1 CHECK (live_level BETWEEN 1 AND 100),
  total_comments INTEGER NOT NULL DEFAULT 0 CHECK (total_comments >= 0),
  daily_xp_earned INTEGER NOT NULL DEFAULT 0 CHECK (daily_xp_earned >= 0),
  daily_xp_date_jst DATE,
  last_first_comment_date_jst DATE,
  last_comment_at TIMESTAMPTZ,
  last_xp_granted_at TIMESTAMPTZ,
  comment_style JSONB NOT NULL DEFAULT '{"nameColorId":"default","frameId":"standard","badgeId":"seedling"}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_live_profiles_touch_updated_at ON public.live_profiles;
CREATE TRIGGER trg_live_profiles_touch_updated_at
  BEFORE UPDATE ON public.live_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

-- 4. 梨Live コメント＆自動実況＆お祝い通知ストリーム
CREATE TABLE IF NOT EXISTS public.live_comments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  comment_type TEXT NOT NULL CHECK (comment_type IN ('chat', 'logboard_action', 'celebration', 'system')),
  source TEXT NOT NULL CHECK (source IN ('web', 'discord', 'system')),
  user_id UUID REFERENCES public.profiles(user_id) ON DELETE SET NULL,
  discord_message_id TEXT UNIQUE,
  author_discord_id TEXT,
  author_name TEXT NOT NULL CHECK (char_length(author_name) BETWEEN 1 AND 80),
  author_avatar_url TEXT,
  author_live_level INTEGER NOT NULL DEFAULT 1,
  body_text TEXT NOT NULL CHECK (char_length(body_text) BETWEEN 1 AND 600),
  style_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_live_comments_created
  ON public.live_comments (id DESC);

-- 5. OBS透過オーバーレイ用 閲覧専用トークン管理（シングルトン id = 1・service_role 完全専用・クライアントSELECT不可）
CREATE TABLE IF NOT EXISTS public.live_overlay_tokens (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  token_sha256 TEXT NOT NULL DEFAULT '',
  broadcast_channel_key TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  issued_by UUID REFERENCES public.profiles(user_id) ON DELETE SET NULL,
  issued_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.live_overlay_tokens (id, is_active)
VALUES (1, FALSE)
ON CONFLICT (id) DO NOTHING;

-- 6. Fail-Closed RLS 設定
ALTER TABLE public.live_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_settings FORCE ROW LEVEL SECURITY;

ALTER TABLE public.live_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_status FORCE ROW LEVEL SECURITY;

ALTER TABLE public.live_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.live_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_comments FORCE ROW LEVEL SECURITY;

ALTER TABLE public.live_overlay_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_overlay_tokens FORCE ROW LEVEL SECURITY;

REVOKE ALL ON
  public.live_settings,
  public.live_status,
  public.live_profiles,
  public.live_comments,
  public.live_overlay_tokens
FROM anon;

REVOKE INSERT, UPDATE, DELETE ON
  public.live_settings,
  public.live_status,
  public.live_profiles,
  public.live_comments,
  public.live_overlay_tokens
FROM authenticated;

-- live_overlay_tokens は authenticated からも SELECT 完全剥奪
REVOKE SELECT ON public.live_overlay_tokens FROM authenticated;

GRANT ALL ON
  public.live_settings,
  public.live_status,
  public.live_profiles,
  public.live_comments,
  public.live_overlay_tokens
TO service_role;

GRANT USAGE, SELECT ON SEQUENCE public.live_comments_id_seq TO service_role;

DROP POLICY IF EXISTS "members_select_live_settings" ON public.live_settings;
CREATE POLICY "members_select_live_settings"
  ON public.live_settings FOR SELECT TO authenticated
  USING (public.is_active_guild_member());

DROP POLICY IF EXISTS "members_select_live_status" ON public.live_status;
CREATE POLICY "members_select_live_status"
  ON public.live_status FOR SELECT TO authenticated
  USING (public.is_active_guild_member());

DROP POLICY IF EXISTS "members_select_live_profiles" ON public.live_profiles;
CREATE POLICY "members_select_live_profiles"
  ON public.live_profiles FOR SELECT TO authenticated
  USING (public.is_active_guild_member());

DROP POLICY IF EXISTS "members_select_live_comments" ON public.live_comments;
CREATE POLICY "members_select_live_comments"
  ON public.live_comments FOR SELECT TO authenticated
  USING (public.is_active_guild_member());

DROP POLICY IF EXISTS "service_role_all_live_settings" ON public.live_settings;
CREATE POLICY "service_role_all_live_settings"
  ON public.live_settings FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_live_status" ON public.live_status;
CREATE POLICY "service_role_all_live_status"
  ON public.live_status FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_live_profiles" ON public.live_profiles;
CREATE POLICY "service_role_all_live_profiles"
  ON public.live_profiles FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_live_comments" ON public.live_comments;
CREATE POLICY "service_role_all_live_comments"
  ON public.live_comments FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_live_overlay_tokens" ON public.live_overlay_tokens;
CREATE POLICY "service_role_all_live_overlay_tokens"
  ON public.live_overlay_tokens FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

-- 7. Supabase Realtime パブリケーション登録（live_status / live_comments のみ。live_overlay_tokens は絶対に追加しない）
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'live_status'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.live_status;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'live_comments'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.live_comments;
  END IF;
END;
$$;

-- 8. 梨Live レベル計算関数（shared/live-config.json の levelThresholds と完全一致）
CREATE OR REPLACE FUNCTION public.calculate_live_level(p_xp INTEGER)
RETURNS INTEGER
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_thresholds INTEGER[] := ARRAY[
    0, 30, 75, 135, 210, 300, 405, 525, 660, 810,
    975, 1140, 1305, 1470, 1635, 1800, 1965, 2130, 2295, 2460,
    2640, 2820, 3000, 3180, 3360, 3540, 3720, 3900, 4080, 4260,
    4455, 4650, 4845, 5040, 5235, 5430, 5625, 5820, 6015, 6210,
    6420, 6630, 6840, 7050, 7260, 7470, 7680, 7890, 8100, 8310,
    8535, 8760, 8985, 9210, 9435, 9660, 9885, 10110, 10335, 10560,
    10800, 11040, 11280, 11520, 11760, 12000, 12240, 12480, 12720, 12960,
    13215, 13470, 13725, 13980, 14235, 14490, 14745, 15000, 15255, 15510,
    15780, 16050, 16320, 16590, 16860, 17130, 17400, 17670, 17940, 18210,
    18500, 18790, 19080, 19370, 19660, 19950, 20240, 20530, 20820, 21110
  ];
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

-- 9. 梨Live コメント送信・レート制限・配信中XP加算・レベルアップ通知のアトミック行ロックRPC
CREATE OR REPLACE FUNCTION public.submit_live_comment_atomic(
  p_user_id UUID,
  p_body_text TEXT,
  p_comment_cooldown_sec INTEGER DEFAULT 3,
  p_xp_cooldown_sec INTEGER DEFAULT 60,
  p_base_xp INTEGER DEFAULT 15,
  p_first_bonus_xp INTEGER DEFAULT 15,
  p_daily_xp_limit INTEGER DEFAULT 300
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_jst_date DATE := (v_now AT TIME ZONE 'Asia/Tokyo')::DATE;
  v_prof public.profiles%ROWTYPE;
  v_lp public.live_profiles%ROWTYPE;
  v_status public.live_status%ROWTYPE;
  v_elapsed_comment NUMERIC;
  v_can_grant_xp BOOLEAN := FALSE;
  v_daily_before INTEGER := 0;
  v_first_bonus INTEGER := 0;
  v_raw_xp INTEGER := 0;
  v_granted_xp INTEGER := 0;
  v_xp_cooldown_rem INTEGER := 0;
  v_old_level INTEGER;
  v_new_xp INTEGER;
  v_new_level INTEGER;
  v_inserted public.live_comments%ROWTYPE;
BEGIN
  SELECT * INTO v_prof FROM public.profiles WHERE user_id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MEMBERSHIP_REQUIRED';
  END IF;

  INSERT INTO public.live_profiles (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_lp
  FROM public.live_profiles
  WHERE user_id = p_user_id
  FOR UPDATE;

  -- 連投スパム防止レート制限（3秒クールタイム）
  IF v_lp.last_comment_at IS NOT NULL THEN
    v_elapsed_comment := EXTRACT(EPOCH FROM (v_now - v_lp.last_comment_at));
    IF v_elapsed_comment < p_comment_cooldown_sec THEN
      RAISE EXCEPTION 'COMMENT_RATE_LIMITED:%', CEIL(p_comment_cooldown_sec - v_elapsed_comment)::INTEGER;
    END IF;
  END IF;

  SELECT * INTO v_status FROM public.live_status WHERE id = 1;

  IF v_lp.daily_xp_date_jst = v_jst_date THEN
    v_daily_before := v_lp.daily_xp_earned;
  ELSE
    v_daily_before := 0;
  END IF;

  -- 配信中（is_live = TRUE）かつXPクールダウン経過時のみ経験値を付与
  IF COALESCE(v_status.is_live, FALSE) THEN
    IF v_lp.last_xp_granted_at IS NULL
       OR EXTRACT(EPOCH FROM (v_now - v_lp.last_xp_granted_at)) >= p_xp_cooldown_sec THEN
      v_can_grant_xp := TRUE;
    ELSE
      v_xp_cooldown_rem := CEIL(
        p_xp_cooldown_sec - EXTRACT(EPOCH FROM (v_now - v_lp.last_xp_granted_at))
      )::INTEGER;
    END IF;
  END IF;

  IF v_can_grant_xp THEN
    IF v_lp.last_first_comment_date_jst IS DISTINCT FROM v_jst_date THEN
      v_first_bonus := p_first_bonus_xp;
    END IF;
    v_raw_xp := GREATEST(0, p_base_xp) + v_first_bonus;
    v_granted_xp := LEAST(v_raw_xp, GREATEST(0, p_daily_xp_limit - v_daily_before));
  END IF;

  v_old_level := v_lp.live_level;
  v_new_xp := v_lp.live_xp + v_granted_xp;
  v_new_level := public.calculate_live_level(v_new_xp);

  UPDATE public.live_profiles
  SET
    live_xp = v_new_xp,
    live_level = v_new_level,
    total_comments = v_lp.total_comments + 1,
    daily_xp_earned = v_daily_before + v_granted_xp,
    daily_xp_date_jst = CASE WHEN v_granted_xp > 0 THEN v_jst_date ELSE v_lp.daily_xp_date_jst END,
    last_first_comment_date_jst = CASE WHEN v_granted_xp > 0 AND v_first_bonus > 0 THEN v_jst_date ELSE v_lp.last_first_comment_date_jst END,
    last_comment_at = v_now,
    last_xp_granted_at = CASE WHEN v_granted_xp > 0 THEN v_now ELSE v_lp.last_xp_granted_at END
  WHERE user_id = p_user_id;

  INSERT INTO public.live_comments (
    comment_type, source, user_id, author_discord_id, author_name,
    author_avatar_url, author_live_level, body_text, style_snapshot, meta
  )
  VALUES (
    'chat',
    'web',
    p_user_id,
    v_prof.discord_id,
    v_prof.display_name,
    v_prof.avatar_url,
    v_new_level,
    p_body_text,
    COALESCE(v_lp.comment_style, '{}'::jsonb),
    jsonb_build_object('cosmetics', COALESCE(v_prof.equipped_cosmetics, '{}'::jsonb))
  )
  RETURNING * INTO v_inserted;

  -- Live レベルアップ時はお祝い自動通知も同時挿入
  IF v_new_level > v_old_level THEN
    INSERT INTO public.live_comments (
      comment_type, source, user_id, author_name, author_avatar_url,
      author_live_level, body_text, style_snapshot, meta
    )
    VALUES (
      'celebration',
      'system',
      p_user_id,
      v_prof.display_name,
      v_prof.avatar_url,
      v_new_level,
      format('🎉 【LIVE LEVEL UP!】%sさんが 梨Live Lv.%s にレベルアップしました！', v_prof.display_name, v_new_level),
      COALESCE(v_lp.comment_style, '{}'::jsonb),
      jsonb_build_object('event', 'live_level_up', 'new_level', v_new_level)
    );
  END IF;

  -- コメント履歴肥大化防止（古いコメントを最大600件に自動トリム）
  DELETE FROM public.live_comments
  WHERE id < (v_inserted.id - 600);

  RETURN jsonb_build_object(
    'comment', row_to_json(v_inserted),
    'rewards', jsonb_build_object(
      'is_live', COALESCE(v_status.is_live, FALSE),
      'gained_xp', v_granted_xp,
      'first_bonus_xp', v_first_bonus,
      'xp_cooldown_remaining', CASE WHEN v_granted_xp > 0 THEN p_xp_cooldown_sec ELSE v_xp_cooldown_rem END,
      'daily_xp_earned', v_daily_before + v_granted_xp,
      'daily_xp_limit', p_daily_xp_limit,
      'leveled_up', (v_new_level > v_old_level),
      'old_level', v_old_level,
      'new_level', v_new_level,
      'live_xp', v_new_xp,
      'total_comments', v_lp.total_comments + 1
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_live_comment_atomic(UUID, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_live_comment_atomic(UUID, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) TO service_role;

-- 10. 梨Portal サマリーRPC更新（梨Live のレベル・XP・累計コメント数も返却）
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
  v_tamakoro_best INTEGER := 0;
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
      'live_level', v_live_level,
      'equipped_cosmetics', COALESCE(v_prof.equipped_cosmetics, '{}'::jsonb)
    ),
    'overall_rank', (v_prof.level + v_arc_level + GREATEST(0, v_live_level - 1)),
    'latest_version', COALESCE(v_latest_ver, 'v3.0.0'),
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
