import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { ENV, isEnvConfigured } from '../config/env';

let client: SupabaseClient | null = null;
const memoryStorage = new Map<string, string>();

/**
 * iOS Safari プライベートブラウズや Discord アプリ内ブラウザ等の
 * localStorage 制限・容量超過例外で認証初期化がクラッシュしないための安全なストレージラッパー
 */
function createSafeAuthStorage() {
  return {
    getItem(key: string): string | null {
      try {
        const val = window.localStorage.getItem(key);
        if (val !== null) return val;
      } catch {
        // localStorage 不可環境ではメモリフォールバックを参照
      }
      return memoryStorage.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      memoryStorage.set(key, value);
      try {
        window.localStorage.setItem(key, value);
      } catch {
        // 書き込み不可でもメモリセッションで継続
      }
    },
    removeItem(key: string): void {
      memoryStorage.delete(key);
      try {
        window.localStorage.removeItem(key);
      } catch {
        // ignore
      }
    },
  };
}

export function clearStoredAuthSession(): void {
  memoryStorage.clear();
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('sb-') && k.includes('auth-token')) {
        keys.push(k);
      }
    }
    for (const k of keys) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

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
        storage: createSafeAuthStorage(),
      },
    });
  }
  return client;
}

/**
 * iOS Safari の復帰時・トークン更新ハングで永久ローディングにならないようタイムアウト付きでセッション取得する
 */
export async function getSessionWithTimeout(
  timeoutMs = 10_000,
): Promise<{ session: Session | null; timedOut: boolean; error: unknown | null }> {
  const supabase = getSupabaseClient();
  let timerId: number | null = null;
  try {
    const timeoutPromise = new Promise<{
      session: Session | null;
      timedOut: boolean;
      error: unknown | null;
    }>((resolve) => {
      timerId = window.setTimeout(() => {
        resolve({ session: null, timedOut: true, error: null });
      }, timeoutMs);
    });

    const sessionPromise = supabase.auth
      .getSession()
      .then(({ data, error }) => ({
        session: data?.session ?? null,
        timedOut: false,
        error: error ?? null,
      }))
      .catch((error) => ({
        session: null,
        timedOut: false,
        error,
      }));

    return await Promise.race([sessionPromise, timeoutPromise]);
  } finally {
    if (timerId !== null) window.clearTimeout(timerId);
  }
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
  try {
    const supabase = getSupabaseClient();
    await Promise.race([
      supabase.auth.signOut(),
      new Promise((resolve) => window.setTimeout(resolve, 4000)),
    ]);
  } catch {
    // タイムアウト・通信エラー時もローカルセッションは確実に破棄
  } finally {
    clearStoredAuthSession();
  }
}
