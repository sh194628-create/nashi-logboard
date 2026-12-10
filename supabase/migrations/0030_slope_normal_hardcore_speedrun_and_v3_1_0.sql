-- 0030_slope_normal_hardcore_speedrun_and_v3_1_0.sql
-- 1. タマコロ通常モード実績を「距離5種（2,500m〜30,000m）＋韋駄天スピードラン4種（1km/2km/5km/10kmラップ計測）」へ刷新（全33種）
-- 2. 旧通常モード簡易実績IDを整理して全メンバーを再同期
-- 3. v3.1.0 更新履歴へ統合反映

-- =========================================================
-- 1. sync_user_arcade_achievements 更新（全33種・韋駄天4種対応）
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

  -- 韋駄天4種（履歴のラップタイムまたは直接完走タイムから永続判定）
  SELECT EXISTS(
    SELECT 1 FROM public.arcade_score_history h
    WHERE h.user_id = p_user_id
      AND h.game_id = 'slope_nashi'
      AND COALESCE((h.meta->>'duration_unknown')::boolean, FALSE) = FALSE
      AND (
        (h.score >= 1000 AND h.duration_ms > 0 AND h.duration_ms <= 34500)
        OR ((h.meta->>'split1000Ms') ~ '^[0-9]+$' AND (h.meta->>'split1000Ms')::INTEGER BETWEEN 29000 AND 34500)
      )
  ) INTO v_has_speed_1k;

  SELECT EXISTS(
    SELECT 1 FROM public.arcade_score_history h
    WHERE h.user_id = p_user_id
      AND h.game_id = 'slope_nashi'
      AND COALESCE((h.meta->>'duration_unknown')::boolean, FALSE) = FALSE
      AND (
        (h.score >= 2000 AND h.duration_ms > 0 AND h.duration_ms <= 58800)
        OR ((h.meta->>'split2000Ms') ~ '^[0-9]+$' AND (h.meta->>'split2000Ms')::INTEGER BETWEEN 51000 AND 58800)
      )
  ) INTO v_has_speed_2k;

  SELECT EXISTS(
    SELECT 1 FROM public.arcade_score_history h
    WHERE h.user_id = p_user_id
      AND h.game_id = 'slope_nashi'
      AND COALESCE((h.meta->>'duration_unknown')::boolean, FALSE) = FALSE
      AND (
        (h.score >= 5000 AND h.duration_ms > 0 AND h.duration_ms <= 131000)
        OR ((h.meta->>'split5000Ms') ~ '^[0-9]+$' AND (h.meta->>'split5000Ms')::INTEGER BETWEEN 116000 AND 131000)
      )
  ) INTO v_has_speed_5k;

  SELECT EXISTS(
    SELECT 1 FROM public.arcade_score_history h
    WHERE h.user_id = p_user_id
      AND h.game_id = 'slope_nashi'
      AND COALESCE((h.meta->>'duration_unknown')::boolean, FALSE) = FALSE
      AND (
        (h.score >= 10000 AND h.duration_ms > 0 AND h.duration_ms <= 251500)
        OR ((h.meta->>'split10000Ms') ~ '^[0-9]+$' AND (h.meta->>'split10000Ms')::INTEGER BETWEEN 224000 AND 251500)
      )
  ) INTO v_has_speed_10k;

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

  -- タマコロ通常モード (9種：距離5種＋韋駄天4種)
  IF v_slope_std >= 2500 THEN v_candidates := array_append(v_candidates, 'slope_std_2500'); END IF;
  IF v_slope_std >= 5000 THEN v_candidates := array_append(v_candidates, 'slope_std_5000'); END IF;
  IF v_slope_std >= 10000 THEN v_candidates := array_append(v_candidates, 'slope_std_10000'); END IF;
  IF v_slope_std >= 20000 THEN v_candidates := array_append(v_candidates, 'slope_std_20000'); END IF;
  IF v_slope_std >= 30000 THEN v_candidates := array_append(v_candidates, 'slope_std_30000'); END IF;
  IF v_has_speed_1k THEN v_candidates := array_append(v_candidates, 'slope_std_speed_1000'); END IF;
  IF v_has_speed_2k THEN v_candidates := array_append(v_candidates, 'slope_std_speed_2000'); END IF;
  IF v_has_speed_5k THEN v_candidates := array_append(v_candidates, 'slope_std_speed_5000'); END IF;
  IF v_has_speed_10k THEN v_candidates := array_append(v_candidates, 'slope_std_speed_10000'); END IF;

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

  -- イベント系＆ラップ判定解除（許可IDのみ反映）
  IF p_extra_ids IS NOT NULL THEN
    FOREACH v_aid IN ARRAY p_extra_ids LOOP
      IF v_aid IN (
        'slope_ast_gimmick_10',
        'spectate_cheer',
        'slope_std_speed_1000',
        'slope_std_speed_2000',
        'slope_std_speed_5000',
        'slope_std_speed_10000'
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

-- 廃止済みID（slope_std_1000 / slope_std_speedrun_2000）を整理し、全メンバーを再評価
DELETE FROM public.arcade_achievements
WHERE achievement_id IN ('slope_std_1000', 'slope_std_speedrun_2000');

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
  '梨Inc. v3.1.0 アップデート：タマコロ2モード分離＆試合時間・激ムズ実績＆解除演出・実プレイ準拠デモ・TwitterモードYouTube対応・観戦＆視認性全面強化！',
  '[
    {"system": "梨Arcade", "category": "新機能", "text": "『タマコロ』を「🟢 通常モード（従来ギミックのみ）」と「🛡️ 修行モード（🛡️ 梨シールドオーブ ＆ ❄️ SLOW アイスブレーキマットあり）」の2モードに分離し、それぞれ独立したランキングと個人記録（梨Portal・ロビー筐体・ランキング・ゲーム画面）を保存・表示できるようになりました。"},
    {"system": "梨Arcade", "category": "新機能", "text": "『タマコロ』のプレイ中HUD・一時停止・観戦画面・リザルト・ランキングへ「⏱ 試合時間」を表示するようにし、同じ距離の場合は試合時間が短いプレイヤーが上位に表示されるタイブレーカーを導入しました。また通常モードでは1km・2km・5km・10km通過時にラップタイムバナーも表示されます。"},
    {"system": "梨Arcade", "category": "新機能", "text": "梨Arcade に全33種の「🏅 激ムズ実績コレクション」（通常モード最大30,000m／通常・韋駄天スピードラン4種［1km 34.5秒切り〜10km 4分11.5秒切り］／修行10万m〜50万m／ナシパク26.5秒切り・15万pt／Arcade Lv.100 など）を追加し、達成率やサーバー内達成人数を一覧確認できるようになりました。"},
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
