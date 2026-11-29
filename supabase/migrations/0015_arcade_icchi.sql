-- 0015_arcade_icchi.sql
-- 梨Arcade 新ゲーム『一致するまで終われまテン』（最大20人マルチプレイ・264問オリジナルお題・カンニング防止RLS・Privateバケット）

-- 1. 手書き回答用 Private Storage バケット作成（80KB上限・WebP/PNG限定・完全非公開）
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'icchi-drawings',
  'icchi-drawings',
  FALSE,
  81920,
  ARRAY['image/webp', 'image/png']
)
ON CONFLICT (id) DO UPDATE
SET
  public = FALSE,
  file_size_limit = 81920,
  allowed_mime_types = ARRAY['image/webp', 'image/png'];

-- 2. 完全オリジナルお題マスター（8ジャンル × 33問 ＝ 264問）
CREATE TABLE IF NOT EXISTS public.arcade_icchi_prompts (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  genre TEXT NOT NULL,
  prompt_text TEXT NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_icchi_prompts_genre
  ON public.arcade_icchi_prompts (is_active, genre);

-- 3. マルチプレイルーム管理テーブル（最大20人・軽量Realtime同期対象）
CREATE TABLE IF NOT EXISTS public.arcade_icchi_rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_title TEXT NOT NULL CHECK (char_length(room_title) BETWEEN 1 AND 40),
  host_user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'answering', 'revealing', 'finished')),
  selected_genres TEXT[] NOT NULL DEFAULT '{}'::text[],
  win_mode TEXT NOT NULL DEFAULT 'total' CHECK (win_mode IN ('total', 'streak', 'endless')),
  target_clears INTEGER NOT NULL DEFAULT 10 CHECK (target_clears BETWEEN 1 AND 50),
  time_limit_sec INTEGER NOT NULL DEFAULT 0 CHECK (time_limit_sec IN (0, 30, 45, 60, 90)),
  round_number INTEGER NOT NULL DEFAULT 0 CHECK (round_number >= 0),
  clear_count INTEGER NOT NULL DEFAULT 0 CHECK (clear_count >= 0),
  streak_count INTEGER NOT NULL DEFAULT 0 CHECK (streak_count >= 0),
  current_prompt_id BIGINT,
  current_prompt_genre TEXT NOT NULL DEFAULT '',
  current_prompt_text TEXT NOT NULL DEFAULT '',
  round_deadline_at TIMESTAMPTZ,
  player_count INTEGER NOT NULL DEFAULT 1 CHECK (player_count BETWEEN 0 AND 20),
  answered_count INTEGER NOT NULL DEFAULT 0 CHECK (answered_count >= 0),
  auto_matched BOOLEAN NOT NULL DEFAULT FALSE,
  last_judgment TEXT CHECK (last_judgment IS NULL OR last_judgment IN ('matched', 'unmatched')),
  used_prompt_ids BIGINT[] NOT NULL DEFAULT '{}'::bigint[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_icchi_rooms_status_updated
  ON public.arcade_icchi_rooms (status, updated_at DESC);

DROP TRIGGER IF EXISTS trg_icchi_rooms_touch_updated_at ON public.arcade_icchi_rooms;
CREATE TRIGGER trg_icchi_rooms_touch_updated_at
  BEFORE UPDATE ON public.arcade_icchi_rooms
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

-- 4. ルーム参加者テーブル（1部屋最大20行・回答本文は一切含まない）
CREATE TABLE IF NOT EXISTS public.arcade_icchi_players (
  room_id UUID NOT NULL REFERENCES public.arcade_icchi_rooms(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  has_answered BOOLEAN NOT NULL DEFAULT FALSE,
  vote TEXT CHECK (vote IS NULL OR vote IN ('ok', 'ng')),
  reward_xp_granted INTEGER NOT NULL DEFAULT 0,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_icchi_players_room
  ON public.arcade_icchi_players (room_id, joined_at ASC);

-- 5. ラウンド回答テーブル（カンニング防止のためクライアント直接SELECT完全禁止・service_role専用）
CREATE TABLE IF NOT EXISTS public.arcade_icchi_answers (
  room_id UUID NOT NULL REFERENCES public.arcade_icchi_rooms(id) ON DELETE CASCADE,
  round_number INTEGER NOT NULL,
  user_id UUID NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  answer_type TEXT NOT NULL CHECK (answer_type IN ('text', 'draw')),
  answer_text TEXT NOT NULL DEFAULT '' CHECK (char_length(answer_text) <= 160),
  normalized_text TEXT NOT NULL DEFAULT '',
  drawing_path TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, round_number, user_id)
);

-- 6. Fail-Closed RLS 設定
ALTER TABLE public.arcade_icchi_prompts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_icchi_prompts FORCE ROW LEVEL SECURITY;

ALTER TABLE public.arcade_icchi_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_icchi_rooms FORCE ROW LEVEL SECURITY;

ALTER TABLE public.arcade_icchi_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_icchi_players FORCE ROW LEVEL SECURITY;

ALTER TABLE public.arcade_icchi_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arcade_icchi_answers FORCE ROW LEVEL SECURITY;

REVOKE ALL ON
  public.arcade_icchi_prompts,
  public.arcade_icchi_rooms,
  public.arcade_icchi_players,
  public.arcade_icchi_answers
FROM anon;

REVOKE INSERT, UPDATE, DELETE ON
  public.arcade_icchi_prompts,
  public.arcade_icchi_rooms,
  public.arcade_icchi_players,
  public.arcade_icchi_answers
FROM authenticated;

-- prompts と answers は authenticated からも SELECT 剥奪（お題一覧抜き取り＆回答カンニング完全防止）
REVOKE SELECT ON public.arcade_icchi_prompts, public.arcade_icchi_answers FROM authenticated;

GRANT ALL ON
  public.arcade_icchi_prompts,
  public.arcade_icchi_rooms,
  public.arcade_icchi_players,
  public.arcade_icchi_answers
TO service_role;

-- rooms と players のみ有効サーバーメンバーに SELECT 許可（Realtime 通知受信用）
DROP POLICY IF EXISTS "members_select_icchi_rooms" ON public.arcade_icchi_rooms;
CREATE POLICY "members_select_icchi_rooms"
  ON public.arcade_icchi_rooms
  FOR SELECT TO authenticated
  USING (public.is_active_guild_member());

DROP POLICY IF EXISTS "members_select_icchi_players" ON public.arcade_icchi_players;
CREATE POLICY "members_select_icchi_players"
  ON public.arcade_icchi_players
  FOR SELECT TO authenticated
  USING (public.is_active_guild_member());

-- service_role ポリシー
DROP POLICY IF EXISTS "service_role_all_icchi_prompts" ON public.arcade_icchi_prompts;
CREATE POLICY "service_role_all_icchi_prompts"
  ON public.arcade_icchi_prompts FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_icchi_rooms" ON public.arcade_icchi_rooms;
CREATE POLICY "service_role_all_icchi_rooms"
  ON public.arcade_icchi_rooms FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_icchi_players" ON public.arcade_icchi_players;
CREATE POLICY "service_role_all_icchi_players"
  ON public.arcade_icchi_players FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_icchi_answers" ON public.arcade_icchi_answers;
CREATE POLICY "service_role_all_icchi_answers"
  ON public.arcade_icchi_answers FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

-- 7. Supabase Realtime パブリケーションへ rooms / players を追加（answers は絶対に追加しない）
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'arcade_icchi_rooms'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.arcade_icchi_rooms;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'arcade_icchi_players'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.arcade_icchi_players;
  END IF;
END;
$$;

-- 8. マルチプレイ達成時の Arcade XP 付与アトミックRPC（1日300pt上限・初プレイボーナス共有）
CREATE OR REPLACE FUNCTION public.grant_arcade_multi_xp(
  p_user_id UUID,
  p_base_xp INTEGER,
  p_daily_xp_limit INTEGER DEFAULT 300,
  p_first_play_bonus INTEGER DEFAULT 15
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
  v_daily_before INTEGER := 0;
  v_is_first_today BOOLEAN := FALSE;
  v_bonus_first INTEGER := 0;
  v_raw_xp INTEGER := 0;
  v_granted_xp INTEGER := 0;
  v_old_level INTEGER;
  v_new_xp INTEGER;
  v_new_level INTEGER;
BEGIN
  INSERT INTO public.arcade_profiles (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_arc
  FROM public.arcade_profiles
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF v_arc.daily_xp_date_jst = v_jst_date THEN
    v_daily_before := v_arc.daily_xp_earned;
  END IF;

  IF v_arc.last_first_play_date_jst IS DISTINCT FROM v_jst_date THEN
    v_is_first_today := TRUE;
    v_bonus_first := p_first_play_bonus;
  END IF;

  v_raw_xp := GREATEST(0, p_base_xp) + v_bonus_first;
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
    'gained_xp', v_granted_xp,
    'leveled_up', (v_new_level > v_old_level),
    'old_level', v_old_level,
    'new_level', v_new_level,
    'arcade_xp', v_new_xp,
    'daily_xp_earned', v_daily_before + v_granted_xp
  );
END;
$$;

REVOKE ALL ON FUNCTION public.grant_arcade_multi_xp(UUID, INTEGER, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_arcade_multi_xp(UUID, INTEGER, INTEGER, INTEGER) TO service_role;

-- 9. 完全オリジナル日本語お題シード登録（全264問）
INSERT INTO public.arcade_icchi_prompts (genre, prompt_text, is_active)
VALUES
  ('食べ物・飲み物', 'おにぎりの定番の具といえば？', TRUE),
  ('食べ物・飲み物', '目玉焼きにかける調味料といえば？', TRUE),
  ('食べ物・飲み物', '回転寿司で最初に頼む定番ネタといえば？', TRUE),
  ('食べ物・飲み物', '焼肉で最初に焼くお肉といえば？', TRUE),
  ('食べ物・飲み物', 'カレーライスのトッピングの王道といえば？', TRUE),
  ('食べ物・飲み物', '冬にみんなで囲む鍋料理の定番といえば？', TRUE),
  ('食べ物・飲み物', 'パンに塗るものの定番といえば？', TRUE),
  ('食べ物・飲み物', '映画館で食べるフードの定番といえば？', TRUE),
  ('食べ物・飲み物', '朝ごはんの汁物の定番といえば？', TRUE),
  ('食べ物・飲み物', 'アイスクリームの王道フレーバーといえば？', TRUE),
  ('食べ物・飲み物', 'ラーメンの定番の味（スープ）といえば？', TRUE),
  ('食べ物・飲み物', 'お弁当に入っていると嬉しいおかず第1位は？', TRUE),
  ('食べ物・飲み物', '居酒屋や食事会の最初の乾杯ドリンク（ソフトドリンク含む）といえば？', TRUE),
  ('食べ物・飲み物', 'たこ焼きの上にかけるものの定番といえば？', TRUE),
  ('食べ物・飲み物', 'ショートケーキの上に乗っている果物といえば？', TRUE),
  ('食べ物・飲み物', '夏の冷たい麺料理といえば？', TRUE),
  ('食べ物・飲み物', 'ピザの定番メニューといえば？', TRUE),
  ('食べ物・飲み物', '中華料理の王道メニューといえば？', TRUE),
  ('食べ物・飲み物', '秋の味覚の代表格といえば？', TRUE),
  ('食べ物・飲み物', 'おでんの具で一番人気の定番といえば？', TRUE),
  ('食べ物・飲み物', 'フライドポテトにつけるものといえば？', TRUE),
  ('食べ物・飲み物', '喫茶店・カフェの定番メニューといえば？', TRUE),
  ('食べ物・飲み物', '日本の国民食といえば何？', TRUE),
  ('食べ物・飲み物', 'お祭り屋台の甘い食べ物の定番といえば？', TRUE),
  ('食べ物・飲み物', '夜食につい食べたくなるものといえば？', TRUE),
  ('食べ物・飲み物', 'ハンバーガーショップのサイドメニューといえば？', TRUE),
  ('食べ物・飲み物', 'サンドイッチの定番の具といえば？', TRUE),
  ('食べ物・飲み物', 'たい焼きの中身の定番といえば？', TRUE),
  ('食べ物・飲み物', 'しゃぶしゃぶのタレといえば「ポン酢」と「ごまだれ」どっち？', TRUE),
  ('食べ物・飲み物', '焼き鳥の定番部位といえば？', TRUE),
  ('食べ物・飲み物', 'パスタの定番ソースといえば？', TRUE),
  ('食べ物・飲み物', '自動販売機でよく買う飲み物といえば？', TRUE),
  ('食べ物・飲み物', '梨を使ったスイーツといえば何を思い浮かべる？', TRUE),
  ('生き物・自然', '動物園で一番人気の大型動物といえば？', TRUE),
  ('生き物・自然', '水族館のショーの主役といえば？', TRUE),
  ('生き物・自然', '足が一番速い動物といえば？', TRUE),
  ('生き物・自然', '百獣の王といえば？', TRUE),
  ('生き物・自然', '春を告げる代表的な花といえば？', TRUE),
  ('生き物・自然', '夏を代表する昆虫といえば？', TRUE),
  ('生き物・自然', '首が長い動物といえば？', TRUE),
  ('生き物・自然', 'ペットとして飼う動物の定番といえば？', TRUE),
  ('生き物・自然', '夜行性の鳥といえば？', TRUE),
  ('生き物・自然', '南極にいる鳥といえば？', TRUE),
  ('生き物・自然', 'オーストラリアの代表的な動物といえば？', TRUE),
  ('生き物・自然', '海の中で一番大きな生き物といえば？', TRUE),
  ('生き物・自然', '赤くて丸い模様がある小さな虫といえば？', TRUE),
  ('生き物・自然', '冬眠する動物といえば？', TRUE),
  ('生き物・自然', '虹の色といえば何色を思い浮かべる？（数字で）', TRUE),
  ('生き物・自然', '太陽系の惑星で地球の次に思い浮かぶ星は？', TRUE),
  ('生き物・自然', '日本の高い山といえば？', TRUE),
  ('生き物・自然', '梅雨の時期によく見かける生き物といえば？', TRUE),
  ('生き物・自然', '白と黒の模様の動物といえば？', TRUE),
  ('生き物・自然', '鼻が長い動物といえば？', TRUE),
  ('生き物・自然', '夏に咲く黄色い大きな花といえば？', TRUE),
  ('生き物・自然', '海の危険な生き物といえば？', TRUE),
  ('生き物・自然', 'しゃべる鳥といえば？', TRUE),
  ('生き物・自然', '砂漠を歩くコブのある動物といえば？', TRUE),
  ('生き物・自然', '木の上でユーカリを食べる動物といえば？', TRUE),
  ('生き物・自然', '秋の夜に鳴く虫といえば？', TRUE),
  ('生き物・自然', 'ハサミを持った水辺の生き物といえば？', TRUE),
  ('生き物・自然', '川を上る魚といえば？', TRUE),
  ('生き物・自然', 'トゲトゲした丸まる小動物といえば？', TRUE),
  ('生き物・自然', '日本の国鳥、または昔話に出てくる鳥といえば？', TRUE),
  ('生き物・自然', '四つ葉を見つけると幸せになれる植物といえば？', TRUE),
  ('生き物・自然', '空に浮かぶ雲の種類で一番有名な名前は？', TRUE),
  ('生き物・自然', '果樹園で秋に旬を迎える丸い果物といえば？', TRUE),
  ('学校・日常あるある', '朝起きて最初にする行動といえば？', TRUE),
  ('学校・日常あるある', '小学校の好きだった教科の定番といえば？', TRUE),
  ('学校・日常あるある', '運動会の花形種目といえば？', TRUE),
  ('学校・日常あるある', '筆箱の中に必ず入っている文房具といえば？', TRUE),
  ('学校・日常あるある', '給食で大人気だったメニューといえば？', TRUE),
  ('学校・日常あるある', 'テスト前日についやってしまう行動といえば？', TRUE),
  ('学校・日常あるある', '修学旅行の定番の行き先といえば？', TRUE),
  ('学校・日常あるある', '学校の休み時間の過ごし方といえば？', TRUE),
  ('学校・日常あるある', '寝る直前につい見てしまうものといえば？', TRUE),
  ('学校・日常あるある', 'コンビニについ寄ったときに買ってしまうものといえば？', TRUE),
  ('学校・日常あるある', '雨の日に出かけるときの必需品といえば？', TRUE),
  ('学校・日常あるある', '遅刻しそうなときの言い訳の定番といえば？', TRUE),
  ('学校・日常あるある', '掃除の時間にホウキを持つとついやってしまうことは？', TRUE),
  ('学校・日常あるある', '音楽の授業で習った楽器の定番といえば？', TRUE),
  ('学校・日常あるある', '体育館で行う球技の定番といえば？', TRUE),
  ('学校・日常あるある', '夏休みの宿題で最後まで残りがちなものといえば？', TRUE),
  ('学校・日常あるある', '電車やバスの中で過ごすとき何をする？', TRUE),
  ('学校・日常あるある', 'お風呂で最初に洗う場所といえば？', TRUE),
  ('学校・日常あるある', '目覚まし時計のスヌーズは何分おきにする？', TRUE),
  ('学校・日常あるある', '黒板を消す道具の名前、どう呼んでいた？', TRUE),
  ('学校・日常あるある', '卒業式で歌う定番の曲といえば？', TRUE),
  ('学校・日常あるある', '休日に家でゴロゴロするときのお供といえば？', TRUE),
  ('学校・日常あるある', 'スマホの充電が残り何％になったら焦り始める？', TRUE),
  ('学校・日常あるある', '遠足のおやつで定番のお菓子といえば？', TRUE),
  ('学校・日常あるある', 'じゃんけんで最初に出しがちな手といえば？', TRUE),
  ('学校・日常あるある', '席替えで一番人気の席はどこ？', TRUE),
  ('学校・日常あるある', '買い物に行ってレジ袋がないときどうする？', TRUE),
  ('学校・日常あるある', '美容院・床屋でちょっと緊張する瞬間といえば？', TRUE),
  ('学校・日常あるある', '図書室で借りた本の定番ジャンルといえば？', TRUE),
  ('学校・日常あるある', '冬の朝、布団から出るのにあと何分粘る？', TRUE),
  ('学校・日常あるある', 'カバンの中に常に入れている必需品といえば？', TRUE),
  ('学校・日常あるある', '集合写真のときにやりがちなポーズといえば？', TRUE),
  ('学校・日常あるある', '日曜日の夜に感じる気持ちを一言で表すと？', TRUE),
  ('エンタメ・遊び', 'トランプの定番ゲームといえば？', TRUE),
  ('エンタメ・遊び', '遊園地の絶叫マシンの代表格といえば？', TRUE),
  ('エンタメ・遊び', '昔ながらの公園の外遊びといえば？', TRUE),
  ('エンタメ・遊び', 'ファンタジーRPGの最初の武器といえば？', TRUE),
  ('エンタメ・遊び', 'ファンタジーRPGの最初の弱いモンスターといえば？', TRUE),
  ('エンタメ・遊び', 'ボードゲームの定番といえば？', TRUE),
  ('エンタメ・遊び', 'カラオケで最初に盛り上がる定番ジャンルといえば？', TRUE),
  ('エンタメ・遊び', 'お正月に遊ぶ伝統的な遊びといえば？', TRUE),
  ('エンタメ・遊び', 'ゲームセンターにある定番の筐体ジャンルといえば？', TRUE),
  ('エンタメ・遊び', '手品（マジック）で使う小道具の定番といえば？', TRUE),
  ('エンタメ・遊び', '昔話の主人公で一番有名なのは誰？', TRUE),
  ('エンタメ・遊び', '運動系スポーツで世界的に一番競技人口が多い球技といえば？', TRUE),
  ('エンタメ・遊び', 'バンドの花形楽器といえば？', TRUE),
  ('エンタメ・遊び', '映画の定番ジャンルといえば？', TRUE),
  ('エンタメ・遊び', 'おとぎ話に出てくる乗り物といえば（かぼちゃの…）？', TRUE),
  ('エンタメ・遊び', 'パズルゲームの定番といえばどんな仕組み？', TRUE),
  ('エンタメ・遊び', 'キャンプの夜にみんなで囲むものといえば？', TRUE),
  ('エンタメ・遊び', 'ボウリングで全部倒したときの呼び方は？', TRUE),
  ('エンタメ・遊び', '野球で一番盛り上がる打撃結果といえば？', TRUE),
  ('エンタメ・遊び', 'かくれんぼで鬼が最初に数える秒数は？', TRUE),
  ('エンタメ・遊び', 'だるまさんがころんだ、の後に続くアレンジルールといえば？', TRUE),
  ('エンタメ・遊び', 'クイズ番組の早押しボタンの色といえば何色？', TRUE),
  ('エンタメ・遊び', 'RPGの回復アイテムの定番名称といえば？', TRUE),
  ('エンタメ・遊び', 'レースゲームで邪魔アイテムの定番といえば？', TRUE),
  ('エンタメ・遊び', '推理小説の犯人が言いがちなセリフや状況といえば？', TRUE),
  ('エンタメ・遊び', 'お化け屋敷の定番のお化けといえば？', TRUE),
  ('エンタメ・遊び', '花火大会のクライマックスを飾る大玉のかけ声といえば？', TRUE),
  ('エンタメ・遊び', '温泉に入ったあとに飲む定番の一杯といえば？', TRUE),
  ('エンタメ・遊び', 'ゲームで「隠しコマンド」の最初に入力する方向といえば？', TRUE),
  ('エンタメ・遊び', '福引（ガラガラ抽選器）の1等の玉の色といえば何色？', TRUE),
  ('エンタメ・遊び', '表彰台の1位のメダルの色といえば？', TRUE),
  ('エンタメ・遊び', 'じゃんけん以外の順番決めの掛け声といえば？', TRUE),
  ('エンタメ・遊び', '梨Arcadeで最初に公開された3Dボールゲームの名前は？', TRUE),
  ('色・モノ・連想', '「赤い果物」といえば？', TRUE),
  ('色・モノ・連想', '「黄色い果物」といえば？', TRUE),
  ('色・モノ・連想', '「緑色の野菜」といえば？', TRUE),
  ('色・モノ・連想', '「白い食べ物」といえば？', TRUE),
  ('色・モノ・連想', '「丸くて甘いお菓子」といえば？', TRUE),
  ('色・モノ・連想', '「サイレンを鳴らす赤い車」といえば？', TRUE),
  ('色・モノ・連想', '「空を飛ぶ乗り物」といえば？', TRUE),
  ('色・モノ・連想', '「時間を見るもの」といえば？', TRUE),
  ('色・モノ・連想', '「光るもの」といえば何を思い浮かべる？', TRUE),
  ('色・モノ・連想', '「フワフワしたもの」といえば？', TRUE),
  ('色・モノ・連想', '「冷たくて硬いもの」といえば？', TRUE),
  ('色・モノ・連想', '「いい匂いがするもの」といえば？', TRUE),
  ('色・モノ・連想', '「鍵をかける場所」といえば？', TRUE),
  ('色・モノ・連想', '「鏡を見るタイミング」といえばいつ？', TRUE),
  ('色・モノ・連想', '「丸いスポーツボール」といえば何の球技？', TRUE),
  ('色・モノ・連想', '「四角い家電」といえば？', TRUE),
  ('色・モノ・連想', '「長い食べ物」といえば？', TRUE),
  ('色・モノ・連想', '「辛い食べ物」といえば？', TRUE),
  ('色・モノ・連想', '「酸っぱい食べ物」といえば？', TRUE),
  ('色・モノ・連想', '「春の色」といえば何色？', TRUE),
  ('色・モノ・連想', '「夏の色」といえば何色？', TRUE),
  ('色・モノ・連想', '「秋の色」といえば何色？', TRUE),
  ('色・モノ・連想', '「冬の色」といえば何色？', TRUE),
  ('色・モノ・連想', '「梨」といえば何色をイメージする？', TRUE),
  ('色・モノ・連想', '「高級な食材」といえば？', TRUE),
  ('色・モノ・連想', '「海の乗り物」といえば？', TRUE),
  ('色・モノ・連想', '「木の製品」で身近なものといえば？', TRUE),
  ('色・モノ・連想', '「ガラスでできたもの」といえば？', TRUE),
  ('色・モノ・連想', '「紙でできたもの」といえば？', TRUE),
  ('色・モノ・連想', '「磁石がくっつく場所」といえば家の中のどこ？', TRUE),
  ('色・モノ・連想', '「ボタンを押すもの」といえば？', TRUE),
  ('色・モノ・連想', '「回すもの」といえば？', TRUE),
  ('色・モノ・連想', '「ペア（2つで1組）で使うもの」といえば？', TRUE),
  ('もしも・シチュエーション', '無人島に1つだけ持っていけるなら何を持っていく？', TRUE),
  ('もしも・シチュエーション', '魔法が1つだけ使えるとしたらどんな魔法がいい？', TRUE),
  ('もしも・シチュエーション', 'タイムマシンで1度だけ行けるなら「過去」と「未来」どっち？', TRUE),
  ('もしも・シチュエーション', '1日だけ別の生き物になれるなら何になりたい？', TRUE),
  ('もしも・シチュエーション', '宝くじで100万円当たったら最初に何に使う？', TRUE),
  ('もしも・シチュエーション', 'もしも透明人間になったら最初にどこへ行ってみたい？', TRUE),
  ('もしも・シチュエーション', '突然明日から3連休が増えたら何をする？', TRUE),
  ('もしも・シチュエーション', '宇宙旅行に行けるとしたら最初に見たい星は？', TRUE),
  ('もしも・シチュエーション', 'どこでもドアがあったら今すぐ行きたい場所はどこ？', TRUE),
  ('もしも・シチュエーション', '一生に1種類しか麺類を食べられないなら何を選ぶ？', TRUE),
  ('もしも・シチュエーション', '一生に1つの季節しか過ごせないなら春・夏・秋・冬どれ？', TRUE),
  ('もしも・シチュエーション', '空を飛べる能力と水中で息ができる能力、どっちが欲しい？', TRUE),
  ('もしも・シチュエーション', '朝起きたら雪が積もっていた！最初にどうする？', TRUE),
  ('もしも・シチュエーション', 'もしも自分の部屋を1つ増やせるなら何部屋にする？', TRUE),
  ('もしも・シチュエーション', '砂漠の真ん中で1杯だけ飲めるなら何を飲む？', TRUE),
  ('もしも・シチュエーション', 'ロボットに家事を1つだけ完全に任せられるなら何をお願いする？', TRUE),
  ('もしも・シチュエーション', '新しい祝日を1日作れるなら何月ごろに作りたい？', TRUE),
  ('もしも・シチュエーション', '世界中の言語を1つだけ一瞬でマスターできるなら何語？', TRUE),
  ('もしも・シチュエーション', '映画の世界に入れるならどんなジャンルに入りたい？', TRUE),
  ('もしも・シチュエーション', '超能力で「瞬間移動」と「時間停止」、選ぶならどっち？', TRUE),
  ('もしも・シチュエーション', '1年間ずっと快晴と1年間ずっと過ごしやすい曇り、どっちがいい？', TRUE),
  ('もしも・シチュエーション', '無人駅のベンチで1時間待ち、どうやって暇をつぶす？', TRUE),
  ('もしも・シチュエーション', '人生最後の晩餐に食べたいメニューといえば？', TRUE),
  ('もしも・シチュエーション', 'もしも身長を自由に変えられるなら大きくしたい？小さくしたい？そのまま？', TRUE),
  ('もしも・シチュエーション', '自分がお店を1つ開くなら何屋さんをやってみたい？', TRUE),
  ('もしも・シチュエーション', '過去に戻ってやり直せるなら何歳ごろに戻ってみたい？', TRUE),
  ('もしも・シチュエーション', '寝なくても平気な体になったら夜中に何をする？', TRUE),
  ('もしも・シチュエーション', '動物と会話できるとしたら最初に何の動物と話したい？', TRUE),
  ('もしも・シチュエーション', '1日だけ有名人になれるならどんな職業の人になってみたい？', TRUE),
  ('もしも・シチュエーション', '山奥のログハウスと海辺のコテージ、泊まるならどっち？', TRUE),
  ('もしも・シチュエーション', '激辛料理と激甘スイーツ、完食チャレンジするならどっち？', TRUE),
  ('もしも・シチュエーション', 'スマホとパソコン、どちらか1つしか使えないならどっちを残す？', TRUE),
  ('もしも・シチュエーション', '秘密基地を作るなら「木の上」と「地下」どっちに作りたい？', TRUE),
  ('季節・イベント', 'お正月に食べる定番料理といえば？', TRUE),
  ('季節・イベント', '節分にまくものといえば？', TRUE),
  ('季節・イベント', 'お花見の場所取りで持っていく必需品といえば？', TRUE),
  ('季節・イベント', 'こどもの日に空に泳がせるものといえば？', TRUE),
  ('季節・イベント', '七夕の短冊に書く願い事の定番といえば？', TRUE),
  ('季節・イベント', '夏祭りの屋台で一番最初に買いたいものといえば？', TRUE),
  ('季節・イベント', '海水浴で割る果物といえば？', TRUE),
  ('季節・イベント', 'お月見のときに飾る食べ物といえば？', TRUE),
  ('季節・イベント', 'ハロウィンで配るものの定番といえば？', TRUE),
  ('季節・イベント', 'クリスマスの夜に飾るものといえば？', TRUE),
  ('季節・イベント', '大晦日の夜に食べる麺料理といえば？', TRUE),
  ('季節・イベント', 'バレンタインデーの定番スイーツといえば？', TRUE),
  ('季節・イベント', '運動会のお昼に食べるものといえば？', TRUE),
  ('季節・イベント', '誕生日に食べるケーキの定番といえば？', TRUE),
  ('季節・イベント', '冬のこたつの上に乗っている果物といえば？', TRUE),
  ('季節・イベント', '雪が降った日に作るものといえば？', TRUE),
  ('季節・イベント', '卒業式の日に胸につけるもの、またはもらうものといえば？', TRUE),
  ('季節・イベント', 'ゴールデンウィークのお出かけ先の定番といえば？', TRUE),
  ('季節・イベント', '夏の風物詩で「音」がするものといえば？', TRUE),
  ('季節・イベント', '秋に拾う木の実といえば？', TRUE),
  ('季節・イベント', '冬のイルミネーションといえば何色をイメージする？', TRUE),
  ('季節・イベント', '初詣で引く運勢占いの紙といえば？', TRUE),
  ('季節・イベント', 'ひな祭りに飾るもの、または食べるものといえば？', TRUE),
  ('季節・イベント', '母の日に贈る花の定番といえば？', TRUE),
  ('季節・イベント', '大掃除で一番大変そうな場所といえば？', TRUE),
  ('季節・イベント', 'キャンプファイヤーの定番メニューといえば？', TRUE),
  ('季節・イベント', '夏の夜に手で持って楽しむ花火といえば？', TRUE),
  ('季節・イベント', '紅葉狩りで見に行く赤い葉の木といえば？', TRUE),
  ('季節・イベント', 'エイプリルフールは毎年何月何日？', TRUE),
  ('季節・イベント', 'うるう年は4年に1度、何月が1日増える？', TRUE),
  ('季節・イベント', 'お盆の時期の連休、何月ごろのイメージ？', TRUE),
  ('季節・イベント', '新学期が始まる月といえば何月？', TRUE),
  ('季節・イベント', '1年の中で一番イベントが多くてワクワクする月は何月？', TRUE),
  ('ちょっと難問・センス', '最強の「万能調味料」を1つだけ挙げるなら何？', TRUE),
  ('ちょっと難問・センス', '漢字1文字で「かっこいい漢字」といえば何を思い浮かべる？', TRUE),
  ('ちょっと難問・センス', '子どもの頃は苦手だったけど大人になって好きになりがちな野菜といえば？', TRUE),
  ('ちょっと難問・センス', '数字の「1〜9」の中で一番ラッキーそうな数字は？', TRUE),
  ('ちょっと難問・センス', 'アルファベット1文字でエースっぽい文字といえば？', TRUE),
  ('ちょっと難問・センス', '「最強のじゃんけんの手」と聞いて直感で浮かぶのはグー・チョキ・パーどれ？', TRUE),
  ('ちょっと難問・センス', '1週間の中で一番気分が上がる曜日は何曜日？', TRUE),
  ('ちょっと難問・センス', '1日24時間の中で一番好きな時間帯は何時ごろ？（例: 22時）', TRUE),
  ('ちょっと難問・センス', 'おにぎりの海苔は「パリパリ派」と「しっとり派」どっち？', TRUE),
  ('ちょっと難問・センス', '目玉焼きの黄身は「半熟派」と「固焼き派」どっち？', TRUE),
  ('ちょっと難問・センス', 'たい焼きは「頭から食べる派」と「しっぽから食べる派」どっち？', TRUE),
  ('ちょっと難問・センス', 'カレーのルーは「ご飯の右にかける」か「左にかける」か「全体」どれ？', TRUE),
  ('ちょっと難問・センス', '朝型人間と夜型人間、この部屋の多数派はどっちだと思う？', TRUE),
  ('ちょっと難問・センス', '犬派と猫派、直感で多いと思うのはどっち？', TRUE),
  ('ちょっと難問・センス', 'うどん派とそば派、今この瞬間に食べたいのはどっち？', TRUE),
  ('ちょっと難問・センス', 'きのこ系のお菓子とたけのこ系のお菓子、選ぶならどっち派？', TRUE),
  ('ちょっと難問・センス', 'つぶあんとこしあん、選ぶならどっち派？', TRUE),
  ('ちょっと難問・センス', 'コーヒーと紅茶、カフェで頼むならどっち？', TRUE),
  ('ちょっと難問・センス', '焼肉は「タレ派」と「塩派」どっち？', TRUE),
  ('ちょっと難問・センス', '唐揚げにレモンは「かける派」と「かけない派」どっち？', TRUE),
  ('ちょっと難問・センス', '旅行に行くなら「北海道」と「沖縄」どっちに行きたい？', TRUE),
  ('ちょっと難問・センス', 'お風呂は「シャワーだけで済ます」か「湯船に浸かる」どっち？', TRUE),
  ('ちょっと難問・センス', '映画を見るなら「字幕派」と「吹き替え派」どっち？', TRUE),
  ('ちょっと難問・センス', '本を読むなら「紙の本派」と「電子書籍派」どっち？', TRUE),
  ('ちょっと難問・センス', 'スマホ画面は「ライトモード」と「ダークモード」どっちを使ってる？', TRUE),
  ('ちょっと難問・センス', 'ポテトチップスの一番王道の味といえば「うすしお」と「コンソメ」どっち？', TRUE),
  ('ちょっと難問・センス', '夏と冬、我慢しやすいのは「暑さ」と「寒さ」どっち？', TRUE),
  ('ちょっと難問・センス', '待ち合わせ時間には「何分前」に着くのが理想？', TRUE),
  ('ちょっと難問・センス', '擬音語で「ワクワクする音」といえば？', TRUE),
  ('ちょっと難問・センス', '冷蔵庫に常備しておきたい食材ナンバーワンは？', TRUE),
  ('ちょっと難問・センス', '「丸」「三角」「四角」の中で一番好きな図形はどれ？', TRUE),
  ('ちょっと難問・センス', 'ゲームで選ぶ役割なら「攻撃役」「防御役」「回復役」どれ？', TRUE),
  ('ちょっと難問・センス', '梨といえば「シャキシャキ食感」と「みずみずしい甘さ」、魅力を一言でいうとどっち？', TRUE)
ON CONFLICT (prompt_text) DO NOTHING;
