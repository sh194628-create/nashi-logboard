-- 0031_idaten_mode_and_final_v3_1_0.sql
-- 1. 梨Portal サマリーRPCの表記を「韋駄天 ○m / 修行 ○m」へ統一
-- 2. sync_user_arcade_achievements を「速さの⚡韋駄天 vs 耐久の🛡️修行」全34種（全件理論達成可能・最高レア極難）へ再調整＆全メンバー再同期
-- 3. v3.1.0 更新履歴を最新仕様へ統合更新

-- =========================================================
-- 1. get_portal_summary 表記統一（韋駄天 / 修行）
-- =========================================================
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
  v_tamakoro_idaten_best INTEGER := 0;
  v_tamakoro_assist_best INTEGER := 0;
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

  SELECT COALESCE(best_score, 0) INTO v_tamakoro_idaten_best
  FROM public.arcade_scores
  WHERE user_id = p_user_id AND game_id = 'slope_nashi';
  v_tamakoro_idaten_best := COALESCE(v_tamakoro_idaten_best, 0);

  SELECT COALESCE(best_score, 0) INTO v_tamakoro_assist_best
  FROM public.arcade_scores
  WHERE user_id = p_user_id AND game_id = 'slope_nashi_assist';
  v_tamakoro_assist_best := COALESCE(v_tamakoro_assist_best, 0);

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
    'latest_version', COALESCE(v_latest_ver, 'v3.1.0'),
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
        'sub_metric_label', 'タマコロ 個人記録',
        'sub_metric_value', '韋駄天 ' || v_tamakoro_idaten_best || 'm / 修行 ' || v_tamakoro_assist_best || 'm'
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

-- =========================================================
-- 2. sync_user_arcade_achievements 全34種（物理検証済み・速さの韋駄天 vs 耐久の修行）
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
  v_has_speed_1k BOOLEAN := FALSE;
  v_has_speed_2k BOOLEAN := FALSE;
  v_has_speed_5k BOOLEAN := FALSE;
  v_has_speed_10k BOOLEAN := FALSE;
  v_has_speed_20k BOOLEAN := FALSE;
  v_has_ast_60m BOOLEAN := FALSE;
  v_has_ast_g15 BOOLEAN := FALSE;
  v_has_ast_g30 BOOLEAN := FALSE;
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

  -- ⚡ 韋駄天スピードラン5種（履歴ラップタイムまたは直接完走タイムから永続判定）
  SELECT EXISTS(
    SELECT 1 FROM public.arcade_score_history h
    WHERE h.user_id = p_user_id AND h.game_id = 'slope_nashi'
      AND COALESCE((h.meta->>'duration_unknown')::boolean, FALSE) = FALSE
      AND (
        (h.score >= 1000 AND h.duration_ms BETWEEN 29000 AND 34800)
        OR ((h.meta->>'split1000Ms') ~ '^[0-9]+$' AND (h.meta->>'split1000Ms')::INTEGER BETWEEN 29000 AND 34800)
      )
  ) INTO v_has_speed_1k;

  SELECT EXISTS(
    SELECT 1 FROM public.arcade_score_history h
    WHERE h.user_id = p_user_id AND h.game_id = 'slope_nashi'
      AND COALESCE((h.meta->>'duration_unknown')::boolean, FALSE) = FALSE
      AND (
        (h.score >= 2000 AND h.duration_ms BETWEEN 51000 AND 59000)
        OR ((h.meta->>'split2000Ms') ~ '^[0-9]+$' AND (h.meta->>'split2000Ms')::INTEGER BETWEEN 51000 AND 59000)
      )
  ) INTO v_has_speed_2k;

  SELECT EXISTS(
    SELECT 1 FROM public.arcade_score_history h
    WHERE h.user_id = p_user_id AND h.game_id = 'slope_nashi'
      AND COALESCE((h.meta->>'duration_unknown')::boolean, FALSE) = FALSE
      AND (
        (h.score >= 5000 AND h.duration_ms BETWEEN 116000 AND 131500)
        OR ((h.meta->>'split5000Ms') ~ '^[0-9]+$' AND (h.meta->>'split5000Ms')::INTEGER BETWEEN 116000 AND 131500)
      )
  ) INTO v_has_speed_5k;

  SELECT EXISTS(
    SELECT 1 FROM public.arcade_score_history h
    WHERE h.user_id = p_user_id AND h.game_id = 'slope_nashi'
      AND COALESCE((h.meta->>'duration_unknown')::boolean, FALSE) = FALSE
      AND (
        (h.score >= 10000 AND h.duration_ms BETWEEN 224000 AND 252000)
        OR ((h.meta->>'split10000Ms') ~ '^[0-9]+$' AND (h.meta->>'split10000Ms')::INTEGER BETWEEN 224000 AND 252000)
      )
  ) INTO v_has_speed_10k;

  SELECT EXISTS(
    SELECT 1 FROM public.arcade_score_history h
    WHERE h.user_id = p_user_id AND h.game_id = 'slope_nashi'
      AND COALESCE((h.meta->>'duration_unknown')::boolean, FALSE) = FALSE
      AND (
        (h.score >= 20000 AND h.duration_ms BETWEEN 440000 AND 494000)
        OR ((h.meta->>'split20000Ms') ~ '^[0-9]+$' AND (h.meta->>'split20000Ms')::INTEGER BETWEEN 440000 AND 494000)
      )
  ) INTO v_has_speed_20k;

  -- 🛡️ 修行モード 60分耐久＆ギミック運用（履歴から永続判定）
  SELECT EXISTS(
    SELECT 1 FROM public.arcade_score_history h
    WHERE h.user_id = p_user_id AND h.game_id = 'slope_nashi_assist'
      AND COALESCE((h.meta->>'duration_unknown')::boolean, FALSE) = FALSE
      AND h.duration_ms >= 3600000
  ) INTO v_has_ast_60m;

  SELECT EXISTS(
    SELECT 1 FROM public.arcade_score_history h
    WHERE h.user_id = p_user_id AND h.game_id = 'slope_nashi_assist'
      AND (h.meta->>'shieldsBlocked') ~ '^[0-9]+$'
      AND (h.meta->>'iceUsed') ~ '^[0-9]+$'
      AND (h.meta->>'shieldsBlocked')::INTEGER >= 15
      AND (h.meta->>'iceUsed')::INTEGER >= 15
  ) INTO v_has_ast_g15;

  SELECT EXISTS(
    SELECT 1 FROM public.arcade_score_history h
    WHERE h.user_id = p_user_id AND h.game_id = 'slope_nashi_assist'
      AND (h.meta->>'shieldsBlocked') ~ '^[0-9]+$'
      AND (h.meta->>'iceUsed') ~ '^[0-9]+$'
      AND (h.meta->>'shieldsBlocked')::INTEGER >= 30
      AND (h.meta->>'iceUsed')::INTEGER >= 30
  ) INTO v_has_ast_g30;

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

  -- ⚡ タマコロ韋駄天モード (8種：距離3種＋韋駄天ラップ5種)
  IF v_slope_std >= 3000 THEN v_candidates := array_append(v_candidates, 'slope_std_3000'); END IF;
  IF v_slope_std >= 10000 THEN v_candidates := array_append(v_candidates, 'slope_std_10000'); END IF;
  IF v_slope_std >= 25000 THEN v_candidates := array_append(v_candidates, 'slope_std_25000'); END IF;
  IF v_has_speed_1k THEN v_candidates := array_append(v_candidates, 'slope_std_speed_1000'); END IF;
  IF v_has_speed_2k THEN v_candidates := array_append(v_candidates, 'slope_std_speed_2000'); END IF;
  IF v_has_speed_5k THEN v_candidates := array_append(v_candidates, 'slope_std_speed_5000'); END IF;
  IF v_has_speed_10k THEN v_candidates := array_append(v_candidates, 'slope_std_speed_10000'); END IF;
  IF v_has_speed_20k THEN v_candidates := array_append(v_candidates, 'slope_std_speed_20000'); END IF;

  -- 🛡️ タマコロ修行モード (8種：超耐久5種＋60分耐久＋ギミック2種)
  IF v_slope_ast >= 10000 THEN v_candidates := array_append(v_candidates, 'slope_ast_10000'); END IF;
  IF v_slope_ast >= 50000 THEN v_candidates := array_append(v_candidates, 'slope_ast_50000'); END IF;
  IF v_slope_ast >= 150000 THEN v_candidates := array_append(v_candidates, 'slope_ast_150000'); END IF;
  IF v_slope_ast >= 300000 THEN v_candidates := array_append(v_candidates, 'slope_ast_300000'); END IF;
  IF v_slope_ast >= 500000 THEN v_candidates := array_append(v_candidates, 'slope_ast_500000'); END IF;
  IF v_has_ast_60m THEN v_candidates := array_append(v_candidates, 'slope_ast_endure_60m'); END IF;
  IF v_has_ast_g15 THEN v_candidates := array_append(v_candidates, 'slope_ast_gimmick_15'); END IF;
  IF v_has_ast_g30 THEN v_candidates := array_append(v_candidates, 'slope_ast_gimmick_30'); END IF;

  -- 🟡 ナシパク (7種)
  IF v_np_score >= 20000 THEN v_candidates := array_append(v_candidates, 'np_score_20000'); END IF;
  IF v_np_score >= 50000 THEN v_candidates := array_append(v_candidates, 'np_score_50000'); END IF;
  IF v_np_score >= 100000 THEN v_candidates := array_append(v_candidates, 'np_score_100000'); END IF;
  IF v_np_score >= 200000 THEN v_candidates := array_append(v_candidates, 'np_score_200000'); END IF;
  IF v_np_time > 0 AND v_np_time <= 32000 THEN v_candidates := array_append(v_candidates, 'np_time_32s'); END IF;
  IF v_np_time > 0 AND v_np_time <= 30000 THEN v_candidates := array_append(v_candidates, 'np_time_30s'); END IF;
  IF v_np_time > 0 AND v_np_time <= 28800 THEN v_candidates := array_append(v_candidates, 'np_time_28_8s'); END IF;

  -- 🤝 終われまテン (2種)
  IF v_icchi_clears >= 3 THEN v_candidates := array_append(v_candidates, 'icchi_clear_3'); END IF;
  IF v_icchi_clears >= 10 THEN v_candidates := array_append(v_candidates, 'icchi_clear_10'); END IF;

  -- イベント系＆ラップ判定解除（許可IDのみ反映）
  IF p_extra_ids IS NOT NULL THEN
    FOREACH v_aid IN ARRAY p_extra_ids LOOP
      IF v_aid IN (
        'spectate_cheer',
        'slope_ast_endure_60m',
        'slope_ast_gimmick_15',
        'slope_ast_gimmick_30',
        'slope_std_speed_1000',
        'slope_std_speed_2000',
        'slope_std_speed_5000',
        'slope_std_speed_10000',
        'slope_std_speed_20000'
      ) THEN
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

-- 旧基準実績を整理し、全メンバーを新基準（全34種）で正確に再同期
DELETE FROM public.arcade_achievements
WHERE achievement_id NOT IN (
  'spectate_cheer',
  'slope_ast_gimmick_15',
  'slope_ast_gimmick_30'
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
-- 3. v3.1.0 更新履歴を最新仕様へ統合更新
-- =========================================================
INSERT INTO public.changelogs (version, release_date_jst, title, items, is_published)
VALUES (
  'v3.1.0',
  (now() AT TIME ZONE 'Asia/Tokyo')::DATE,
  '梨Inc. v3.1.0 アップデート：タマコロ「⚡韋駄天＆🛡️修行」2モード分離・激ムズ実績＆解除演出・実プレイ準拠デモ・TwitterモードYouTube対応！',
  '[
    {"system": "梨Arcade", "category": "新機能", "text": "『タマコロ』を速さ勝負の「⚡ 韋駄天モード（従来ギミックのみ）」と耐久勝負の「🛡️ 修行モード（🛡️ 梨シールドオーブ ＆ ❄️ SLOW アイスブレーキマットあり）」の2モードに分離し、それぞれ独立したランキングと個人記録（梨Portal・ロビー筐体・ランキング・ゲーム画面）を保存・表示できるようになりました。"},
    {"system": "梨Arcade", "category": "新機能", "text": "『タマコロ』のプレイ中HUD・一時停止・観戦画面・リザルト・ランキングへ「⏱ 試合時間」を表示するようにし、同じ距離の場合は試合時間が短いプレイヤーが上位に表示されるタイブレーカーを導入しました。また韋駄天モードでは1km・2km・5km・10km・20km通過時にラップタイムバナーも表示されます。"},
    {"system": "梨Arcade", "category": "新機能", "text": "梨Arcade に全34種の「🏅 激ムズ実績コレクション」を追加しました（すべて物理理論上クリア可能・最高レアLEGENDARYは超難関！速さの韋駄天［1km 34.8秒切り〜20km 8分14秒切り・ノーガード2.5万m］／耐久の修行［最大50万m・60分耐久・ギミック30回支配］／ナシパク［28.8秒切り・20万pt］／Arcade Lv.100 など）。"},
    {"system": "梨Arcade", "category": "新機能", "text": "実績解除時の専用演出を実装しました！ゲーム終了時にはレア度別カラー＆光沢アニメーション・ファンファーレ・紙吹雪付きの「🏆 ACHIEVEMENT UNLOCKED!」お祝いモーダルが表示され、リザルト欄にも今回解除した実績バッジが並びます（観戦応援時はプレイを遮らないスライドイン通知バナーを表示）。"},
    {"system": "梨Arcade", "category": "改善", "text": "『タマコロ』のカメラを酔いにくい固定視野角・固定視線角の平行追従へ刷新し、操作性（後押し優先・切り返しブースト・感度切替・マウス修正）・3D床＆ギミック位置合わせ・詰み配置解消をまとめて改善しました。"},
    {"system": "梨Arcade", "category": "改善", "text": "全プレイ記録を永久保全するスコア履歴テーブルを新設し、長時間ラン（最大6時間・7桁距離）への完全対応・開始セッション固定化・通信エラー時の「再送信ボタン」追加により、記録消失を徹底防止しました。"},
    {"system": "梨Arcade", "category": "改善", "text": "ロビー筐体CRTモニターのデモ再生を実プレイ準拠へ刷新しました（『タマコロ』は3D透視コース・全ギミック・シールド粉砕・実HUDを実演、『ナシパク』は本物の19×21迷路・4体ライバルAI・パワー梨＆撃破ポップアップを実演）。"},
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
