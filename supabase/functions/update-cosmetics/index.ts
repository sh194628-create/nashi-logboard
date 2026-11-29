// supabase/functions/update-cosmetics/index.ts
// ユーザーの着せ替え装備（称号・アイコン枠・ネーム装飾・ポータルテーマ・各ゲームスキン等）をサーバー側で厳密にレベル検証して保存

import { handlePreflight, jsonResponse, resolveCorsHeaders } from '../_shared/cors.ts';
import { createAdminClient, requireActiveMember } from '../_shared/auth.ts';
import { REWARDS_CONFIG } from '../_shared/rewardsConfig.ts';

const SLOT_TO_CATEGORY: Record<string, string> = {
  titleId: 'title',
  avatarFrameId: 'avatar_frame',
  nameStyleId: 'name_style',
  portalThemeId: 'portal_theme',
  tamakoroSkinId: 'tamakoro_skin',
  tamakoroTrailId: 'tamakoro_trail',
  nashipakuSkinId: 'nashipaku_skin',
  nashipakuMazeId: 'nashipaku_maze',
  icchiCardFrameId: 'icchi_card',
  icchiEffectId: 'icchi_effect',
};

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

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405, cors);
  }

  try {
    const admin = createAdminClient();
    const member = await requireActiveMember(req, admin);
    if ('error' in member) {
      return jsonResponse({ error: member.error }, member.status, cors);
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const rawCosmetics =
      body.equipped_cosmetics &&
      typeof body.equipped_cosmetics === 'object' &&
      !Array.isArray(body.equipped_cosmetics)
        ? (body.equipped_cosmetics as Record<string, unknown>)
        : null;

    if (!rawCosmetics) {
      return jsonResponse({ error: 'INVALID_PAYLOAD' }, 400, cors);
    }

    // 現在の両トラックのレベルをDBから取得して厳密検証
    const [{ data: profRow }, { data: arcRow }] = await Promise.all([
      admin
        .from('profiles')
        .select('level, equipped_cosmetics')
        .eq('user_id', member.profile.user_id)
        .single(),
      admin
        .from('arcade_profiles')
        .select('arcade_level')
        .eq('user_id', member.profile.user_id)
        .maybeSingle(),
    ]);

    const logboardLevel = Number(profRow?.level ?? member.profile.level ?? 1);
    const arcadeLevel = Number(arcRow?.arcade_level ?? 1);

    const currentEquipped =
      profRow?.equipped_cosmetics &&
      typeof profRow.equipped_cosmetics === 'object' &&
      !Array.isArray(profRow.equipped_cosmetics)
        ? { ...(profRow.equipped_cosmetics as Record<string, string>) }
        : {};

    for (const [slotKey, expectedCategory] of Object.entries(SLOT_TO_CATEGORY)) {
      if (!(slotKey in rawCosmetics)) continue;
      const val = rawCosmetics[slotKey];

      if (val === null || val === '') {
        delete currentEquipped[slotKey];
        continue;
      }

      if (typeof val !== 'string' || val.length > 64) {
        return jsonResponse({ error: 'INVALID_REWARD_ID' }, 400, cors);
      }

      const reward = REWARDS_CONFIG.rewards.find((r) => r.id === val);
      if (!reward || reward.category !== expectedCategory) {
        return jsonResponse({ error: 'UNKNOWN_OR_MISMATCHED_REWARD' }, 400, cors);
      }

      const userTrackLv = reward.track === 'logboard' ? logboardLevel : arcadeLevel;
      if (userTrackLv < reward.level) {
        return jsonResponse(
          {
            error: 'REWARD_LOCKED',
            required_track: reward.track,
            required_level: reward.level,
          },
          403,
          cors,
        );
      }

      currentEquipped[slotKey] = reward.id;
    }

    const { error: updateErr } = await admin
      .from('profiles')
      .update({ equipped_cosmetics: currentEquipped })
      .eq('user_id', member.profile.user_id);

    if (updateErr) {
      console.error('update-cosmetics db error:', updateErr);
      return jsonResponse({ error: 'COSMETICS_SAVE_FAILED' }, 500, cors);
    }

    return jsonResponse(
      {
        equipped_cosmetics: currentEquipped,
        logboard_level: logboardLevel,
        arcade_level: arcadeLevel,
      },
      200,
      cors,
    );
  } catch (err) {
    console.error('update-cosmetics unexpected error:', err);
    return jsonResponse({ error: 'INTERNAL_ERROR' }, 500, cors);
  }
});
