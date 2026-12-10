-- 0027_hardcore_achievements_and_v3_1_0_changelog.sql
-- 1. submit_arcade_score_atomic のセッション有効期限を 360分（6時間）へ拡張（500,000m耐久実績対応）
-- 2. sync_user_arcade_achievements を「激ムズ実績全29種」へ刷新し、旧簡易実績を整理して全メンバーを再同期
-- 3. v3.1.0 の更新履歴をここまでの全アップデート内容で統合更新

-- =========================================================
-- 1. submit_arcade_score_atomic 更新（360分TTL）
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
  INSERT INTO public.arcade_profiles (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_arc
  FROM public.arcade_profiles
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF v_arc.last_submit_at IS NOT NULL AND (v_now - v_arc.last_submit_at) < interval '5 seconds' THEN
    RAISE EXCEPTION 'RATE_LIMITED';
  END IF;

  SELECT * INTO v_sess
  FROM public.arcade_sessions
  WHERE user_id = p_user_id AND game_id = v_session_lookup_game_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_sess.session_id IS DISTINCT FROM p_session_id
     OR v_sess.consumed = TRUE
     OR v_sess.issued_at < (v_now - interval '360 minutes') THEN
    RAISE EXCEPTION 'INVALID_OR_CONSUMED_SESSION';
  END IF;

  v_effective_start := v_sess.issued_at;
  IF to_regclass('public.arcade_live_sessions') IS NOT NULL THEN
    SELECT started_at INTO v_live_started
    FROM public.arcade_live_sessions
    WHERE user_id = p_user_id
      AND last_heartbeat_at >= (v_now - interval '5 minutes')
      AND started_at >= (v_now - interval '360 minutes');
    IF v_live_started IS NOT NULL AND v_live_started < v_effective_start THEN
      v_effective_start := v_live_started;
    END IF;
  END IF;

  v_elapsed_ms := EXTRACT(EPOCH FROM (v_now - v_effective_start)) * 1000.0;
  IF (v_elapsed_ms + 5000.0) < p_duration_ms::NUMERIC THEN
    RAISE EXCEPTION 'DURATION_MISMATCH';
  END IF;

  UPDATE public.arcade_sessions
  SET consumed = TRUE
  WHERE user_id = p_user_id AND game_id = v_session_lookup_game_id;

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

  INSERT INTO public.arcade_score_history (
    user_id, game_id, score, duration_ms, is_new_best, meta, achieved_at
  )
  VALUES (
    p_user_id, p_game_id, p_score, p_duration_ms, v_is_record_updated, COALESCE(p_meta, '{}'::jsonb), v_now
  );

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

-- =========================================================
-- 2. sync_user_arcade_achievements 激ムズ29種へ刷新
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
  v_has_std_speedrun BOOLEAN := FALSE;
  v_has_icchi_play BOOLEAN := FALSE;
  v_icchi_clears INTEGER := 0;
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

  -- 通常モード 2,000m以上を57.00秒以内（ベストまたは履歴から判定）
  SELECT EXISTS(
    SELECT 1
    FROM public.arcade_scores
    WHERE user_id = p_user_id
      AND game_id = 'slope_nashi'
      AND best_score >= 2000
      AND best_duration_ms > 0
      AND best_duration_ms <= 57000
  ) OR EXISTS(
    SELECT 1
    FROM public.arcade_score_history
    WHERE user_id = p_user_id
      AND game_id = 'slope_nashi'
      AND score >= 2000
      AND duration_ms > 0
      AND duration_ms <= 57000
      AND COALESCE((meta->>'duration_unknown')::boolean, FALSE) = FALSE
  ) INTO v_has_std_speedrun;

  IF to_regclass('public.arcade_icchi_players') IS NOT NULL THEN
    SELECT EXISTS(
      SELECT 1 FROM public.arcade_icchi_players WHERE user_id = p_user_id
    ) INTO v_has_icchi_play;

    SELECT COALESCE(SUM(r.clear_count), 0)::INTEGER INTO v_icchi_clears
    FROM public.arcade_icchi_players ip
    INNER JOIN public.arcade_icchi_rooms r ON r.id = ip.room_id
    WHERE ip.user_id = p_user_id;
  END IF;

  -- Arcade 総合 (8種)
  IF v_has_arc THEN
    IF v_arc.total_plays >= 1 THEN v_candidates := array_append(v_candidates, 'arc_first_play'); END IF;
    IF v_arc.total_plays >= 50 THEN v_candidates := array_append(v_candidates, 'arc_plays_50'); END IF;
    IF v_arc.total_plays >= 200 THEN v_candidates := array_append(v_candidates, 'arc_plays_200'); END IF;
    IF v_arc.total_plays >= 500 THEN v_candidates := array_append(v_candidates, 'arc_plays_500'); END IF;
    IF v_arc.arcade_level >= 25 THEN v_candidates := array_append(v_candidates, 'arc_lv_25'); END IF;
    IF v_arc.arcade_level >= 60 THEN v_candidates := array_append(v_candidates, 'arc_lv_60'); END IF;
    IF v_arc.arcade_level >= 100 THEN v_candidates := array_append(v_candidates, 'arc_lv_100'); END IF;
  END IF;
  IF v_slope_std > 0 AND v_slope_ast > 0 AND v_np_score > 0 AND v_np_time > 0 AND v_has_icchi_play THEN
    v_candidates := array_append(v_candidates, 'arc_all_games');
  END IF;

  -- タマコロ通常モード (5種)
  IF v_slope_std >= 1000 THEN v_candidates := array_append(v_candidates, 'slope_std_1000'); END IF;
  IF v_slope_std >= 2500 THEN v_candidates := array_append(v_candidates, 'slope_std_2500'); END IF;
  IF v_slope_std >= 5000 THEN v_candidates := array_append(v_candidates, 'slope_std_5000'); END IF;
  IF v_slope_std >= 10000 THEN v_candidates := array_append(v_candidates, 'slope_std_10000'); END IF;
  IF v_has_std_speedrun THEN v_candidates := array_append(v_candidates, 'slope_std_speedrun_2000'); END IF;

  -- タマコロ修行モード (6種)
  IF v_slope_ast >= 5000 THEN v_candidates := array_append(v_candidates, 'slope_ast_5000'); END IF;
  IF v_slope_ast >= 25000 THEN v_candidates := array_append(v_candidates, 'slope_ast_25000'); END IF;
  IF v_slope_ast >= 100000 THEN v_candidates := array_append(v_candidates, 'slope_ast_100000'); END IF;
  IF v_slope_ast >= 250000 THEN v_candidates := array_append(v_candidates, 'slope_ast_250000'); END IF;
  IF v_slope_ast >= 500000 THEN v_candidates := array_append(v_candidates, 'slope_ast_500000'); END IF;

  -- ナシパク (7種)
  IF v_np_score >= 15000 THEN v_candidates := array_append(v_candidates, 'np_score_15000'); END IF;
  IF v_np_score >= 40000 THEN v_candidates := array_append(v_candidates, 'np_score_40000'); END IF;
  IF v_np_score >= 80000 THEN v_candidates := array_append(v_candidates, 'np_score_80000'); END IF;
  IF v_np_score >= 150000 THEN v_candidates := array_append(v_candidates, 'np_score_150000'); END IF;
  IF v_np_time > 0 AND v_np_time <= 32000 THEN v_candidates := array_append(v_candidates, 'np_time_32s'); END IF;
  IF v_np_time > 0 AND v_np_time <= 29000 THEN v_candidates := array_append(v_candidates, 'np_time_29s'); END IF;
  IF v_np_time > 0 AND v_np_time <= 26500 THEN v_candidates := array_append(v_candidates, 'np_time_26s'); END IF;

  -- 終われまテン (2種)
  IF v_icchi_clears >= 3 THEN v_candidates := array_append(v_candidates, 'icchi_clear_3'); END IF;
  IF v_icchi_clears >= 10 THEN v_candidates := array_append(v_candidates, 'icchi_clear_10'); END IF;

  -- イベント系解除（ギミック10回ずつ達成・観戦応援）
  IF p_extra_ids IS NOT NULL THEN
    FOREACH v_aid IN ARRAY p_extra_ids LOOP
      IF v_aid IN ('slope_ast_gimmick_10', 'spectate_cheer') THEN
        v_candidates := array_append(v_candidates, v_aid);
      END IF;
    END LOOP;
  END IF;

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

-- 旧カタログの廃止済み実績IDおよび条件引き上げ対象をクリーンアップし、全メンバーを再評価
DELETE FROM public.arcade_achievements
WHERE achievement_id NOT IN (
  'spectate_cheer',
  'slope_ast_gimmick_10'
);

DO $$
DECLARE
  v_uid UUID;
BEGIN
  FOR v_uid IN SELECT user_id FROM public.profiles LOOP
    PERFORM public.sync_user_arcade_achievements(v_uid, ARRAY[]::TEXT[]);
  END LOOP;
END;
$$;

-- =========================================================
-- 3. v3.1.0 更新履歴をここまでの全アップデート内容で統合更新
-- =========================================================
INSERT INTO public.changelogs (version, release_date_jst, title, items, is_published)
VALUES (
  'v3.1.0',
  (now() AT TIME ZONE 'Asia/Tokyo')::DATE,
  '梨Inc. v3.1.0 アップデート：タマコロ2モード分離＆試合時間・激ムズ実績・TwitterモードYouTube対応・観戦＆視認性全面強化！',
  '[
    {"system": "梨Arcade", "category": "新機能", "text": "『タマコロ』を「🟢 通常モード（従来ギミックのみ）」と「🛡️ 修行モード（🛡️ 梨シールドオーブ ＆ ❄️ SLOW アイスブレーキマットあり）」の2モードに分離し、それぞれ独立したランキングと個人記録（梨Portal・ロビー筐体・ランキング・ゲーム画面）を保存・表示できるようになりました。"},
    {"system": "梨Arcade", "category": "新機能", "text": "『タマコロ』のプレイ中HUD・一時停止・観戦画面・リザルト・ランキングへ「⏱ 試合時間」を表示するようにし、同じ距離の場合は試合時間が短いプレイヤーが上位に表示されるタイブレーカーを導入しました。"},
    {"system": "梨Arcade", "category": "新機能", "text": "梨Arcade に全29種の「🏅 激ムズ実績コレクション」（通常1万m／通常2,000m 57秒切り／修行10万m〜50万m／ナシパク26.5秒切り・15万pt／Arcade Lv.100 など）を追加し、達成率やサーバー内達成人数を一覧確認できるようになりました。"},
    {"system": "梨Arcade", "category": "改善", "text": "『タマコロ』のカメラを酔いにくい固定視野角・固定視線角の平行追従へ刷新し、操作性（後押し優先・切り返しブースト・感度切替・マウス修正）・3D床＆ギミック位置合わせ・詰み配置解消をまとめて改善しました。"},
    {"system": "梨Arcade", "category": "改善", "text": "全プレイ記録を永久保全するスコア履歴テーブルを新設し、長時間ラン（最大6時間・7桁距離）への完全対応・開始セッション固定化・通信エラー時の「再送信ボタン」追加により、記録消失を徹底防止しました。"},
    {"system": "梨Arcade", "category": "新機能", "text": "リアルタイム観戦画面に「👀 観戦中 ○人」のライブ人数表示と観戦チャット／リアクション履歴欄を追加し、『タマコロ』観戦時のジャンプ高さ・新ギミック表示および『ナシパク』観戦時の進行方向向き描画に対応しました。"},
    {"system": "梨Arcade", "category": "修正", "text": "『一致するまで終われまテン』の開催中ルームがロビーへ即時表示されるよう修正し、『ナシパク』の角曲がりアシスト・先行入力・スマホ十字キー操作を快適化しました。"},
    {"system": "梨LogBoard", "category": "新機能", "text": "Twitterモードの文字数上限を200文字へ拡張し、YouTube URL（通常動画・Shorts・ライブ・開始位置付き）のサムネイル＆その場再生カード、および一般URLの自動リンク＆カード表示に対応しました。"},
    {"system": "梨LogBoard", "category": "新機能", "text": "セットログモードの各枠へのリプライも通常ボード上の好きな位置へ手動配置できるようになりました（配置時に対象写真をハイライト表示）。"},
    {"system": "共通", "category": "新機能", "text": "梨Arcade・梨LogBoard の全ランキング項目に個人ごとの記録更新日時（JST）を追加し、サイトを開いたまま新アップデートが公開された際に更新を促す通知バナーを実装しました。"},
    {"system": "共通", "category": "改善", "text": "梨Portal テーマ18種・付箋26種・梨Liveコメント枠8種＆名前色10種・ゲームスキン・アイコン枠の見た目の差をはっきりさせ、ライト／ダーク全体で文字と背景のコントラストを改善しました。また梨LogBoardロゴアイコンの文字中央配置を微調整しました。"}
  ]'::jsonb,
  TRUE
)
ON CONFLICT (version) DO UPDATE
SET
  release_date_jst = EXCLUDED.release_date_jst,
  title = EXCLUDED.title,
  items = EXCLUDED.items,
  is_published = EXCLUDED.is_published;
