// supabase/functions/get-changelogs/index.ts
// 公開済み更新履歴を所属有効確認済みメンバーにのみ返却

import { handlePreflight, jsonResponse, resolveCorsHeaders } from '../_shared/cors.ts';
import { createAdminClient, requireActiveMember } from '../_shared/auth.ts';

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

    const { data, error } = await admin
      .from('changelogs')
      .select('id, version, release_date_jst, title, items, created_at')
      .eq('is_published', true)
      .order('release_date_jst', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      console.error('get-changelogs error:', error);
      return jsonResponse({ error: 'CHANGELOGS_LOAD_FAILED' }, 500, cors);
    }

    return jsonResponse({ changelogs: data ?? [] }, 200, cors);
  } catch (err) {
    console.error('get-changelogs unexpected error:', err);
    return jsonResponse({ error: 'INTERNAL_ERROR' }, 500, cors);
  }
});
