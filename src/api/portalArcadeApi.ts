// src/api/portalArcadeApi.ts
// 梨Portal ＆ 梨Arcade 用の Edge Functions API クライアント（共通認証・CORS・エラー型を流用）

import { ENV } from '../config/env';
import { ApiError } from './edgeApi';
import { getSessionWithTimeout } from './supabaseClient';
import type { EquippedCosmetics } from '../config/rewards';
import type {
  ArcadeDashboardPayload,
  ArcadeSessionPayload,
  ArcadeSubmitResult,
  PortalSummaryPayload,
} from '../types/models';

async function getAccessToken(): Promise<string> {
  const { session, timedOut } = await getSessionWithTimeout(10_000);
  if (timedOut) {
    throw new ApiError(408, 'SESSION_TIMEOUT');
  }
  const token = session?.access_token;
  if (!token) {
    throw new ApiError(401, 'NO_SESSION');
  }
  return token;
}

async function requestEdgeJson<T>(
  pathAndQuery: string,
  options: { method: 'GET' | 'POST'; body?: Record<string, unknown> },
): Promise<T> {
  const token = await getAccessToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    apikey: ENV.supabaseAnonKey,
  };

  let bodyStr: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    bodyStr = JSON.stringify(options.body);
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 20_000);
  let res: Response;
  try {
    res = await fetch(`${ENV.supabaseUrl}/functions/v1/${pathAndQuery}`, {
      method: options.method,
      headers,
      body: bodyStr,
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError(408, 'REQUEST_TIMEOUT');
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
  }

  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(res.status, String(payload.error ?? 'REQUEST_FAILED'), payload);
  }
  return payload as T;
}

export async function fetchPortalSummary(): Promise<PortalSummaryPayload> {
  return requestEdgeJson<PortalSummaryPayload>('get-portal-summary', { method: 'GET' });
}

export async function fetchArcadeDashboard(
  gameId = 'slope_nashi',
): Promise<ArcadeDashboardPayload> {
  const query = `arcade-play?game_id=${encodeURIComponent(gameId)}`;
  return requestEdgeJson<ArcadeDashboardPayload>(query, { method: 'GET' });
}

export async function startArcadeSession(gameId: string): Promise<ArcadeSessionPayload> {
  return requestEdgeJson<ArcadeSessionPayload>('arcade-play', {
    method: 'POST',
    body: {
      action: 'start_session',
      game_id: gameId,
    },
  });
}

export async function submitArcadeScore(params: {
  gameId: string;
  sessionId: string;
  score: number;
  durationMs: number;
  metrics?: Record<string, unknown>;
}): Promise<{
  result: ArcadeSubmitResult;
  dashboard: ArcadeDashboardPayload | null;
  newly_unlocked_achievements?: string[];
}> {
  return requestEdgeJson<{
    result: ArcadeSubmitResult;
    dashboard: ArcadeDashboardPayload | null;
    newly_unlocked_achievements?: string[];
  }>(
    'arcade-play',
    {
      method: 'POST',
      body: {
        action: 'submit_score',
        game_id: params.gameId,
        session_id: params.sessionId,
        score: params.score,
        duration_ms: params.durationMs,
        metrics: params.metrics ?? {},
      },
    },
  );
}

export async function saveEquippedCosmetics(
  patch: Partial<EquippedCosmetics>,
): Promise<{
  equipped_cosmetics: EquippedCosmetics;
  logboard_level: number;
  arcade_level: number;
}> {
  return requestEdgeJson<{
    equipped_cosmetics: EquippedCosmetics;
    logboard_level: number;
    arcade_level: number;
  }>('update-cosmetics', {
    method: 'POST',
    body: {
      equipped_cosmetics: patch,
    },
  });
}
