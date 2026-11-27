import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ENV, isEnvConfigured } from '../config/env';

let client: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (!isEnvConfigured()) {
    throw new Error('ENV_NOT_CONFIGURED');
  }
  if (!client) {
    client = createClient(ENV.supabaseUrl, ENV.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return client;
}

export async function signInWithDiscord(): Promise<void> {
  const supabase = getSupabaseClient();
  const redirectTo = `${window.location.origin}${window.location.pathname}`;
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'discord',
    options: {
      scopes: 'identify guilds',
      redirectTo,
    },
  });
  if (error) {
    throw error;
  }
}

export async function signOut(): Promise<void> {
  if (!isEnvConfigured()) return;
  const supabase = getSupabaseClient();
  await supabase.auth.signOut();
}
