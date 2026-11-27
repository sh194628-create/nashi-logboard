// src/config/env.ts
// フロントエンドに配置してよい環境変数は SUPABASE_URL と SUPABASE_ANON_KEY のみ

export const ENV = {
  supabaseUrl: (import.meta.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, ''),
  supabaseAnonKey: (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim(),
  logoUrl: `${import.meta.env.BASE_URL}assets/Gemini_Generated_Image.jpeg`,
} as const;

export function isEnvConfigured(): boolean {
  return Boolean(ENV.supabaseUrl && ENV.supabaseAnonKey);
}
