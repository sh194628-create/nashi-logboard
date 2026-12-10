// supabase/functions/_shared/auth.ts
// JWT検証・所属有効状態検証（有効期限120分・access_overrides チェック）

import { createClient, type SupabaseClient, type User } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { GAME_CONFIG } from './gameConfig.ts';

export interface ProfileRow {
  user_id: string;
  discord_id: string;
  display_name: string;
  avatar_url: string | null;
  equipped_cosmetics?: Record<string, string>;
  is_guild_member: boolean;
  guild_verified_at: string | null;
  total_xp: number;
  level: number;
  total_login_days: number;
  current_streak: number;
  longest_streak: number;
  last_post_at: string | null;
  last_login_date_jst: string | null;
}

export function createAdminClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function authenticateUser(
  req: Request,
  admin: SupabaseClient,
): Promise<{ user: User } | { error: string; status: number }> {
  const authHeader = req.headers.get('authorization') ?? '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return { error: 'MISSING_AUTH_TOKEN', status: 401 };
  }
  const jwt = match[1].trim();
  const { data, error } = await admin.auth.getUser(jwt);
  if (error || !data?.user) {
    return { error: 'INVALID_AUTH_TOKEN', status: 401 };
  }
  return { user: data.user };
}

export async function requireActiveMember(
  req: Request,
  admin: SupabaseClient,
): Promise<{ user: User; profile: ProfileRow } | { error: string; status: number }> {
  const authResult = await authenticateUser(req, admin);
  if ('error' in authResult) return authResult;

  const { data: profile, error: profErr } = await admin
    .from('profiles')
    .select('*')
    .eq('user_id', authResult.user.id)
    .maybeSingle<ProfileRow>();

  if (profErr || !profile) {
    return { error: 'MEMBERSHIP_UNVERIFIED', status: 403 };
  }

  // access_overrides の deny チェック
  const { data: override } = await admin
    .from('access_overrides')
    .select('mode, expires_at')
    .eq('discord_id', profile.discord_id)
    .maybeSingle<{ mode: 'allow' | 'deny'; expires_at: string | null }>();

  const overrideActive =
    override && (!override.expires_at || new Date(override.expires_at).getTime() > Date.now());

  if (overrideActive && override.mode === 'deny') {
    return { error: 'ACCESS_DENIED', status: 403 };
  }

  if (!profile.is_guild_member || !profile.guild_verified_at) {
    return { error: 'NOT_GUILD_MEMBER', status: 403 };
  }

  const verifiedMs = new Date(profile.guild_verified_at).getTime();
  const ttlMs = GAME_CONFIG.membershipTtlMinutes * 60 * 1000;
  if (Date.now() - verifiedMs > ttlMs) {
    return { error: 'MEMBERSHIP_EXPIRED', status: 403 };
  }

  return { user: authResult.user, profile };
}

export function extractDiscordIdentity(user: User): {
  discordId: string;
  displayName: string;
  avatarUrl: string | null;
} | null {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const discordIdentity = user.identities?.find((id) => id.provider === 'discord');
  const idData = (discordIdentity?.identity_data ?? {}) as Record<string, unknown>;

  const discordId = String(
    meta.provider_id ?? idData.provider_id ?? idData.sub ?? discordIdentity?.id ?? '',
  ).trim();

  if (!discordId) return null;

  const rawName = String(
    meta.custom_claims && typeof meta.custom_claims === 'object'
      ? (meta.custom_claims as Record<string, unknown>).global_name ?? ''
      : '',
  ) || String(meta.full_name ?? meta.name ?? idData.global_name ?? idData.full_name ?? idData.name ?? 'メンバー');

  const displayName = rawName.trim().slice(0, 80) || 'メンバー';
  const avatarUrl =
    typeof meta.avatar_url === 'string'
      ? meta.avatar_url
      : typeof idData.avatar_url === 'string'
        ? idData.avatar_url
        : null;

  return { discordId, displayName, avatarUrl };
}
