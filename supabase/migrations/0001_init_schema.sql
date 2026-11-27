-- 0001_init_schema.sql
-- 梨LogBoard v1.0 初期スキーマ定義（後方互換性・拡張性重視）

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. ユーザープロフィール・所属状態・経験値・ログイン日数
CREATE TABLE IF NOT EXISTS public.profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  discord_id TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
  avatar_url TEXT,
  is_guild_member BOOLEAN NOT NULL DEFAULT FALSE,
  guild_verified_at TIMESTAMPTZ,
  total_xp INTEGER NOT NULL DEFAULT 0 CHECK (total_xp >= 0),
  level INTEGER NOT NULL DEFAULT 1 CHECK (level >= 1),
  total_login_days INTEGER NOT NULL DEFAULT 0 CHECK (total_login_days >= 0),
  current_streak INTEGER NOT NULL DEFAULT 0 CHECK (current_streak >= 0),
  longest_streak INTEGER NOT NULL DEFAULT 0 CHECK (longest_streak >= 0),
  last_post_at TIMESTAMPTZ,
  last_login_date_jst DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. 管理者専用アクセス上書き枠（即時ブロック・例外許可／クライアント完全不可視）
CREATE TABLE IF NOT EXISTS public.access_overrides (
  discord_id TEXT PRIMARY KEY,
  mode TEXT NOT NULL CHECK (mode IN ('allow', 'deny')),
  reason TEXT,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. ボード投稿（永続・重ね貼り／将来拡張用の meta jsonb を保持）
CREATE TABLE IF NOT EXISTS public.posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE RESTRICT,
  post_type TEXT NOT NULL CHECK (post_type IN ('text', 'image', 'draw')),
  body_text TEXT NOT NULL DEFAULT '' CHECK (char_length(body_text) <= 200),
  image_path TEXT,
  size_tier TEXT NOT NULL CHECK (size_tier IN ('sm', 'md', 'lg')),
  pos_x NUMERIC(7, 2) NOT NULL CHECK (pos_x >= 0 AND pos_x <= 1200),
  pos_y NUMERIC(7, 2) NOT NULL CHECK (pos_y >= 0 AND pos_y <= 1200),
  rotation NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (rotation >= -15 AND rotation <= 15),
  deco_id TEXT NOT NULL CHECK (char_length(deco_id) BETWEEN 1 AND 40),
  z_index BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. 経験値履歴（1日10回上限・月間ランキング・ログインボーナスの厳密管理）
CREATE TABLE IF NOT EXISTS public.xp_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  post_id UUID REFERENCES public.posts(id) ON DELETE SET NULL,
  reason TEXT NOT NULL CHECK (reason IN ('post', 'daily_first_post')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  jst_date DATE NOT NULL,
  jst_month TEXT NOT NULL CHECK (jst_month ~ '^\d{4}-\d{2}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. 今日のお題（フロント直書き禁止・RLS保護）
CREATE TABLE IF NOT EXISTS public.daily_topics (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  topic_text TEXT NOT NULL CHECK (char_length(topic_text) BETWEEN 1 AND 120),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. 過去ボードアーカイブ（Private Storage 参照）
CREATE TABLE IF NOT EXISTS public.archives (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_date_jst DATE NOT NULL,
  storage_path TEXT NOT NULL UNIQUE,
  post_count INTEGER NOT NULL DEFAULT 0 CHECK (post_count >= 0),
  caption TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. 更新履歴（メンバー限定閲覧・RLS保護）
CREATE TABLE IF NOT EXISTS public.changelogs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version TEXT NOT NULL UNIQUE CHECK (version ~ '^v?\d+\.\d+\.\d+$'),
  release_date_jst DATE NOT NULL,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- インデックス
CREATE INDEX IF NOT EXISTS idx_profiles_guild_active
  ON public.profiles (is_guild_member, guild_verified_at);
CREATE INDEX IF NOT EXISTS idx_profiles_total_xp
  ON public.profiles (total_xp DESC, level DESC);
CREATE INDEX IF NOT EXISTS idx_profiles_login_days
  ON public.profiles (total_login_days DESC);
CREATE INDEX IF NOT EXISTS idx_profiles_streak
  ON public.profiles (current_streak DESC);

CREATE INDEX IF NOT EXISTS idx_posts_z_index
  ON public.posts (z_index ASC);
CREATE INDEX IF NOT EXISTS idx_posts_created_at
  ON public.posts (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_user_id
  ON public.posts (user_id);

CREATE INDEX IF NOT EXISTS idx_xp_ledger_user_date
  ON public.xp_ledger (user_id, jst_date, reason);
CREATE INDEX IF NOT EXISTS idx_xp_ledger_month_user
  ON public.xp_ledger (jst_month, user_id);

CREATE INDEX IF NOT EXISTS idx_archives_date
  ON public.archives (snapshot_date_jst DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_changelogs_published_date
  ON public.changelogs (is_published, release_date_jst DESC, created_at DESC);

-- updated_at 自動更新トリガ
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_touch_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_touch_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();
