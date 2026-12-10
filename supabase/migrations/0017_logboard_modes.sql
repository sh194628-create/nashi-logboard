-- 0017_logboard_modes.sql
-- Phase 3: 梨LogBoard 3モード切替（通常 / セットログ / Twitter）対応スキーマ・Fail-Closed RLS・行ロックRPC
-- ※既存投稿データを一切破壊せず posts.meta jsonb を活用して拡張

-- 1. セットログモードの「1時間枠につき1人1回まで（上書き・重複不可）」をDBエンジンレベルで保証する部分ユニークインデックス
CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_setlog_unique_slot
  ON public.posts (
    user_id,
    (meta->>'setlog_day_jst'),
    ((meta->>'setlog_slot_hour')::INTEGER)
  )
  WHERE (meta->>'board_mode') = 'setlog';

CREATE INDEX IF NOT EXISTS idx_posts_board_mode_created
  ON public.posts ((meta->>'board_mode'), created_at DESC);

CREATE INDEX IF NOT EXISTS idx_posts_setlog_day
  ON public.posts ((meta->>'setlog_day_jst'), ((meta->>'setlog_slot_hour')::INTEGER))
  WHERE (meta->>'board_mode') = 'setlog';

-- 2. セットログ未投稿枠（zzz）の一言メモテーブル
CREATE TABLE IF NOT EXISTS public.setlog_slot_memos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  setlog_day_jst DATE NOT NULL,
  slot_hour SMALLINT NOT NULL CHECK (slot_hour BETWEEN 4 AND 27),
  memo_text TEXT NOT NULL CHECK (char_length(memo_text) BETWEEN 1 AND 240),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, setlog_day_jst, slot_hour)
);

CREATE INDEX IF NOT EXISTS idx_setlog_memos_day
  ON public.setlog_slot_memos (setlog_day_jst, slot_hour);

DROP TRIGGER IF EXISTS trg_setlog_memos_touch_updated_at ON public.setlog_slot_memos;
CREATE TRIGGER trg_setlog_memos_touch_updated_at
  BEFORE UPDATE ON public.setlog_slot_memos
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

-- 3. セットログ各枠へのスタンプ＆一言コメントテーブル
CREATE TABLE IF NOT EXISTS public.setlog_interactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  setlog_day_jst DATE NOT NULL,
  slot_hour SMALLINT NOT NULL CHECK (slot_hour BETWEEN 4 AND 27),
  actor_user_id UUID NOT NULL CONSTRAINT setlog_interactions_actor_user_id_fkey REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('stamp', 'comment')),
  stamp_id TEXT CHECK (
    (kind = 'stamp' AND stamp_id IN ('clap', 'pear', 'sparkle', 'coffee', 'zzz_moon', 'fire'))
    OR (kind = 'comment' AND stamp_id IS NULL)
  ),
  comment_text TEXT NOT NULL DEFAULT '' CHECK (char_length(comment_text) <= 240),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_setlog_interactions_day
  ON public.setlog_interactions (setlog_day_jst, slot_hour, created_at ASC);

-- 同一メンバーが同じ枠に同じスタンプを多重連打できないようユニーク制約（トグル対応）
CREATE UNIQUE INDEX IF NOT EXISTS idx_setlog_interactions_unique_stamp
  ON public.setlog_interactions (target_user_id, setlog_day_jst, slot_hour, actor_user_id, stamp_id)
  WHERE kind = 'stamp';

-- 4. Fail-Closed RLS 設定（anon ロール全剥奪・authenticated は有効メンバーの SELECT のみ・書き込みは RPC / service_role のみ）
ALTER TABLE public.setlog_slot_memos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.setlog_slot_memos FORCE ROW LEVEL SECURITY;

ALTER TABLE public.setlog_interactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.setlog_interactions FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.setlog_slot_memos, public.setlog_interactions FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.setlog_slot_memos, public.setlog_interactions FROM authenticated;
GRANT ALL ON public.setlog_slot_memos, public.setlog_interactions TO service_role;

DROP POLICY IF EXISTS "members_select_setlog_slot_memos" ON public.setlog_slot_memos;
CREATE POLICY "members_select_setlog_slot_memos"
  ON public.setlog_slot_memos
  FOR SELECT TO authenticated
  USING (public.is_active_guild_member());

DROP POLICY IF EXISTS "members_select_setlog_interactions" ON public.setlog_interactions;
CREATE POLICY "members_select_setlog_interactions"
  ON public.setlog_interactions
  FOR SELECT TO authenticated
  USING (public.is_active_guild_member());

DROP POLICY IF EXISTS "service_role_all_setlog_slot_memos" ON public.setlog_slot_memos;
CREATE POLICY "service_role_all_setlog_slot_memos"
  ON public.setlog_slot_memos FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_setlog_interactions" ON public.setlog_interactions;
CREATE POLICY "service_role_all_setlog_interactions"
  ON public.setlog_interactions FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

-- 5. Supabase Realtime パブリケーション登録
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'setlog_slot_memos'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.setlog_slot_memos;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'setlog_interactions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.setlog_interactions;
  END IF;
END;
$$;

-- 6. セットログ未投稿枠（zzz）一言メモ保存アトミックRPC（行ロック＆写真投稿済み枠への上書き防止＆レート制限）
CREATE OR REPLACE FUNCTION public.upsert_setlog_memo_atomic(
  p_user_id UUID,
  p_setlog_day_jst DATE,
  p_slot_hour SMALLINT,
  p_memo_text TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_prof public.profiles%ROWTYPE;
  v_now TIMESTAMPTZ := now();
  v_has_photo BOOLEAN := FALSE;
  v_recent_memo TIMESTAMPTZ;
  v_row public.setlog_slot_memos%ROWTYPE;
BEGIN
  SELECT * INTO v_prof
  FROM public.profiles
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MEMBERSHIP_REQUIRED';
  END IF;

  -- 既にその枠にセットログ写真が投稿されている場合は未投稿枠メモ不可
  SELECT EXISTS (
    SELECT 1 FROM public.posts p
    WHERE p.user_id = p_user_id
      AND (p.meta->>'board_mode') = 'setlog'
      AND (p.meta->>'setlog_day_jst') = to_char(p_setlog_day_jst, 'YYYY-MM-DD')
      AND ((p.meta->>'setlog_slot_hour')::INTEGER) = p_slot_hour
  ) INTO v_has_photo;

  IF v_has_photo THEN
    RAISE EXCEPTION 'SETLOG_SLOT_ALREADY_POSTED';
  END IF;

  -- 3秒連打制限
  SELECT MAX(updated_at) INTO v_recent_memo
  FROM public.setlog_slot_memos
  WHERE user_id = p_user_id;

  IF v_recent_memo IS NOT NULL AND (v_now - v_recent_memo) < interval '3 seconds' THEN
    RAISE EXCEPTION 'RATE_LIMITED';
  END IF;

  INSERT INTO public.setlog_slot_memos (user_id, setlog_day_jst, slot_hour, memo_text)
  VALUES (p_user_id, p_setlog_day_jst, p_slot_hour, p_memo_text)
  ON CONFLICT (user_id, setlog_day_jst, slot_hour) DO UPDATE
  SET memo_text = EXCLUDED.memo_text, updated_at = v_now
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'user_id', v_row.user_id,
    'author_name', v_prof.display_name,
    'setlog_day_jst', to_char(v_row.setlog_day_jst, 'YYYY-MM-DD'),
    'slot_hour', v_row.slot_hour,
    'memo_text', v_row.memo_text,
    'updated_at', v_row.updated_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_setlog_memo_atomic(UUID, DATE, SMALLINT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_setlog_memo_atomic(UUID, DATE, SMALLINT, TEXT) TO service_role;

-- 7. セットログ枠スタンプ（トグル）＆一言コメント追加アトミックRPC（行ロック＆レート制限）
CREATE OR REPLACE FUNCTION public.submit_setlog_interaction_atomic(
  p_actor_user_id UUID,
  p_target_user_id UUID,
  p_setlog_day_jst DATE,
  p_slot_hour SMALLINT,
  p_kind TEXT,
  p_stamp_id TEXT,
  p_comment_text TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_now TIMESTAMPTZ := now();
  v_existing_id UUID;
  v_last_comment_at TIMESTAMPTZ;
  v_slot_comment_count INTEGER := 0;
  v_inserted public.setlog_interactions%ROWTYPE;
BEGIN
  SELECT * INTO v_actor
  FROM public.profiles
  WHERE user_id = p_actor_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MEMBERSHIP_REQUIRED';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = p_target_user_id AND is_guild_member = TRUE) THEN
    RAISE EXCEPTION 'TARGET_NOT_FOUND';
  END IF;

  IF p_kind = 'stamp' THEN
    SELECT id INTO v_existing_id
    FROM public.setlog_interactions
    WHERE target_user_id = p_target_user_id
      AND setlog_day_jst = p_setlog_day_jst
      AND slot_hour = p_slot_hour
      AND actor_user_id = p_actor_user_id
      AND kind = 'stamp'
      AND stamp_id = p_stamp_id;

    IF v_existing_id IS NOT NULL THEN
      DELETE FROM public.setlog_interactions WHERE id = v_existing_id;
      RETURN jsonb_build_object('action', 'removed', 'id', v_existing_id);
    END IF;

    INSERT INTO public.setlog_interactions (
      target_user_id, setlog_day_jst, slot_hour, actor_user_id, kind, stamp_id, comment_text
    )
    VALUES (
      p_target_user_id, p_setlog_day_jst, p_slot_hour, p_actor_user_id, 'stamp', p_stamp_id, ''
    )
    RETURNING * INTO v_inserted;

    RETURN jsonb_build_object(
      'action', 'added',
      'item', jsonb_build_object(
        'id', v_inserted.id,
        'target_user_id', v_inserted.target_user_id,
        'setlog_day_jst', to_char(v_inserted.setlog_day_jst, 'YYYY-MM-DD'),
        'slot_hour', v_inserted.slot_hour,
        'actor_user_id', v_inserted.actor_user_id,
        'actor_name', v_actor.display_name,
        'actor_avatar_url', v_actor.avatar_url,
        'kind', 'stamp',
        'stamp_id', v_inserted.stamp_id,
        'comment_text', '',
        'created_at', v_inserted.created_at
      )
    );
  ELSIF p_kind = 'comment' THEN
    -- 一言コメントは4秒クールダウン＋1枠あたり1人5件まで
    SELECT MAX(created_at) INTO v_last_comment_at
    FROM public.setlog_interactions
    WHERE actor_user_id = p_actor_user_id AND kind = 'comment';

    IF v_last_comment_at IS NOT NULL AND (v_now - v_last_comment_at) < interval '4 seconds' THEN
      RAISE EXCEPTION 'RATE_LIMITED';
    END IF;

    SELECT COUNT(*) INTO v_slot_comment_count
    FROM public.setlog_interactions
    WHERE target_user_id = p_target_user_id
      AND setlog_day_jst = p_setlog_day_jst
      AND slot_hour = p_slot_hour
      AND actor_user_id = p_actor_user_id
      AND kind = 'comment';

    IF v_slot_comment_count >= 5 THEN
      RAISE EXCEPTION 'SLOT_COMMENT_LIMIT_REACHED';
    END IF;

    INSERT INTO public.setlog_interactions (
      target_user_id, setlog_day_jst, slot_hour, actor_user_id, kind, stamp_id, comment_text
    )
    VALUES (
      p_target_user_id, p_setlog_day_jst, p_slot_hour, p_actor_user_id, 'comment', NULL, p_comment_text
    )
    RETURNING * INTO v_inserted;

    RETURN jsonb_build_object(
      'action', 'added',
      'item', jsonb_build_object(
        'id', v_inserted.id,
        'target_user_id', v_inserted.target_user_id,
        'setlog_day_jst', to_char(v_inserted.setlog_day_jst, 'YYYY-MM-DD'),
        'slot_hour', v_inserted.slot_hour,
        'actor_user_id', v_inserted.actor_user_id,
        'actor_name', v_actor.display_name,
        'actor_avatar_url', v_actor.avatar_url,
        'kind', 'comment',
        'stamp_id', NULL,
        'comment_text', v_inserted.comment_text,
        'created_at', v_inserted.created_at
      )
    );
  ELSE
    RAISE EXCEPTION 'INVALID_INTERACTION_KIND';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_setlog_interaction_atomic(UUID, UUID, DATE, SMALLINT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_setlog_interaction_atomic(UUID, UUID, DATE, SMALLINT, TEXT, TEXT, TEXT) TO service_role;
