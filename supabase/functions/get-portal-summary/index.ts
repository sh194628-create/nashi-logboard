// supabase/functions/get-portal-summary/index.ts
// 梨Portal 用：ログイン＆サーバー所属確認済みメンバーに各システムの現在レベル・XPサマリーを1回で返却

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

    const { data, error } = await admin.rpc('get_portal_summary', {
      p_user_id: member.profile.user_id,
    });

    if (error || !data) {
      console.error('get_portal_summary rpc error:', error);
      return jsonResponse({ error: 'PORTAL_SUMMARY_FAILED' }, 500, cors);
    }

    return jsonResponse(data, 200, cors);
  } catch (err) {
    console.error('get-portal-summary unexpected error:', err);
    return jsonResponse({ error: 'INTERNAL_ERROR' }, 500, cors);
  }
});
