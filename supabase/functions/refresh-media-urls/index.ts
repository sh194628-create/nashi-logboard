// supabase/functions/refresh-media-urls/index.ts
// 署名URL期限切れ時に所属有効状態を再検証のうえ短寿命署名URLを再発行

import { handlePreflight, jsonResponse, resolveCorsHeaders } from '../_shared/cors.ts';
import { createAdminClient, requireActiveMember } from '../_shared/auth.ts';
import { GAME_CONFIG } from '../_shared/gameConfig.ts';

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

    const body = (await req.json()) as { bucket?: string; paths?: unknown };
    const bucket = body.bucket === 'board-archives' ? 'board-archives' : 'post-media';
    const rawPaths = Array.isArray(body.paths) ? body.paths : [];
    const paths = rawPaths
      .filter((p): p is string => typeof p === 'string' && p.length > 0 && !p.includes('..'))
      .slice(0, 200);

    if (paths.length === 0) {
      return jsonResponse({ urls: {}, expires_in: GAME_CONFIG.signedUrlTtlSeconds }, 200, cors);
    }

    const { data, error } = await admin.storage
      .from(bucket)
      .createSignedUrls(paths, GAME_CONFIG.signedUrlTtlSeconds);

    if (error || !data) {
      console.error('refresh-media-urls error:', error);
      return jsonResponse({ error: 'SIGNED_URL_FAILED' }, 500, cors);
    }

    const urls: Record<string, string> = {};
    for (const item of data) {
      if (item.path && item.signedUrl) {
        urls[item.path] = item.signedUrl;
      }
    }

    return jsonResponse(
      { urls, expires_in: GAME_CONFIG.signedUrlTtlSeconds },
      200,
      cors,
    );
  } catch (err) {
    console.error('refresh-media-urls unexpected error:', err);
    return jsonResponse({ error: 'INTERNAL_ERROR' }, 500, cors);
  }
});
