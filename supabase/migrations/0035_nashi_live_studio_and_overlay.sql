-- 0035_nashi_live_studio_and_overlay.sql
-- 梨Live 配信者モード・配信枠排他制御・メンバー別OBSトークン＆設定・ゲーム比率同期
-- Fail-Closed RLS（新規管理テーブルは anon / authenticated から完全遮断・service_role のみ操作）

-- 1. live_status へ配信者識別子・ゲーム比率カラムを追加（既存行互換）
ALTER TABLE public.live_status
  ADD COLUMN IF NOT EXISTS active_streamer_user_id UUID REFERENCES public.profiles(user_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS active_streamer_discord_id TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS streamer_discord_ids TEXT[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS game_aspect TEXT NOT NULL DEFAULT '16:10' CHECK (game_aspect IN ('16:10', '16:9'));

-- 2. メンバー別 OBS 読み取り専用トークン管理テーブル（service_role 完全専用・クライアントSELECT不可）
CREATE TABLE IF NOT EXISTS public.live_member_overlay_tokens (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  token_sha256 TEXT NOT NULL DEFAULT '',
  broadcast_channel_key TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  issued_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_live_member_overlay_tokens_sha256_active
  ON public.live_member_overlay_tokens (token_sha256)
  WHERE is_active = TRUE AND token_sha256 <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_live_member_overlay_tokens_channel_active
  ON public.live_member_overlay_tokens (broadcast_channel_key)
  WHERE is_active = TRUE AND broadcast_channel_key <> '';

-- 3. メンバー別 OBS オーバーレイ URL オプション設定テーブル（service_role 専用・Edge Function経由で本人のみ取得/更新）
CREATE TABLE IF NOT EXISTS public.live_streamer_configs (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  default_game_aspect TEXT NOT NULL DEFAULT '16:10' CHECK (default_game_aspect IN ('16:10', '16:9')),
  obsws_url TEXT NOT NULL DEFAULT '',
  obsws_password TEXT NOT NULL DEFAULT '',
  obsws_mic_name TEXT NOT NULL DEFAULT '',
  hide_labels BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Fail-Closed RLS（anon / authenticated ともに直接アクセス完全遮断）
ALTER TABLE public.live_member_overlay_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_member_overlay_tokens FORCE ROW LEVEL SECURITY;

ALTER TABLE public.live_streamer_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_streamer_configs FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.live_member_overlay_tokens, public.live_streamer_configs FROM anon, authenticated;
GRANT ALL ON public.live_member_overlay_tokens, public.live_streamer_configs TO service_role;

DROP POLICY IF EXISTS "service_role_all_live_member_overlay_tokens" ON public.live_member_overlay_tokens;
CREATE POLICY "service_role_all_live_member_overlay_tokens"
  ON public.live_member_overlay_tokens FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_live_streamer_configs" ON public.live_streamer_configs;
CREATE POLICY "service_role_all_live_streamer_configs"
  ON public.live_streamer_configs FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

-- 5. 配信枠の原子的取得・開始RPC（行ロックにより他人配信中の横取り・競合を完全防止）
CREATE OR REPLACE FUNCTION public.claim_live_stream_session(
  p_user_id UUID,
  p_stream_title TEXT DEFAULT '',
  p_game_aspect TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_prof public.profiles%ROWTYPE;
  v_status public.live_status%ROWTYPE;
  v_now TIMESTAMPTZ := now();
  v_is_self BOOLEAN := FALSE;
  v_next_aspect TEXT;
  v_next_title TEXT;
  v_updated public.live_status%ROWTYPE;
BEGIN
  SELECT * INTO v_prof FROM public.profiles WHERE user_id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MEMBERSHIP_REQUIRED';
  END IF;

  SELECT * INTO v_status FROM public.live_status WHERE id = 1 FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.live_status (id, is_live) VALUES (1, FALSE);
    SELECT * INTO v_status FROM public.live_status WHERE id = 1 FOR UPDATE;
  END IF;

  v_is_self :=
    v_status.active_streamer_user_id = p_user_id
    OR (v_prof.discord_id <> '' AND v_status.active_streamer_discord_id = v_prof.discord_id)
    OR (v_prof.discord_id <> '' AND v_prof.discord_id = ANY(COALESCE(v_status.streamer_discord_ids, '{}'::text[])));

  IF v_status.is_live AND NOT v_is_self THEN
    RAISE EXCEPTION 'STREAM_OCCUPIED:%', COALESCE(v_status.streamer_names[1], '他のメンバー');
  END IF;

  v_next_aspect := CASE
    WHEN p_game_aspect IN ('16:10', '16:9') THEN p_game_aspect
    WHEN v_status.game_aspect IN ('16:10', '16:9') THEN v_status.game_aspect
    ELSE '16:10'
  END;

  IF v_status.is_live AND v_status.active_channel_type IN ('voice', 'stage') AND v_is_self THEN
    -- Discord Bot検知で自分が既に配信中 → 検知情報を保持したまま配信者user_idを確定
    v_next_title := CASE
      WHEN btrim(COALESCE(p_stream_title, '')) <> '' THEN left(btrim(p_stream_title), 100)
      ELSE v_status.stream_title
    END;
    UPDATE public.live_status
    SET
      active_streamer_user_id = p_user_id,
      active_streamer_discord_id = v_prof.discord_id,
      stream_title = v_next_title,
      game_aspect = v_next_aspect,
      updated_at = v_now
    WHERE id = 1
    RETURNING * INTO v_updated;
  ELSE
    -- 新規手動セッション開始または自分の手動セッション継続
    v_next_title := CASE
      WHEN btrim(COALESCE(p_stream_title, '')) <> '' THEN left(btrim(p_stream_title), 100)
      WHEN v_status.is_live AND v_status.stream_title <> '' THEN v_status.stream_title
      ELSE v_prof.display_name || 'さんの配信'
    END;
    UPDATE public.live_status
    SET
      is_live = TRUE,
      active_channel_type = 'manual',
      active_channel_name = '梨Live 配信スタジオ',
      active_channel_id = '',
      active_streamer_user_id = p_user_id,
      active_streamer_discord_id = v_prof.discord_id,
      streamer_discord_ids = CASE WHEN v_prof.discord_id <> '' THEN ARRAY[v_prof.discord_id] ELSE '{}'::text[] END,
      streamer_names = ARRAY[v_prof.display_name],
      stream_title = v_next_title,
      game_aspect = v_next_aspect,
      started_at = COALESCE(v_status.started_at, v_now),
      updated_at = v_now
    WHERE id = 1
    RETURNING * INTO v_updated;
  END IF;

  RETURN row_to_json(v_updated)::jsonb;
END;
$$;

-- 6. 配信枠の原子的終了RPC（配信者本人のみ終了可能）
CREATE OR REPLACE FUNCTION public.release_live_stream_session(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_prof public.profiles%ROWTYPE;
  v_status public.live_status%ROWTYPE;
  v_is_self BOOLEAN := FALSE;
  v_updated public.live_status%ROWTYPE;
BEGIN
  SELECT * INTO v_prof FROM public.profiles WHERE user_id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MEMBERSHIP_REQUIRED';
  END IF;

  SELECT * INTO v_status FROM public.live_status WHERE id = 1 FOR UPDATE;

  v_is_self :=
    v_status.active_streamer_user_id = p_user_id
    OR (v_prof.discord_id <> '' AND v_status.active_streamer_discord_id = v_prof.discord_id)
    OR (v_prof.discord_id <> '' AND v_prof.discord_id = ANY(COALESCE(v_status.streamer_discord_ids, '{}'::text[])));

  IF v_status.is_live AND NOT v_is_self THEN
    RAISE EXCEPTION 'NOT_ACTIVE_STREAMER';
  END IF;

  UPDATE public.live_status
  SET
    is_live = FALSE,
    active_channel_id = '',
    active_channel_name = '',
    active_channel_type = '',
    stream_title = '',
    streamer_names = '{}'::text[],
    active_streamer_user_id = NULL,
    active_streamer_discord_id = '',
    streamer_discord_ids = '{}'::text[],
    started_at = NULL,
    updated_at = now()
  WHERE id = 1
  RETURNING * INTO v_updated;

  RETURN row_to_json(v_updated)::jsonb;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_live_stream_session(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_live_stream_session(UUID, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.release_live_stream_session(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_live_stream_session(UUID) TO service_role;
