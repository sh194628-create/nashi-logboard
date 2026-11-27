// supabase/functions/get-archives/index.ts
// 過去ボードのアーカイブ一覧と短寿命署名URLを所属有効確認済みメンバーにのみ返却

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

  if (req.method !== 'GET') {
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405, cors);
  }

  try {
    const admin = createAdminClient();
    const member = await requireActiveMember(req, admin);
    if ('error' in member) {
      return jsonResponse({ error: member.error }, member.status, cors);
    }

    const { data: rows, error } = await admin
      .from('archives')
      .select('id, snapshot_date_jst, storage_path, post_count, caption, created_at')
      .order('snapshot_date_jst', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      console.error('get-archives query error:', error);
      return jsonResponse({ error: 'ARCHIVES_LOAD_FAILED' }, 500, cors);
    }

    const list = rows ?? [];
    const paths = list.map((r) => r.storage_path).filter(Boolean);
    const urlMap = new Map<string, string>();

    if (paths.length > 0) {
      const { data: signed } = await admin.storage
        .from('board-archives')
        .createSignedUrls(paths, GAME_CONFIG.signedUrlTtlSeconds);
      if (signed) {
        for (const item of signed) {
          if (item.path && item.signedUrl) {
            urlMap.set(item.path, item.signedUrl);
          }
        }
      }
    }

    const archives = list.map((r) => ({
      id: r.id,
      snapshot_date_jst: r.snapshot_date_jst,
      storage_path: r.storage_path,
      signed_url: urlMap.get(r.storage_path) ?? null,
      post_count: r.post_count,
      caption: r.caption,
      created_at: r.created_at,
    }));

    return jsonResponse(
      { archives, expires_in: GAME_CONFIG.signedUrlTtlSeconds },
      200,
      cors,
    );
  } catch (err) {
    console.error('get-archives unexpected error:', err);
    return jsonResponse({ error: 'INTERNAL_ERROR' }, 500, cors);
  }
});
