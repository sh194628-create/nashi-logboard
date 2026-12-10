-- 0019_arcade_spectate.sql
-- Phase 5: 梨Arcade リアルタイム観戦・幽霊ルーム自動終了（ハートビート＆タイムアウト）・応援リアクションレート制限
-- Fail-Closed RLS 徹底（anon 権限完全剥奪・書き込みはすべて service_role / Edge Function 経由のみ）

-- 1. 現在プレイ中のメンバーセッション管理（1ユーザー1行 UPSERT でDB肥大化ゼロ・28秒無応答で自動失効）
CREATE TABLE IF NOT EXISTS public.arcade_live_sessions (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  session_token UUID NOT NULL DEFAULT gen_random_uuid(),
  game_id TEXT NOT NULL CHECK (char_length(game_id) BETWEEN 2 AND 40),
  game_title TEXT NOT NULL CHECK (char_length(game_title) BETWEEN 1 AND 60),
  status TEXT NOT NULL DEFAULT 'playing' CHECK (status IN ('playing', 'paused')),
  score_label TEXT NOT NULL DEFAULT '' CHECK (char_length(score_label) <= 60),
  stage_label TEXT NOT NULL DEFAULT '' CHECK (char_length(stage_label) <= 60),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_arcade_live_sessions_heartbeat
  ON public.arcade_live_sessions (last_heartbeat_at DESC);

-- 2. 観戦リアクション・コメント送信レート制限管理（service_role 専用・行ロック制御）
CREATE TABLE IF NOT EXISTS public.arcade_spectator_cooldowns (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  last_stamp_at TIMESTAMPTZ,
  last_comment_at TIMESTAMPTZ
);

-- 3. Fail-Closed RLS 設定
ALTER TABLE public.arcade_live_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_live_sessions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.arcade_spectator_cooldowns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_spectator_cooldowns FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.arcade_live_sessions, public.arcade_spectator_cooldowns FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.arcade_live_sessions, public.arcade_spectator_cooldowns FROM authenticated;
REVOKE SELECT ON public.arcade_spectator_cooldowns FROM authenticated;

GRANT ALL ON public.arcade_live_sessions, public.arcade_spectator_cooldowns TO service_role;

DROP POLICY IF EXISTS "members_select_arcade_live_sessions" ON public.arcade_live_sessions;
CREATE POLICY "members_select_arcade_live_sessions"
  ON public.arcade_live_sessions
  FOR SELECT TO authenticated
  USING (public.is_active_guild_member());

DROP POLICY IF EXISTS "service_role_all_arcade_live_sessions" ON public.arcade_live_sessions;
CREATE POLICY "service_role_all_arcade_live_sessions"
  ON public.arcade_live_sessions FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_arcade_spectator_cooldowns" ON public.arcade_spectator_cooldowns;
CREATE POLICY "service_role_all_arcade_spectator_cooldowns"
  ON public.arcade_spectator_cooldowns FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

-- 4. Supabase Realtime パブリケーション登録（ロビーのプレイ中一覧リアルタイム反映用）
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'arcade_live_sessions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.arcade_live_sessions;
  END IF;
END;
$$;

-- 5. 幽霊ルーム（28秒以上ハートビート途絶）を自動削除したうえで現在プレイ中一覧を返すRPC
CREATE OR REPLACE FUNCTION public.get_active_arcade_live_sessions()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cutoff TIMESTAMPTZ := now() - interval '28 seconds';
  v_list JSONB;
BEGIN
  DELETE FROM public.arcade_live_sessions
  WHERE last_heartbeat_at < v_cutoff;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_list
  FROM (
    SELECT
      ls.user_id,
      ls.session_token,
      p.display_name,
      p.avatar_url,
      COALESCE(p.equipped_cosmetics, '{}'::jsonb) AS equipped_cosmetics,
      COALESCE(ap.arcade_level, 1) AS arcade_level,
      ls.game_id,
      ls.game_title,
      ls.status,
      ls.score_label,
      ls.stage_label,
      ls.started_at,
      ls.last_heartbeat_at
    FROM public.arcade_live_sessions ls
    INNER JOIN public.profiles p ON p.user_id = ls.user_id
    LEFT JOIN public.arcade_profiles ap ON ap.user_id = ls.user_id
    WHERE p.is_guild_member = TRUE
      AND ls.last_heartbeat_at >= v_cutoff
    ORDER BY ls.started_at DESC
    LIMIT 24
  ) t;

  RETURN v_list;
END;
$$;

REVOKE ALL ON FUNCTION public.get_active_arcade_live_sessions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_active_arcade_live_sessions() TO service_role;

-- 6. 観戦リアクション・コメントの行ロック付きレート制限検査RPC（スタンプ2秒・コメント4秒クールダウン）
CREATE OR REPLACE FUNCTION public.check_arcade_reaction_rate_limit(
  p_actor_user_id UUID,
  p_target_user_id UUID,
  p_kind TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_cd public.arcade_spectator_cooldowns%ROWTYPE;
BEGIN
  -- 観戦対象がアクティブにプレイ中か確認（28秒以内のハートビート必須）
  IF NOT EXISTS (
    SELECT 1 FROM public.arcade_live_sessions
    WHERE user_id = p_target_user_id
      AND last_heartbeat_at >= (v_now - interval '28 seconds')
  ) THEN
    RAISE EXCEPTION 'TARGET_SESSION_ENDED';
  END IF;

  INSERT INTO public.arcade_spectator_cooldowns (user_id)
  VALUES (p_actor_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_cd
  FROM public.arcade_spectator_cooldowns
  WHERE user_id = p_actor_user_id
  FOR UPDATE;

  IF p_kind = 'stamp' THEN
    IF v_cd.last_stamp_at IS NOT NULL AND (v_now - v_cd.last_stamp_at) < interval '2 seconds' THEN
      RAISE EXCEPTION 'REACTION_RATE_LIMITED';
    END IF;
    UPDATE public.arcade_spectator_cooldowns
    SET last_stamp_at = v_now
    WHERE user_id = p_actor_user_id;
  ELSIF p_kind = 'comment' THEN
    IF v_cd.last_comment_at IS NOT NULL AND (v_now - v_cd.last_comment_at) < interval '4 seconds' THEN
      RAISE EXCEPTION 'REACTION_RATE_LIMITED';
    END IF;
    UPDATE public.arcade_spectator_cooldowns
    SET last_comment_at = v_now
    WHERE user_id = p_actor_user_id;
  ELSE
    RAISE EXCEPTION 'INVALID_REACTION_KIND';
  END IF;

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.check_arcade_reaction_rate_limit(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_arcade_reaction_rate_limit(UUID, UUID, TEXT) TO service_role;
