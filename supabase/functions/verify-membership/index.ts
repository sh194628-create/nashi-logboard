// supabase/functions/verify-membership/index.ts
// Discord OAuth2 provider_token を用いて特定サーバー(DISCORD_GUILD_ID)への所属を厳密検証する

import { handlePreflight, jsonResponse, resolveCorsHeaders } from '../_shared/cors.ts';
import { authenticateUser, createAdminClient, extractDiscordIdentity } from '../_shared/auth.ts';
import { GAME_CONFIG } from '../_shared/gameConfig.ts';

interface DiscordGuild {
  id: string;
}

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
    const targetGuildId = (Deno.env.get('DISCORD_GUILD_ID') ?? '').trim();
    if (!targetGuildId) {
      console.error('DISCORD_GUILD_ID secret is not configured');
      return jsonResponse({ error: 'SERVER_MISCONFIGURED' }, 500, cors);
    }

    const admin = createAdminClient();
    const authRes = await authenticateUser(req, admin);
    if ('error' in authRes) {
      return jsonResponse({ error: authRes.error }, authRes.status, cors);
    }

    const identity = extractDiscordIdentity(authRes.user);
    if (!identity) {
      return jsonResponse({ error: 'DISCORD_IDENTITY_MISSING' }, 403, cors);
    }

    // access_overrides の事前チェック
    const { data: override } = await admin
      .from('access_overrides')
      .select('mode, expires_at')
      .eq('discord_id', identity.discordId)
      .maybeSingle<{ mode: 'allow' | 'deny'; expires_at: string | null }>();

    const overrideActive =
      override && (!override.expires_at || new Date(override.expires_at).getTime() > Date.now());

    if (overrideActive && override.mode === 'deny') {
      await admin
        .from('profiles')
        .update({ is_guild_member: false, guild_verified_at: new Date().toISOString() })
        .eq('user_id', authRes.user.id);
      return jsonResponse({ error: 'ACCESS_DENIED' }, 403, cors);
    }

    let body: { providerToken?: string } = {};
    try {
      body = await req.json();
    } catch {
      body = {};
    }

    const providerToken = typeof body.providerToken === 'string' ? body.providerToken.trim() : '';
    let isMember = false;

    if (overrideActive && override.mode === 'allow') {
      isMember = true;
    } else {
      if (!providerToken) {
        // トークン欠如時は安全側（再ログイン要求）に倒す
        return jsonResponse({ error: 'REAUTH_REQUIRED' }, 403, cors);
      }

      const discordRes = await fetch('https://discord.com/api/v10/users/@me/guilds', {
        headers: {
          Authorization: `Bearer ${providerToken}`,
        },
      });

      if (discordRes.status === 401 || discordRes.status === 403) {
        // Discord プロバイダトークン失効時は安全側に倒して再ログインを促す
        return jsonResponse({ error: 'REAUTH_REQUIRED' }, 403, cors);
      }

      if (!discordRes.ok) {
        console.error('Discord guilds API error:', discordRes.status);
        return jsonResponse({ error: 'DISCORD_VERIFICATION_FAILED' }, 502, cors);
      }

      const guilds = (await discordRes.json()) as DiscordGuild[];
      isMember = Array.isArray(guilds) && guilds.some((g) => g && g.id === targetGuildId);
    }

    const nowIso = new Date().toISOString();

    if (!isMember) {
      // 脱退・未参加の場合は即座に is_guild_member = false にしてRLS・署名URLを遮断
      await admin
        .from('profiles')
        .update({ is_guild_member: false, guild_verified_at: nowIso })
        .eq('user_id', authRes.user.id);

      return jsonResponse({ error: 'NOT_GUILD_MEMBER' }, 403, cors);
    }

    // 所属確認OK: profiles を作成または更新
    const { data: profile, error: upsertErr } = await admin
      .from('profiles')
      .upsert(
        {
          user_id: authRes.user.id,
          discord_id: identity.discordId,
          display_name: identity.displayName,
          avatar_url: identity.avatarUrl,
          is_guild_member: true,
          guild_verified_at: nowIso,
        },
        { onConflict: 'user_id' },
      )
      .select('user_id, display_name, avatar_url, level, total_xp, total_login_days, current_streak, guild_verified_at')
      .single();

    if (upsertErr || !profile) {
      console.error('Profile upsert error:', upsertErr);
      return jsonResponse({ error: 'PROFILE_SYNC_FAILED' }, 500, cors);
    }

    return jsonResponse(
      {
        verified: true,
        ttlMinutes: GAME_CONFIG.membershipTtlMinutes,
        profile,
      },
      200,
      cors,
    );
  } catch (err) {
    console.error('verify-membership unexpected error:', err);
    return jsonResponse({ error: 'INTERNAL_ERROR' }, 500, cors);
  }
});
