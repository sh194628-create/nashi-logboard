// supabase/functions/arcade-play/index.ts
// 梨Arcade 専用エンドポイント（共通認証・CORS厳格制限・game_id別モジュラー検証・使い捨てセッション・行ロックRPC）
// GET: ロビー情報＆ランキング一括取得
// POST: action='start_session' | 'submit_score'

import { handlePreflight, jsonResponse, resolveCorsHeaders } from '../_shared/cors.ts';
import { createAdminClient, requireActiveMember } from '../_shared/auth.ts';
import { ARCADE_CONFIG } from '../_shared/arcadeConfig.ts';
import { validateGameScoreSubmission } from '../_shared/arcadeValidators.ts';
import { emitLiveCelebration } from '../_shared/liveEvents.ts';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  const cors = resolveCorsHeaders(req);
  if (!cors) {
    return new Response(JSON.stringify({ error: 'ORIGIN_NOT_ALLOWED' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const admin = createAdminClient();
    const member = await requireActiveMember(req, admin);
    if ('error' in member) {
      return jsonResponse({ error: member.error }, member.status, cors);
    }

    if (req.method === 'GET') {
      const urlObj = new URL(req.url);
      const requestedGameId = (urlObj.searchParams.get('game_id') ?? 'slope_nashi').trim();
      const gameCfg = ARCADE_CONFIG.games[requestedGameId] ?? ARCADE_CONFIG.games.slope_nashi;

      // 過去記録・レベルに応じた未解除実績を自動バックフィル同期
      await admin.rpc('sync_user_arcade_achievements', {
        p_user_id: member.profile.user_id,
        p_extra_ids: [],
      });

      const { data, error } = await admin.rpc('get_arcade_dashboard', {
        p_user_id: member.profile.user_id,
        p_game_id: gameCfg.gameId,
        p_score_order: gameCfg.scoreOrder,
      });

      if (error || !data) {
        console.error('get_arcade_dashboard error:', error);
        return jsonResponse({ error: 'ARCADE_LOAD_FAILED' }, 500, cors);
      }

      return jsonResponse(data, 200, cors);
    }

    if (req.method !== 'POST') {
      return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405, cors);
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action ?? '');
    const gameId = String(body.game_id ?? '').trim();

    if (!ARCADE_CONFIG.games[gameId]) {
      return jsonResponse({ error: 'UNKNOWN_GAME_ID' }, 400, cors);
    }

    // 1. 使い捨てセッション発行
    if (action === 'start_session') {
      const { data, error } = await admin.rpc('issue_arcade_session', {
        p_user_id: member.profile.user_id,
        p_game_id: gameId,
      });

      if (error || !data) {
        console.error('issue_arcade_session error:', error);
        return jsonResponse({ error: 'SESSION_ISSUE_FAILED' }, 500, cors);
      }

      return jsonResponse(data, 200, cors);
    }

    // 2. スコア送信・妥当性検証・XP加算
    if (action === 'submit_score') {
      const sessionId = String(body.session_id ?? '').trim();
      if (!UUID_REGEX.test(sessionId)) {
        return jsonResponse({ error: 'INVALID_SESSION_ID' }, 400, cors);
      }

      const rawScore = Number(body.score);
      const rawDurationMs = Number(body.duration_ms);
      const rawMetrics =
        body.metrics && typeof body.metrics === 'object' && !Array.isArray(body.metrics)
          ? (body.metrics as Record<string, unknown>)
          : {};

      // モード分割前の旧ブラウザタブ（shieldsBlocked / iceUsed メトリクス未送信の slope_nashi）は
      // ギミックあり環境のため、通常モード記録の誤上書きを防ぎつつ自動的に修行モード（slope_nashi_assist）へ安全保存する
      const isLegacyPreSplitSlopeTab =
        gameId === 'slope_nashi' &&
        rawMetrics.shieldsBlocked === undefined &&
        rawMetrics.iceUsed === undefined;
      const effectiveGameId = isLegacyPreSplitSlopeTab ? 'slope_nashi_assist' : gameId;

      const checked = validateGameScoreSubmission({
        gameId: effectiveGameId,
        score: rawScore,
        durationMs: rawDurationMs,
        metrics: rawMetrics,
      });

      if (!checked.ok) {
        return jsonResponse({ error: checked.code }, 400, cors);
      }

      const { data: submitResult, error: rpcErr } = await admin.rpc(
        'submit_arcade_score_atomic',
        {
          p_user_id: member.profile.user_id,
          p_game_id: effectiveGameId,
          p_session_id: sessionId,
          p_score: rawScore,
          p_duration_ms: rawDurationMs,
          p_score_order: checked.config.scoreOrder,
          p_base_xp: checked.baseXp,
          p_daily_xp_limit: ARCADE_CONFIG.dailyXpLimit,
          p_first_play_bonus: ARCADE_CONFIG.dailyFirstPlayBonusXp,
          p_new_best_bonus: ARCADE_CONFIG.newBestBonusXp,
          p_meta: checked.safeMeta,
          p_session_game_id: gameId,
        },
      );

      if (rpcErr) {
        const msg = rpcErr.message ?? '';
        if (msg.includes('RATE_LIMITED')) {
          return jsonResponse({ error: 'RATE_LIMITED' }, 429, cors);
        }
        if (msg.includes('INVALID_OR_CONSUMED_SESSION')) {
          return jsonResponse({ error: 'INVALID_OR_CONSUMED_SESSION' }, 400, cors);
        }
        if (msg.includes('DURATION_MISMATCH')) {
          return jsonResponse({ error: 'DURATION_MISMATCH' }, 400, cors);
        }
        console.error('submit_arcade_score_atomic error:', rpcErr);
        return jsonResponse({ error: 'SCORE_SUBMIT_FAILED' }, 500, cors);
      }

      const sr = (submitResult ?? {}) as Record<string, unknown>;
      if (sr.leveled_up === true) {
        await emitLiveCelebration(admin, {
          userId: member.profile.user_id,
          authorName: member.profile.display_name,
          authorAvatarUrl: member.profile.avatar_url,
          message: `🎉 【LEVEL UP!】${member.profile.display_name}さんが 梨Arcade Lv.${sr.new_level} にレベルアップしました！`,
          meta: { event: 'arcade_level_up', new_level: sr.new_level },
        });
      }
      if (sr.is_new_best === true) {
        const formattedScore =
          checked.config.scoreUnit === 'ms'
            ? `${(rawScore / 1000).toFixed(2)}秒`
            : `${rawScore}${checked.config.scoreUnit}`;
        await emitLiveCelebration(admin, {
          userId: member.profile.user_id,
          authorName: member.profile.display_name,
          authorAvatarUrl: member.profile.avatar_url,
          message: `🏆 【NEW RECORD!】${member.profile.display_name}さんが梨Arcade『${checked.config.title}』で自己ベスト新記録（${formattedScore}）を達成しました！`,
          meta: { event: 'arcade_new_best', game_id: effectiveGameId, score: rawScore },
        });
      }

      // 実績の自動判定＆新規解除リスト取得
      const extraAchievementIds: string[] = [];
      if (effectiveGameId === 'slope_nashi_assist') {
        const sb = checked.safeMeta.shieldsBlocked ?? 0;
        const iu = checked.safeMeta.iceUsed ?? 0;
        if (sb >= 15 && iu >= 15) extraAchievementIds.push('slope_ast_gimmick_15');
        if (sb >= 30 && iu >= 30) extraAchievementIds.push('slope_ast_gimmick_30');
        if (rawDurationMs >= 3600000) extraAchievementIds.push('slope_ast_endure_60m');
      }
      if (effectiveGameId === 'slope_nashi') {
        const s1k = checked.safeMeta.split1000Ms ?? 0;
        const s2k = checked.safeMeta.split2000Ms ?? 0;
        const s5k = checked.safeMeta.split5000Ms ?? 0;
        const s10k = checked.safeMeta.split10000Ms ?? 0;
        const s20k = checked.safeMeta.split20000Ms ?? 0;
        if (s1k > 0 && s1k <= 34800) extraAchievementIds.push('slope_std_speed_1000');
        if (s2k > 0 && s2k <= 59000) extraAchievementIds.push('slope_std_speed_2000');
        if (s5k > 0 && s5k <= 131500) extraAchievementIds.push('slope_std_speed_5000');
        if (s10k > 0 && s10k <= 252000) extraAchievementIds.push('slope_std_speed_10000');
        if (s20k > 0 && s20k <= 494000) extraAchievementIds.push('slope_std_speed_20000');
      }
      if (effectiveGameId === 'nashipaku_score') {
        if ((checked.safeMeta.stagesCleared ?? 0) >= 5) extraAchievementIds.push('np_stage_5');
        if ((checked.safeMeta.stagesCleared ?? 0) >= 10) extraAchievementIds.push('np_stage_10');
        if ((checked.safeMeta.ghostsEaten ?? 0) >= 30) extraAchievementIds.push('np_ghost_30');
        if ((checked.safeMeta.quadChains ?? 0) >= 3) extraAchievementIds.push('np_quad_chain_3');
      }
      if (effectiveGameId === 'nashipaku_time') {
        const caught = checked.safeMeta.caughtCount;
        if (caught === 0 && rawScore <= 31000) extraAchievementIds.push('np_time_nomiss_31s');
        if (caught === 0 && rawScore <= 29500) extraAchievementIds.push('np_time_nomiss_29_5s');
      }

      const { data: achRes } = await admin.rpc('sync_user_arcade_achievements', {
        p_user_id: member.profile.user_id,
        p_extra_ids: extraAchievementIds,
      });
      const newlyUnlockedAchievements = Array.isArray(
        (achRes as { newly_unlocked?: unknown } | null)?.newly_unlocked,
      )
        ? ((achRes as { newly_unlocked: string[] }).newly_unlocked)
        : [];

      // 更新後の最新ダッシュボード（ランキング・実績含む）も1回で一緒に返す
      const { data: dashboard } = await admin.rpc('get_arcade_dashboard', {
        p_user_id: member.profile.user_id,
        p_game_id: effectiveGameId,
        p_score_order: checked.config.scoreOrder,
      });

      return jsonResponse(
        {
          result: submitResult,
          dashboard: dashboard ?? null,
          newly_unlocked_achievements: newlyUnlockedAchievements,
        },
        200,
        cors,
      );
    }

    return jsonResponse({ error: 'UNKNOWN_ACTION' }, 400, cors);
  } catch (err) {
    console.error('arcade-play unexpected error:', err);
    return jsonResponse({ error: 'INTERNAL_ERROR' }, 500, cors);
  }
});
