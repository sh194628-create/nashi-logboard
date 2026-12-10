-- 0034_nashipaku_split_achievements_and_v3_1_0.sql
-- 1. ナシパク実績を「🎯 ナシパク・スコア（8種）」と「⏱️ ナシパク・タイム（7種）」へ分離・難化（全42種）
-- 2. 旧ナシパク実績IDを整理して全メンバーを再同期
-- 3. v3.1.0 更新履歴へ統合反映

-- =========================================================
-- 1. sync_user_arcade_achievements 全42種へ更新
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
  v_has_np_st5 BOOLEAN := FALSE;
  v_has_np_st10 BOOLEAN := FALSE;
  v_has_np_g30 BOOLEAN := FALSE;
  v_has_np_quad3 BOOLEAN := FALSE;
  v_has_np_nm31 BOOLEAN := FALSE;
  v_has_np_nm295 BOOLEAN := FALSE;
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

  -- ⚡ 韋駄天スピードラン5種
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

  -- 🛡️ 修行モード 60分耐久＆ギミック運用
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

  -- 🎯 ナシパク・スコア 特殊実績（ステージ突破・撃破数・4連撃破）
  SELECT EXISTS(
    SELECT 1 FROM public.arcade_score_history h
    WHERE h.user_id = p_user_id AND h.game_id = 'nashipaku_score'
      AND (h.meta->>'stagesCleared') ~ '^[0-9]+$'
      AND (h.meta->>'stagesCleared')::INTEGER >= 5
  ) INTO v_has_np_st5;

  SELECT EXISTS(
    SELECT 1 FROM public.arcade_score_history h
    WHERE h.user_id = p_user_id AND h.game_id = 'nashipaku_score'
      AND (h.meta->>'stagesCleared') ~ '^[0-9]+$'
      AND (h.meta->>'stagesCleared')::INTEGER >= 10
  ) INTO v_has_np_st10;

  SELECT EXISTS(
    SELECT 1 FROM public.arcade_score_history h
    WHERE h.user_id = p_user_id AND h.game_id = 'nashipaku_score'
      AND (h.meta->>'ghostsEaten') ~ '^[0-9]+$'
      AND (h.meta->>'ghostsEaten')::INTEGER >= 30
  ) INTO v_has_np_g30;

  SELECT EXISTS(
    SELECT 1 FROM public.arcade_score_history h
    WHERE h.user_id = p_user_id AND h.game_id = 'nashipaku_score'
      AND (h.meta->>'quadChains') ~ '^[0-9]+$'
      AND (h.meta->>'quadChains')::INTEGER >= 3
  ) INTO v_has_np_quad3;

  -- ⏱️ ナシパク・タイム ノーミス特殊実績
  SELECT EXISTS(
    SELECT 1 FROM public.arcade_score_history h
    WHERE h.user_id = p_user_id AND h.game_id = 'nashipaku_time'
      AND h.score > 0 AND h.score <= 31000
      AND (h.meta->>'caughtCount') ~ '^[0-9]+$'
      AND (h.meta->>'caughtCount')::INTEGER = 0
  ) INTO v_has_np_nm31;

  SELECT EXISTS(
    SELECT 1 FROM public.arcade_score_history h
    WHERE h.user_id = p_user_id AND h.game_id = 'nashipaku_time'
      AND h.score > 0 AND h.score <= 29500
      AND (h.meta->>'caughtCount') ~ '^[0-9]+$'
      AND (h.meta->>'caughtCount')::INTEGER = 0
  ) INTO v_has_np_nm295;

  IF to_regclass('public.arcade_icchi_players') IS NOT NULL THEN
    SELECT EXISTS(
      SELECT 1 FROM public.arcade_icchi_players WHERE user_id = p_user_id
    ) INTO v_has_icchi_play;

    SELECT COALESCE(SUM(r.clear_count), 0)::INTEGER INTO v_icchi_clears
    FROM public.arcade_icchi_players ip
    INNER JOIN public.arcade_icchi_rooms r ON r.id = ip.room_id
    WHERE ip.user_id = p_user_id;
  END IF;

  -- 🕹️ 総合 (8種)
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

  -- ⚡ タマコロ韋駄天 (8種)
  IF v_slope_std >= 3000 THEN v_candidates := array_append(v_candidates, 'slope_std_3000'); END IF;
  IF v_slope_std >= 10000 THEN v_candidates := array_append(v_candidates, 'slope_std_10000'); END IF;
  IF v_slope_std >= 25000 THEN v_candidates := array_append(v_candidates, 'slope_std_25000'); END IF;
  IF v_has_speed_1k THEN v_candidates := array_append(v_candidates, 'slope_std_speed_1000'); END IF;
  IF v_has_speed_2k THEN v_candidates := array_append(v_candidates, 'slope_std_speed_2000'); END IF;
  IF v_has_speed_5k THEN v_candidates := array_append(v_candidates, 'slope_std_speed_5000'); END IF;
  IF v_has_speed_10k THEN v_candidates := array_append(v_candidates, 'slope_std_speed_10000'); END IF;
  IF v_has_speed_20k THEN v_candidates := array_append(v_candidates, 'slope_std_speed_20000'); END IF;

  -- 🛡️ タマコロ修行 (8種)
  IF v_slope_ast >= 10000 THEN v_candidates := array_append(v_candidates, 'slope_ast_10000'); END IF;
  IF v_slope_ast >= 50000 THEN v_candidates := array_append(v_candidates, 'slope_ast_50000'); END IF;
  IF v_slope_ast >= 150000 THEN v_candidates := array_append(v_candidates, 'slope_ast_150000'); END IF;
  IF v_slope_ast >= 300000 THEN v_candidates := array_append(v_candidates, 'slope_ast_300000'); END IF;
  IF v_slope_ast >= 500000 THEN v_candidates := array_append(v_candidates, 'slope_ast_500000'); END IF;
  IF v_has_ast_60m THEN v_candidates := array_append(v_candidates, 'slope_ast_endure_60m'); END IF;
  IF v_has_ast_g15 THEN v_candidates := array_append(v_candidates, 'slope_ast_gimmick_15'); END IF;
  IF v_has_ast_g30 THEN v_candidates := array_append(v_candidates, 'slope_ast_gimmick_30'); END IF;

  -- 🎯 ナシパク・スコア (8種)
  IF v_np_score >= 30000 THEN v_candidates := array_append(v_candidates, 'np_score_30000'); END IF;
  IF v_np_score >= 75000 THEN v_candidates := array_append(v_candidates, 'np_score_75000'); END IF;
  IF v_np_score >= 150000 THEN v_candidates := array_append(v_candidates, 'np_score_150000'); END IF;
  IF v_np_score >= 300000 THEN v_candidates := array_append(v_candidates, 'np_score_300000'); END IF;
  IF v_has_np_st5 THEN v_candidates := array_append(v_candidates, 'np_stage_5'); END IF;
  IF v_has_np_st10 THEN v_candidates := array_append(v_candidates, 'np_stage_10'); END IF;
  IF v_has_np_g30 THEN v_candidates := array_append(v_candidates, 'np_ghost_30'); END IF;
  IF v_has_np_quad3 THEN v_candidates := array_append(v_candidates, 'np_quad_chain_3'); END IF;

  -- ⏱️ ナシパク・タイム (7種)
  IF v_np_time > 0 AND v_np_time <= 33000 THEN v_candidates := array_append(v_candidates, 'np_time_33s'); END IF;
  IF v_np_time > 0 AND v_np_time <= 31500 THEN v_candidates := array_append(v_candidates, 'np_time_31_5s'); END IF;
  IF v_np_time > 0 AND v_np_time <= 30000 THEN v_candidates := array_append(v_candidates, 'np_time_30s'); END IF;
  IF v_np_time > 0 AND v_np_time <= 29000 THEN v_candidates := array_append(v_candidates, 'np_time_29s'); END IF;
  IF v_np_time > 0 AND v_np_time <= 28200 THEN v_candidates := array_append(v_candidates, 'np_time_28_2s'); END IF;
  IF v_has_np_nm31 THEN v_candidates := array_append(v_candidates, 'np_time_nomiss_31s'); END IF;
  IF v_has_np_nm295 THEN v_candidates := array_append(v_candidates, 'np_time_nomiss_29_5s'); END IF;

  -- 🤝 マルチ・観戦 (3種)
  IF v_icchi_clears >= 3 THEN v_candidates := array_append(v_candidates, 'icchi_clear_3'); END IF;
  IF v_icchi_clears >= 10 THEN v_candidates := array_append(v_candidates, 'icchi_clear_10'); END IF;

  -- イベント系＆特殊判定解除（許可IDのみ反映）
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
        'slope_std_speed_20000',
        'np_stage_5',
        'np_stage_10',
        'np_ghost_30',
        'np_quad_chain_3',
        'np_time_nomiss_31s',
        'np_time_nomiss_29_5s'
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

-- 旧ナシパク実績IDを整理して全メンバーを再同期
DELETE FROM public.arcade_achievements
WHERE achievement_id IN (
  'np_score_20000',
  'np_score_50000',
  'np_score_100000',
  'np_score_200000',
  'np_time_32s',
  'np_time_28_8s'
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
-- 2. v3.1.0 更新履歴へ統合反映
-- =========================================================
INSERT INTO public.changelogs (version, release_date_jst, title, items, is_published)
VALUES (
  'v3.1.0',
  (now() AT TIME ZONE 'Asia/Tokyo')::DATE,
  '梨Inc. v3.1.0 アップデート：タマコロ「⚡韋駄天＆🛡️修行」2モード分離・激ムズ実績全42種＆解除演出・実プレイ準拠デモ・TwitterモードYouTube対応！',
  '[
    {"system": "梨Portal", "category": "改善", "text": "梨Portal の全18テーマすべてを固有カラー・模様・専用プレビューアイコンへ刷新し、タマコロの個人記録表示も「韋駄天／修行」の2モード両対応にしました。"},
    {"system": "梨Arcade", "category": "新機能", "text": "『タマコロ』を速さ勝負の「⚡ 韋駄天モード（従来ギミックのみ）」と耐久勝負の「🛡️ 修行モード（🛡️ 梨シールドオーブ ＆ ❄️ SLOW アイスブレーキマットあり）」の2モードに分離し、それぞれ独立したランキングと個人記録（梨Portal・ロビー筐体・ランキング・ゲーム画面）を保存・表示できるようになりました。"},
    {"system": "梨Arcade", "category": "新機能", "text": "『タマコロ』のプレイ中HUD・一時停止・観戦画面・リザルト・ランキングへ「⏱ 試合時間」を表示するようにし、同じ距離の場合は試合時間が短いプレイヤーが上位に表示されるタイブレーカーを導入しました。また韋駄天モードでは1km・2km・5km・10km・20km通過時にラップタイムバナーも表示されます。"},
    {"system": "梨Arcade", "category": "新機能", "text": "梨Arcade に全42種の「🏅 激ムズ実績コレクション」を追加しました（すべて物理理論上クリア可能・最高レアLEGENDARYは超難関！⚡タマコロ韋駄天8種［1km 34.8秒切り〜20km 8分14秒切り］／🛡️タマコロ修行8種［最大50万m・60分耐久・ギミック30回支配］／🎯ナシパク・スコア8種［最大30万pt・10面踏破・30体撃破・4体連続撃破×3］／⏱️ナシパク・タイム7種［最速28.2秒切り・ノーミス29.5秒切り］／🕹️総合8種／🤝マルチ・観戦3種）。"},
    {"system": "梨Arcade", "category": "新機能", "text": "実績解除時の専用演出を実装しました！ゲーム終了時にはレア度別カラー＆光沢アニメーション・ファンファーレ・紙吹雪付きの「🏆 ACHIEVEMENT UNLOCKED!」お祝いモーダルが表示され、リザルト欄にも今回解除した実績バッジが並びます（観戦応援時はプレイを遮らないスライドイン通知バナーを表示）。"},
    {"system": "梨Arcade", "category": "改善", "text": "『タマコロ』のカメラを酔いにくい固定視野角・固定視線角の平行追従へ刷新し、操作性（後押し優先・切り返しブースト・感度切替・マウス修正）・3D床＆ギミック位置合わせ・詰み配置解消をまとめて改善しました。"},
    {"system": "梨Arcade", "category": "改善", "text": "全プレイ記録を永久保全するスコア履歴テーブルを新設し、長時間ラン（最大6時間・7桁距離）への完全対応・開始セッション固定化・通信エラー時の「再送信ボタン」追加により、記録消失を徹底防止しました。"},
    {"system": "梨Arcade", "category": "改善", "text": "ロビー筐体CRTモニターのデモ再生を実プレイ準拠へ刷新しました（『タマコロ』は3D透視コース・全ギミック・シールド粉砕・実HUDを実演、『ナシパク』は本物の19×21迷路・4体ライバルAI・パワー梨＆撃破ポップアップを実演）。"},
    {"system": "梨Arcade", "category": "新機能", "text": "リアルタイム観戦画面に「👀 観戦中 ○人」のライブ人数表示と観戦チャット／リアクション履歴欄を追加し、『タマコロ』観戦時のジャンプ高さ・新ギミック表示および『ナシパク』観戦時の進行方向向き描画に対応しました。"},
    {"system": "梨Arcade", "category": "改善", "text": "『一致するまで終われまテン』の開催中ルームがロビーへ即時表示されるよう修正し、『ナシパク』は角曲がりアシスト・先行入力・スマホ十字キー操作の快適化に加え、タイムアタックでは最初の移動入力の瞬間にタイマーと敵が動き出す仕様にしました。"},
    {"system": "梨LogBoard", "category": "新機能", "text": "Twitterモードの文字数上限を200文字へ拡張し、YouTube URL（通常動画・Shorts・ライブ・開始位置付き）のサムネイル＆その場再生カード、および一般URLの自動リンク＆カード表示に対応しました。"},
    {"system": "梨LogBoard", "category": "新機能", "text": "セットログモードの各枠へのリプライも通常ボード上の好きな位置へ手動配置できるようになりました（配置時に対象写真をハイライト表示）。"},
    {"system": "梨LogBoard", "category": "改善", "text": "梨LogBoard ロゴアイコンの文字中央配置を微調整しました。"},
    {"system": "共通", "category": "新機能", "text": "更新履歴モーダルで、各バージョンごとに「梨Portal / 梨LogBoard / 梨Arcade / 梨Live / 共通」のシステム別タブで絞り込んで確認できるようになりました。"},
    {"system": "共通", "category": "新機能", "text": "梨Arcade・梨LogBoard の全ランキング項目に個人ごとの記録更新日時（JST）を追加し、サイトを開いたまま新アップデートが公開された際に更新を促す通知バナーを実装しました。"},
    {"system": "共通", "category": "改善", "text": "付箋26種・梨Liveコメント枠8種＆名前色10種・ゲームスキン・アイコン枠の見た目の差をはっきりさせ、ライト／ダーク全体で文字と背景のコントラストを改善しました。"}
  ]'::jsonb,
  TRUE
)
ON CONFLICT (version) DO UPDATE
SET
  release_date_jst = EXCLUDED.release_date_jst,
  title = EXCLUDED.title,
  items = EXCLUDED.items,
  is_published = EXCLUDED.is_published;
