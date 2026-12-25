// supabase/functions/nashi-live/index.ts
// 梨Live 専用エンドポイント
// ・通常操作: Discordサーバーメンバー認証必須（Fail-Closed）
// ・OBS透過オーバーレイ専用例外: action=overlay_feed のみ、暗号学的256bitトークン（SHA-256照合）による閲覧専用レスポンスを許可

import { handlePreflight, jsonResponse, resolveCorsHeaders } from '../_shared/cors.ts';
import { createAdminClient, requireActiveMember } from '../_shared/auth.ts';
import { LIVE_CONFIG } from '../_shared/liveConfig.ts';
import {
  broadcastToMemberObsOverlay,
  broadcastToObsOverlayIfActive,
  constantTimeEqualHex,
  sha256Hex,
} from '../_shared/liveEvents.ts';

const DISCORD_SNOWFLAKE_RE = /^\d{15,22}$/;
const OVERLAY_TOKEN_RE = /^[0-9a-f]{64}$/i;
const VALID_GAME_ASPECTS = new Set(['16:10', '16:9']);

interface LiveStatusDbRow {
  is_live?: boolean;
  active_channel_id?: string;
  active_channel_name?: string;
  active_channel_type?: string;
  stream_title?: string;
  streamer_names?: string[];
  active_streamer_user_id?: string | null;
  active_streamer_discord_id?: string;
  streamer_discord_ids?: string[];
  game_aspect?: string;
  started_at?: string | null;
  last_bot_heartbeat_at?: string | null;
  last_discord_sync_at?: string | null;
}

function isMemberActiveStreamer(
  status: LiveStatusDbRow | null | undefined,
  userId: string,
  discordId: string | null | undefined,
): boolean {
  if (!status?.is_live) return false;
  if (status.active_streamer_user_id && status.active_streamer_user_id === userId) return true;
  if (discordId && status.active_streamer_discord_id && status.active_streamer_discord_id === discordId) {
    return true;
  }
  if (
    discordId &&
    Array.isArray(status.streamer_discord_ids) &&
    status.streamer_discord_ids.includes(discordId)
  ) {
    return true;
  }
  return false;
}

function isStreamOccupiedByOther(
  status: LiveStatusDbRow | null | undefined,
  userId: string,
  discordId: string | null | undefined,
): boolean {
  if (!status?.is_live) return false;
  return !isMemberActiveStreamer(status, userId, discordId);
}

function normalizeStatusResponse(status: LiveStatusDbRow | null | undefined, nowMs = Date.now()) {
  return {
    is_live: Boolean(status?.is_live),
    active_channel_id: status?.active_channel_id ?? '',
    active_channel_name: status?.active_channel_name ?? '',
    active_channel_type: status?.active_channel_type ?? '',
    stream_title: status?.stream_title ?? '',
    streamer_names: status?.streamer_names ?? [],
    active_streamer_user_id: status?.active_streamer_user_id ?? null,
    active_streamer_discord_id: status?.active_streamer_discord_id ?? '',
    streamer_discord_ids: status?.streamer_discord_ids ?? [],
    game_aspect: status?.game_aspect === '16:9' ? '16:9' : '16:10',
    started_at: status?.started_at ?? null,
    bot_online: Boolean(
      status?.last_bot_heartbeat_at &&
        nowMs - Date.parse(String(status.last_bot_heartbeat_at)) < 90_000,
    ),
  };
}

/**
 * 環境変数 LIVE_ADMIN_DISCORD_IDS（カンマ区切り）が設定されている場合はその管理者のみ管理操作を許可。
 * 未設定時は従来どおり対象Discordサーバー所属メンバー全員に許可。
 */
function canManageLiveSettings(discordId: string | null | undefined): boolean {
  const raw = (Deno.env.get('LIVE_ADMIN_DISCORD_IDS') ?? '').trim();
  if (!raw) return true;
  const allowSet = new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => DISCORD_SNOWFLAKE_RE.test(s)),
  );
  if (allowSet.size === 0) return true;
  return Boolean(discordId && allowSet.has(discordId));
}

const graphemeSegmenter = new Intl.Segmenter('ja', { granularity: 'grapheme' });
function countGraphemes(str: string): number {
  let n = 0;
  for (const _ of graphemeSegmenter.segment(str)) n++;
  return n;
}

function generateSecureHexToken32Bytes(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function fetchDiscordGuildChannels(): Promise<{
  bot_configured: boolean;
  voice_channels: Array<{ id: string; name: string }>;
  stage_channels: Array<{ id: string; name: string }>;
  text_channels: Array<{ id: string; name: string }>;
}> {
  const botToken = (Deno.env.get('DISCORD_BOT_TOKEN') ?? '').trim();
  const guildId = (Deno.env.get('DISCORD_GUILD_ID') ?? '').trim();
  if (!botToken || !guildId) {
    return {
      bot_configured: false,
      voice_channels: [],
      stage_channels: [],
      text_channels: [],
    };
  }

  try {
    const res = await fetch(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/channels`, {
      headers: { Authorization: `Bot ${botToken}` },
    });
    if (!res.ok) {
      return {
        bot_configured: false,
        voice_channels: [],
        stage_channels: [],
        text_channels: [],
      };
    }

    const raw = (await res.json()) as Array<{
      id?: string;
      name?: string;
      type?: number;
      position?: number;
    }>;

    const sorted = [...raw].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    const voice_channels: Array<{ id: string; name: string }> = [];
    const stage_channels: Array<{ id: string; name: string }> = [];
    const text_channels: Array<{ id: string; name: string }> = [];

    for (const ch of sorted) {
      if (!ch.id || !ch.name) continue;
      if (ch.type === 2) voice_channels.push({ id: ch.id, name: ch.name });
      else if (ch.type === 13) stage_channels.push({ id: ch.id, name: ch.name });
      else if (ch.type === 0) text_channels.push({ id: ch.id, name: ch.name });
    }

    return {
      bot_configured: true,
      voice_channels,
      stage_channels,
      text_channels,
    };
  } catch {
    return {
      bot_configured: false,
      voice_channels: [],
      stage_channels: [],
      text_channels: [],
    };
  }
}

/**
 * Gateway Bot 常駐プロセスが未起動の環境でも Discord 側の最新コメント＆ステージ配信状態を安全に補完同期する
 * ・原子的条件付き UPDATE により複数人同時アクセス時の二重 Discord API 呼び出しを完全防止
 * ・Discord API から 429 Too Many Requests が返った場合は Retry-After を尊重して自動バックオフ
 */
async function syncDiscordChannelMessagesRestFallback(
  admin: ReturnType<typeof createAdminClient>,
  commentChannelId: string,
  watchedStageIds: string[],
  lastDiscordSyncAt: string | null,
): Promise<void> {
  const botToken = (Deno.env.get('DISCORD_BOT_TOKEN') ?? '').trim();
  const guildId = (Deno.env.get('DISCORD_GUILD_ID') ?? '').trim();
  if (!botToken || !guildId) return;

  const nowMs = Date.now();
  const lastMs = lastDiscordSyncAt ? Date.parse(lastDiscordSyncAt) : 0;
  if (Number.isFinite(lastMs) && nowMs - lastMs < 12_000) return;

  // 原子的ロック: 12秒以上経過している場合のみ1リクエストだけロック獲得
  const thresholdIso = new Date(nowMs - 12_000).toISOString();
  const { data: lockRows } = await admin
    .from('live_status')
    .update({ last_discord_sync_at: new Date(nowMs).toISOString() })
    .eq('id', 1)
    .or(`last_discord_sync_at.is.null,last_discord_sync_at.lt.${thresholdIso}`)
    .select('id');

  if (!lockRows || lockRows.length === 0) return;

  const applyRateLimitBackoff = async (res: Response) => {
    const retryAfterSec = Math.min(120, Math.max(15, Math.ceil(Number(res.headers.get('retry-after') ?? 30) || 30)));
    const nextSyncIso = new Date(Date.now() + retryAfterSec * 1000).toISOString();
    await admin.from('live_status').update({ last_discord_sync_at: nextSyncIso }).eq('id', 1);
  };

  // 1. ステージチャンネルの配信検知補完（Gateway Bot未稼働時にもステージ開始を反映）
  if (watchedStageIds.length > 0) {
    try {
      for (const stageChId of watchedStageIds.slice(0, 5)) {
        const siRes = await fetch(
          `https://discord.com/api/v10/stage-instances/${encodeURIComponent(stageChId)}`,
          { headers: { Authorization: `Bot ${botToken}` } },
        );
        if (siRes.status === 429) {
          await applyRateLimitBackoff(siRes);
          return;
        }
        if (siRes.ok) {
          const si = (await siRes.json()) as { topic?: string; channel_id?: string };
          await admin
            .from('live_status')
            .update({
              is_live: true,
              active_channel_id: stageChId,
              active_channel_type: 'stage',
              stream_title: String(si.topic ?? 'ステージ配信中').slice(0, 120),
              updated_at: new Date().toISOString(),
            })
            .eq('id', 1);
          break;
        }
      }
    } catch {
      // ignore
    }
  }

  // 2. 指定テキストチャンネルの最新メッセージ取り込み（Bot自身の転送分や既存IDは完全除外し二重表示・無限ループを防止）
  if (!commentChannelId || !DISCORD_SNOWFLAKE_RE.test(commentChannelId)) return;

  try {
    const msgRes = await fetch(
      `https://discord.com/api/v10/channels/${encodeURIComponent(commentChannelId)}/messages?limit=15`,
      { headers: { Authorization: `Bot ${botToken}` } },
    );
    if (msgRes.status === 429) {
      await applyRateLimitBackoff(msgRes);
      return;
    }
    if (!msgRes.ok) return;

    const messages = (await msgRes.json()) as Array<{
      id?: string;
      content?: string;
      webhook_id?: string;
      author?: {
        id?: string;
        username?: string;
        global_name?: string | null;
        avatar?: string | null;
        bot?: boolean;
      };
      timestamp?: string;
    }>;

    const humanMsgs = messages
      .filter(
        (m) =>
          m.id &&
          !m.webhook_id &&
          m.author &&
          !m.author.bot &&
          typeof m.content === 'string' &&
          m.content.trim().length > 0,
      )
      .reverse();

    if (humanMsgs.length === 0) return;

    const msgIds = humanMsgs.map((m) => m.id!);
    const { data: existingRows } = await admin
      .from('live_comments')
      .select('discord_message_id')
      .in('discord_message_id', msgIds);

    const existingSet = new Set((existingRows ?? []).map((r) => String(r.discord_message_id)));
    const newMsgs = humanMsgs.filter((m) => !existingSet.has(m.id!));
    if (newMsgs.length === 0) return;

    const discordUserIds = Array.from(new Set(newMsgs.map((m) => m.author!.id!).filter(Boolean)));
    const { data: profRows } = await admin
      .from('profiles')
      .select('user_id, discord_id, display_name, avatar_url, equipped_cosmetics')
      .in('discord_id', discordUserIds);

    const profByDiscord = new Map(
      (profRows ?? []).map((p) => [String(p.discord_id), p]),
    );

    const userUuids = (profRows ?? []).map((p) => String(p.user_id));
    const { data: liveProfRows } =
      userUuids.length > 0
        ? await admin
            .from('live_profiles')
            .select('user_id, live_level, comment_style')
            .in('user_id', userUuids)
        : { data: [] };

    const liveProfByUser = new Map(
      (liveProfRows ?? []).map((lp) => [String(lp.user_id), lp]),
    );

    for (const m of newMsgs) {
      const dId = m.author!.id ?? '';
      const prof = profByDiscord.get(dId);
      const lp = prof ? liveProfByUser.get(String(prof.user_id)) : undefined;
      const fallbackAvatar =
        m.author?.avatar && dId
          ? `https://cdn.discordapp.com/avatars/${dId}/${m.author.avatar}.png`
          : null;
      const authorName = (
        prof?.display_name ??
        m.author?.global_name ??
        m.author?.username ??
        'Discordメンバー'
      ).slice(0, 80);

      const { data: inserted } = await admin
        .from('live_comments')
        .insert({
          comment_type: 'chat',
          source: 'discord',
          user_id: prof?.user_id ?? null,
          discord_message_id: m.id!,
          author_discord_id: dId,
          author_name: authorName,
          author_avatar_url: prof?.avatar_url ?? fallbackAvatar,
          author_live_level: lp?.live_level ?? 1,
          body_text: m.content!.trim().slice(0, 300),
          style_snapshot: lp?.comment_style ?? {},
          meta: prof?.equipped_cosmetics ? { cosmetics: prof.equipped_cosmetics } : {},
        })
        .select('*')
        .maybeSingle();

      if (inserted) {
        await broadcastToObsOverlayIfActive(admin, 'comment', { comment: inserted });
      }
    }
  } catch {
    // ignore
  }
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

  const admin = createAdminClient();
  const urlObj = new URL(req.url);

  // =========================================================================
  // 例外エンドポイント: OBS透過オーバーレイ用 閲覧専用トークン認証フィード（ログイン不要）
  // =========================================================================
  if (req.method === 'GET' && urlObj.searchParams.get('action') === 'overlay_feed') {
    const rawToken = (urlObj.searchParams.get('token') ?? '').trim().toLowerCase();
    if (!OVERLAY_TOKEN_RE.test(rawToken)) {
      return jsonResponse({ error: 'OVERLAY_TOKEN_INVALID' }, 403, cors);
    }

    const candidateHash = await sha256Hex(rawToken);
    let broadcastChannelKey = '';
    let tokenOwnerUserId: string | null = null;

    // 1. メンバー別 OBS 読み取り専用トークンを優先照合
    const { data: memberTok, error: memberTokErr } = await admin
      .from('live_member_overlay_tokens')
      .select('user_id, token_sha256, broadcast_channel_key, is_active')
      .eq('token_sha256', candidateHash)
      .eq('is_active', true)
      .maybeSingle<{
        user_id: string;
        token_sha256: string;
        broadcast_channel_key: string;
        is_active: boolean;
      }>();

    if (
      !memberTokErr &&
      memberTok?.is_active &&
      memberTok.token_sha256 &&
      constantTimeEqualHex(candidateHash, memberTok.token_sha256)
    ) {
      broadcastChannelKey = memberTok.broadcast_channel_key;
      tokenOwnerUserId = memberTok.user_id;
    } else {
      // 2. 後方互換: 既存のシングルトン live_overlay_tokens (id=1) にフォールバック
      const { data: legacyRow } = await admin
        .from('live_overlay_tokens')
        .select('token_sha256, broadcast_channel_key, is_active')
        .eq('id', 1)
        .maybeSingle<{
          token_sha256: string;
          broadcast_channel_key: string;
          is_active: boolean;
        }>();

      if (!legacyRow || !legacyRow.is_active || !legacyRow.token_sha256) {
        return jsonResponse({ error: 'OVERLAY_TOKEN_REVOKED' }, 403, cors);
      }

      if (!constantTimeEqualHex(candidateHash, legacyRow.token_sha256)) {
        return jsonResponse({ error: 'OVERLAY_TOKEN_INVALID' }, 403, cors);
      }
      broadcastChannelKey = legacyRow.broadcast_channel_key;
    }

    const afterId = Math.max(0, Number(urlObj.searchParams.get('after_id') ?? 0) || 0);

    const [statusRes, settingsRes, commentsRes, ownerConfigRes] = await Promise.all([
      admin.from('live_status').select('*').eq('id', 1).maybeSingle<LiveStatusDbRow>(),
      admin
        .from('live_settings')
        .select('comment_channel_id, watched_stage_channel_ids')
        .eq('id', 1)
        .maybeSingle(),
      afterId > 0
        ? admin
            .from('live_comments')
            .select(
              'id, comment_type, source, author_name, author_live_level, body_text, style_snapshot, meta, created_at',
            )
            .gt('id', afterId)
            .order('id', { ascending: true })
            .limit(40)
        : admin
            .from('live_comments')
            .select(
              'id, comment_type, source, author_name, author_live_level, body_text, style_snapshot, meta, created_at',
            )
            .order('id', { ascending: false })
            .limit(25),
      tokenOwnerUserId
        ? admin
            .from('live_streamer_configs')
            .select('default_game_aspect')
            .eq('user_id', tokenOwnerUserId)
            .maybeSingle<{ default_game_aspect: string }>()
        : Promise.resolve({ data: null, error: null }),
    ]);

    if (settingsRes.data) {
      await syncDiscordChannelMessagesRestFallback(
        admin,
        String(settingsRes.data.comment_channel_id ?? ''),
        (settingsRes.data.watched_stage_channel_ids ?? []) as string[],
        statusRes.data?.last_discord_sync_at ?? null,
      );
    }

    const rawComments = (commentsRes.data ?? []) as Array<Record<string, unknown>>;
    const orderedComments = afterId > 0 ? rawComments : rawComments.reverse();
    const stData = statusRes.data;
    const isOwnerLive =
      Boolean(stData?.is_live) &&
      (!tokenOwnerUserId || stData?.active_streamer_user_id === tokenOwnerUserId);
    const resolvedAspect = isOwnerLive
      ? stData?.game_aspect === '16:9'
        ? '16:9'
        : '16:10'
      : ownerConfigRes.data?.default_game_aspect === '16:9'
        ? '16:9'
        : stData?.game_aspect === '16:9'
          ? '16:9'
          : '16:10';

    return jsonResponse(
      {
        status: {
          is_live: Boolean(stData?.is_live),
          active_channel_name: stData?.active_channel_name ?? '',
          active_channel_type: stData?.active_channel_type ?? '',
          stream_title: stData?.stream_title ?? '',
          streamer_names: stData?.streamer_names ?? [],
          game_aspect: resolvedAspect,
        },
        broadcast_channel_key: broadcastChannelKey,
        comments: orderedComments,
      },
      200,
      cors,
    );
  }

  // =========================================================================
  // 以降すべての操作は Discord サーバーメンバー認証必須（Fail-Closed）
  // =========================================================================
  try {
    const member = await requireActiveMember(req, admin);
    if ('error' in member) {
      return jsonResponse({ error: member.error }, member.status, cors);
    }

    if (req.method === 'GET') {
      const includeChannels = urlObj.searchParams.get('include_channels') === '1';

      const [settingsRes, statusRes, myLiveRes, overlayRes, myMemberTokenRes, myConfigRes] =
        await Promise.all([
          admin.from('live_settings').select('*').eq('id', 1).maybeSingle(),
          admin.from('live_status').select('*').eq('id', 1).maybeSingle<LiveStatusDbRow>(),
          admin
            .from('live_profiles')
            .select('*')
            .eq('user_id', member.profile.user_id)
            .maybeSingle(),
          admin
            .from('live_overlay_tokens')
            .select('is_active, issued_at, revoked_at')
            .eq('id', 1)
            .maybeSingle(),
          admin
            .from('live_member_overlay_tokens')
            .select('is_active, issued_at, revoked_at')
            .eq('user_id', member.profile.user_id)
            .maybeSingle(),
          admin
            .from('live_streamer_configs')
            .select('default_game_aspect, obsws_url, obsws_password, obsws_mic_name, hide_labels')
            .eq('user_id', member.profile.user_id)
            .maybeSingle(),
        ]);

      await syncDiscordChannelMessagesRestFallback(
        admin,
        String(settingsRes.data?.comment_channel_id ?? ''),
        (settingsRes.data?.watched_stage_channel_ids ?? []) as string[],
        statusRes.data?.last_discord_sync_at ?? null,
      );

      const { data: recentDesc } = await admin
        .from('live_comments')
        .select('*')
        .order('id', { ascending: false })
        .limit(80);

      const discordChannels = includeChannels ? await fetchDiscordGuildChannels() : null;

      const nowMs = Date.now();
      const jstDate = new Date(nowMs + 9 * 3600 * 1000).toISOString().slice(0, 10);
      const lp = myLiveRes.data;
      const lastXpMs = lp?.last_xp_granted_at ? Date.parse(String(lp.last_xp_granted_at)) : 0;
      const xpCooldownRem =
        lastXpMs && nowMs - lastXpMs < LIVE_CONFIG.xpCooldownSeconds * 1000
          ? Math.ceil((LIVE_CONFIG.xpCooldownSeconds * 1000 - (nowMs - lastXpMs)) / 1000)
          : 0;

      const statusRow = statusRes.data;
      const isActiveStreamer = isMemberActiveStreamer(
        statusRow,
        member.profile.user_id,
        member.profile.discord_id,
      );
      const isDiscordStreamingSelf =
        isActiveStreamer &&
        (statusRow?.active_channel_type === 'voice' || statusRow?.active_channel_type === 'stage');
      const occupiedByOther = isStreamOccupiedByOther(
        statusRow,
        member.profile.user_id,
        member.profile.discord_id,
      );

      const cfgRow = myConfigRes.error ? null : myConfigRes.data;
      const myTokRow = myMemberTokenRes.error ? null : myMemberTokenRes.data;

      return jsonResponse(
        {
          me: {
            user_id: member.profile.user_id,
            display_name: member.profile.display_name,
            avatar_url: member.profile.avatar_url,
            logboard_level: member.profile.level,
            equipped_cosmetics: member.profile.equipped_cosmetics ?? {},
            can_manage_live: canManageLiveSettings(member.profile.discord_id),
            is_active_streamer: isActiveStreamer,
            is_discord_streaming_self: isDiscordStreamingSelf,
            can_enter_studio: !occupiedByOther,
            live_level: lp?.live_level ?? 1,
            live_xp: lp?.live_xp ?? 0,
            total_comments: lp?.total_comments ?? 0,
            daily_xp_earned: lp?.daily_xp_date_jst === jstDate ? (lp?.daily_xp_earned ?? 0) : 0,
            daily_xp_limit: LIVE_CONFIG.dailyXpLimit,
            xp_cooldown_remaining: xpCooldownRem,
            comment_style: lp?.comment_style ?? {
              nameColorId: 'default',
              frameId: 'standard',
              badgeId: 'seedling',
            },
          },
          settings: {
            watched_voice_channel_ids: settingsRes.data?.watched_voice_channel_ids ?? [],
            watched_stage_channel_ids: settingsRes.data?.watched_stage_channel_ids ?? [],
            comment_channel_id: settingsRes.data?.comment_channel_id ?? '',
          },
          status: normalizeStatusResponse(statusRow, nowMs),
          overlay_token_status: {
            is_active: Boolean(overlayRes.data?.is_active),
            issued_at: overlayRes.data?.issued_at ?? null,
          },
          my_overlay_token_status: {
            is_active: Boolean(myTokRow?.is_active),
            issued_at: myTokRow?.issued_at ?? null,
          },
          my_streamer_config: {
            default_game_aspect: cfgRow?.default_game_aspect === '16:9' ? '16:9' : '16:10',
            obsws_url: cfgRow?.obsws_url ?? '',
            obsws_password: cfgRow?.obsws_password ?? '',
            obsws_mic_name: cfgRow?.obsws_mic_name ?? '',
            hide_labels: Boolean(cfgRow?.hide_labels),
          },
          discord_channels: discordChannels,
          comments: ((recentDesc ?? []) as unknown[]).reverse(),
        },
        200,
        cors,
      );
    }

    if (req.method !== 'POST') {
      return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405, cors);
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action ?? '');

    // 1. コメント送信（双方向Discord転送＋配信中XP付与＋OBSブロードキャスト）
    if (action === 'post_comment') {
      const text = String(body.body_text ?? '').trim();
      const len = countGraphemes(text);
      if (len === 0 || len > LIVE_CONFIG.maxCommentChars) {
        return jsonResponse({ error: 'INVALID_COMMENT_LENGTH' }, 400, cors);
      }

      const { data: rpcRes, error: rpcErr } = await admin.rpc('submit_live_comment_atomic', {
        p_user_id: member.profile.user_id,
        p_body_text: text,
        p_comment_cooldown_sec: LIVE_CONFIG.commentCooldownSeconds,
        p_xp_cooldown_sec: LIVE_CONFIG.xpCooldownSeconds,
        p_base_xp: LIVE_CONFIG.xpPerLiveComment,
        p_first_bonus_xp: LIVE_CONFIG.dailyFirstCommentBonusXp,
        p_daily_xp_limit: LIVE_CONFIG.dailyXpLimit,
      });

      if (rpcErr || !rpcRes) {
        const msg = rpcErr?.message ?? '';
        if (msg.includes('COMMENT_RATE_LIMITED:')) {
          const sec = Number(msg.split('COMMENT_RATE_LIMITED:')[1]) || 3;
          return jsonResponse({ error: 'COMMENT_RATE_LIMITED', remaining_seconds: sec }, 429, cors);
        }
        console.error('submit_live_comment_atomic error:', rpcErr);
        return jsonResponse({ error: 'COMMENT_SUBMIT_FAILED' }, 500, cors);
      }

      const resultObj = rpcRes as {
        comment: Record<string, unknown>;
        rewards: Record<string, unknown>;
      };

      // Discord 指定テキストチャンネルへ転送（allowed_mentions 空固定でメンション悪用防止、返却 message.id を記録してBot二重取得を防止）
      const botToken = (Deno.env.get('DISCORD_BOT_TOKEN') ?? '').trim();
      const { data: settings } = await admin
        .from('live_settings')
        .select('comment_channel_id')
        .eq('id', 1)
        .maybeSingle<{ comment_channel_id: string }>();

      const targetChannelId = (settings?.comment_channel_id ?? '').trim();
      let forwardedToDiscord = false;

      if (botToken && DISCORD_SNOWFLAKE_RE.test(targetChannelId)) {
        try {
          const dRes = await fetch(
            `https://discord.com/api/v10/channels/${encodeURIComponent(targetChannelId)}/messages`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bot ${botToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                content: `📡 **[梨Live] ${member.profile.display_name}**: ${text}`,
                allowed_mentions: { parse: [] },
              }),
            },
          );
          if (dRes.ok) {
            const dMsg = (await dRes.json()) as { id?: string };
            if (dMsg.id && resultObj.comment?.id) {
              forwardedToDiscord = true;
              await admin
                .from('live_comments')
                .update({ discord_message_id: dMsg.id })
                .eq('id', resultObj.comment.id);
              resultObj.comment.discord_message_id = dMsg.id;
            }
          }
        } catch (fwdErr) {
          console.warn('Discord comment forward skipped:', fwdErr);
        }
      }

      await broadcastToObsOverlayIfActive(admin, 'comment', { comment: resultObj.comment });

      // Liveレベルアップ時に自動挿入された celebration 通知もOBSへリアルタイム送出
      if (resultObj.rewards?.leveled_up === true && resultObj.comment?.id) {
        const { data: celebRow } = await admin
          .from('live_comments')
          .select('*')
          .eq('comment_type', 'celebration')
          .eq('user_id', member.profile.user_id)
          .gt('id', Number(resultObj.comment.id))
          .order('id', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (celebRow) {
          await broadcastToObsOverlayIfActive(admin, 'comment', { comment: celebRow });
        }
      }

      return jsonResponse(
        {
          comment: resultObj.comment,
          rewards: resultObj.rewards,
          forwarded_to_discord: forwardedToDiscord,
        },
        201,
        cors,
      );
    }

    // 2. コメント表示スタイルカスタマイズ保存（非配信時でも変更可能・解放レベル検証）
    if (action === 'update_style') {
      const nameColorId = String(body.name_color_id ?? 'default');
      const frameId = String(body.frame_id ?? 'standard');
      const badgeId = String(body.badge_id ?? 'none');

      const { data: lp } = await admin
        .from('live_profiles')
        .select('live_level')
        .eq('user_id', member.profile.user_id)
        .maybeSingle<{ live_level: number }>();

      const myLiveLv = lp?.live_level ?? 1;

      const colorOpt = LIVE_CONFIG.nameColors.find((c) => c.id === nameColorId);
      const frameOpt = LIVE_CONFIG.frames.find((f) => f.id === frameId);
      const badgeOpt = LIVE_CONFIG.badges.find((b) => b.id === badgeId);

      if (!colorOpt || !frameOpt || !badgeOpt) {
        return jsonResponse({ error: 'INVALID_STYLE_OPTION' }, 400, cors);
      }
      if (
        myLiveLv < colorOpt.requiredLevel ||
        myLiveLv < frameOpt.requiredLevel ||
        myLiveLv < badgeOpt.requiredLevel
      ) {
        return jsonResponse({ error: 'STYLE_LOCKED' }, 403, cors);
      }

      const nextStyle = { nameColorId, frameId, badgeId };
      await admin.from('live_profiles').upsert(
        {
          user_id: member.profile.user_id,
          comment_style: nextStyle,
        },
        { onConflict: 'user_id' },
      );

      return jsonResponse({ comment_style: nextStyle }, 200, cors);
    }

    // 3. 監視対象ボイス・ステージチャンネル＆コメント連携テキストチャンネル設定保存
    if (action === 'update_settings') {
      if (!canManageLiveSettings(member.profile.discord_id)) {
        return jsonResponse({ error: 'LIVE_ADMIN_REQUIRED' }, 403, cors);
      }
      const rawVoice = Array.isArray(body.watched_voice_channel_ids)
        ? body.watched_voice_channel_ids
        : [];
      const rawStage = Array.isArray(body.watched_stage_channel_ids)
        ? body.watched_stage_channel_ids
        : [];
      const rawComment = String(body.comment_channel_id ?? '').trim();

      const cleanVoice = Array.from(
        new Set(
          rawVoice
            .map((v) => String(v).trim())
            .filter((v) => DISCORD_SNOWFLAKE_RE.test(v)),
        ),
      ).slice(0, 25);

      const cleanStage = Array.from(
        new Set(
          rawStage
            .map((v) => String(v).trim())
            .filter((v) => DISCORD_SNOWFLAKE_RE.test(v)),
        ),
      ).slice(0, 25);

      if (rawComment !== '' && !DISCORD_SNOWFLAKE_RE.test(rawComment)) {
        return jsonResponse({ error: 'INVALID_CHANNEL_ID' }, 400, cors);
      }

      // Botトークン設定済み環境では、指定された全チャンネルIDが対象ギルド内に実在する正しい種別のチャンネルか検証
      const catalog = await fetchDiscordGuildChannels();
      if (catalog.bot_configured) {
        const validVoice = new Set(catalog.voice_channels.map((c) => c.id));
        const validStage = new Set(catalog.stage_channels.map((c) => c.id));
        const validText = new Set(catalog.text_channels.map((c) => c.id));
        if (
          cleanVoice.some((id) => !validVoice.has(id)) ||
          cleanStage.some((id) => !validStage.has(id)) ||
          (rawComment !== '' && !validText.has(rawComment))
        ) {
          return jsonResponse({ error: 'CHANNEL_NOT_IN_GUILD' }, 400, cors);
        }
      }

      const { data: updated, error: upErr } = await admin
        .from('live_settings')
        .update({
          watched_voice_channel_ids: cleanVoice,
          watched_stage_channel_ids: cleanStage,
          comment_channel_id: rawComment,
          updated_by: member.profile.user_id,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1)
        .select('*')
        .single();

      if (upErr) {
        return jsonResponse({ error: 'SETTINGS_UPDATE_FAILED' }, 500, cors);
      }

      return jsonResponse({ settings: updated }, 200, cors);
    }

    // 4. 配信中ステータスの手動切替補助（後方互換・配信者排他ロック適用）
    if (action === 'set_manual_live') {
      if (!canManageLiveSettings(member.profile.discord_id)) {
        return jsonResponse({ error: 'LIVE_ADMIN_REQUIRED' }, 403, cors);
      }
      const isLive = Boolean(body.is_live);
      const streamTitle = String(body.stream_title ?? '').trim().slice(0, 100);

      if (isLive) {
        const { data: claimed, error: claimErr } = await admin.rpc('claim_live_stream_session', {
          p_user_id: member.profile.user_id,
          p_stream_title: streamTitle,
          p_game_aspect: null,
        });
        if (claimErr) {
          const msg = claimErr.message ?? '';
          if (msg.includes('STREAM_OCCUPIED:')) {
            const who = msg.split('STREAM_OCCUPIED:')[1] || '他のメンバー';
            return jsonResponse({ error: 'STREAM_OCCUPIED', streamer_name: who }, 409, cors);
          }
          return jsonResponse({ error: 'STREAM_START_FAILED' }, 500, cors);
        }
        const nextStatus = normalizeStatusResponse(claimed as LiveStatusDbRow);
        await broadcastToObsOverlayIfActive(admin, 'status', { status: nextStatus });
        return jsonResponse({ status: nextStatus }, 200, cors);
      } else {
        const { data: released, error: relErr } = await admin.rpc('release_live_stream_session', {
          p_user_id: member.profile.user_id,
        });
        if (relErr) {
          if ((relErr.message ?? '').includes('NOT_ACTIVE_STREAMER')) {
            return jsonResponse({ error: 'NOT_ACTIVE_STREAMER' }, 403, cors);
          }
          return jsonResponse({ error: 'STREAM_END_FAILED' }, 500, cors);
        }
        const nextStatus = normalizeStatusResponse(released as LiveStatusDbRow);
        await broadcastToObsOverlayIfActive(admin, 'status', { status: nextStatus });
        return jsonResponse({ status: nextStatus }, 200, cors);
      }
    }

    // 4b. 配信セッション開始（認証済みサーバーメンバー誰でも「自分が配信するとき」に利用可・排他ロック付き）
    if (action === 'start_stream_session') {
      const streamTitle = String(body.stream_title ?? '').trim().slice(0, 100);
      const reqAspect = String(body.game_aspect ?? '').trim();

      let initialAspect: string | null = VALID_GAME_ASPECTS.has(reqAspect) ? reqAspect : null;
      if (!initialAspect) {
        const { data: myCfg } = await admin
          .from('live_streamer_configs')
          .select('default_game_aspect')
          .eq('user_id', member.profile.user_id)
          .maybeSingle<{ default_game_aspect: string }>();
        if (myCfg?.default_game_aspect && VALID_GAME_ASPECTS.has(myCfg.default_game_aspect)) {
          initialAspect = myCfg.default_game_aspect;
        }
      }

      const { data: claimed, error: claimErr } = await admin.rpc('claim_live_stream_session', {
        p_user_id: member.profile.user_id,
        p_stream_title: streamTitle,
        p_game_aspect: initialAspect,
      });

      if (claimErr || !claimed) {
        const msg = claimErr?.message ?? '';
        if (msg.includes('STREAM_OCCUPIED:')) {
          const who = msg.split('STREAM_OCCUPIED:')[1] || '他のメンバー';
          return jsonResponse({ error: 'STREAM_OCCUPIED', streamer_name: who }, 409, cors);
        }
        console.error('claim_live_stream_session error:', claimErr);
        return jsonResponse({ error: 'STREAM_START_FAILED' }, 500, cors);
      }

      const nextStatus = normalizeStatusResponse(claimed as LiveStatusDbRow);
      await broadcastToObsOverlayIfActive(admin, 'status', { status: nextStatus });
      return jsonResponse({ status: nextStatus }, 200, cors);
    }

    // 4c. 配信セッション終了（配信者本人のみ許可）
    if (action === 'end_stream_session') {
      const { data: released, error: relErr } = await admin.rpc('release_live_stream_session', {
        p_user_id: member.profile.user_id,
      });

      if (relErr || !released) {
        const msg = relErr?.message ?? '';
        if (msg.includes('NOT_ACTIVE_STREAMER')) {
          return jsonResponse({ error: 'NOT_ACTIVE_STREAMER' }, 403, cors);
        }
        console.error('release_live_stream_session error:', relErr);
        return jsonResponse({ error: 'STREAM_END_FAILED' }, 500, cors);
      }

      const nextStatus = normalizeStatusResponse(released as LiveStatusDbRow);
      await broadcastToObsOverlayIfActive(admin, 'status', { status: nextStatus });
      return jsonResponse({ status: nextStatus }, 200, cors);
    }

    // 4d. 配信タイトル更新（配信中の本人のみ許可）
    if (action === 'update_stream_title') {
      const { data: curStatus } = await admin
        .from('live_status')
        .select('*')
        .eq('id', 1)
        .maybeSingle<LiveStatusDbRow>();

      if (!isMemberActiveStreamer(curStatus, member.profile.user_id, member.profile.discord_id)) {
        return jsonResponse({ error: 'NOT_ACTIVE_STREAMER' }, 403, cors);
      }

      const nextTitle =
        String(body.stream_title ?? '').trim().slice(0, 100) ||
        `${member.profile.display_name}さんの配信`;

      const { data: updated, error: upErr } = await admin
        .from('live_status')
        .update({
          stream_title: nextTitle,
          active_streamer_user_id: member.profile.user_id,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1)
        .select('*')
        .single();

      if (upErr || !updated) {
        return jsonResponse({ error: 'TITLE_UPDATE_FAILED' }, 500, cors);
      }

      const nextStatus = normalizeStatusResponse(updated as LiveStatusDbRow);
      await broadcastToObsOverlayIfActive(admin, 'status', { status: nextStatus });
      return jsonResponse({ status: nextStatus }, 200, cors);
    }

    // 4e. ゲーム画面比率 遠隔切替（16:10 ⇔ 16:9・配信中の本人のみ許可・本人OBSへ即時同期）
    if (action === 'set_game_aspect') {
      const rawAspect = String(body.game_aspect ?? '').trim();
      const aspect = rawAspect === '16x9' ? '16:9' : rawAspect === '16x10' ? '16:10' : rawAspect;
      if (!VALID_GAME_ASPECTS.has(aspect)) {
        return jsonResponse({ error: 'INVALID_GAME_ASPECT' }, 400, cors);
      }

      const { data: curStatus } = await admin
        .from('live_status')
        .select('*')
        .eq('id', 1)
        .maybeSingle<LiveStatusDbRow>();

      if (isStreamOccupiedByOther(curStatus, member.profile.user_id, member.profile.discord_id)) {
        return jsonResponse(
          { error: 'STREAM_OCCUPIED', streamer_name: curStatus?.streamer_names?.[0] ?? '他のメンバー' },
          403,
          cors,
        );
      }
      if (!isMemberActiveStreamer(curStatus, member.profile.user_id, member.profile.discord_id)) {
        return jsonResponse({ error: 'STREAM_NOT_ACTIVE' }, 403, cors);
      }

      const { data: updated, error: upErr } = await admin
        .from('live_status')
        .update({
          game_aspect: aspect,
          active_streamer_user_id: member.profile.user_id,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1)
        .select('*')
        .single();

      if (upErr || !updated) {
        return jsonResponse({ error: 'ASPECT_UPDATE_FAILED' }, 500, cors);
      }

      const nextStatus = normalizeStatusResponse(updated as LiveStatusDbRow);
      const delivered = await broadcastToMemberObsOverlay(
        admin,
        member.profile.user_id,
        'aspect',
        { aspect, immediate: false },
      );

      return jsonResponse({ status: nextStatus, delivered }, 200, cors);
    }

    // 4f. 配信者ごとの OBS URL オプション設定保存（本人のみ・他人配信中はブロック）
    if (action === 'update_streamer_config') {
      const { data: curStatus } = await admin
        .from('live_status')
        .select('*')
        .eq('id', 1)
        .maybeSingle<LiveStatusDbRow>();

      if (isStreamOccupiedByOther(curStatus, member.profile.user_id, member.profile.discord_id)) {
        return jsonResponse(
          { error: 'STREAM_OCCUPIED', streamer_name: curStatus?.streamer_names?.[0] ?? '他のメンバー' },
          403,
          cors,
        );
      }

      const defaultAspect = String(body.default_game_aspect ?? '16:10') === '16:9' ? '16:9' : '16:10';
      const obswsUrl = String(body.obsws_url ?? '').trim().slice(0, 200);
      const obswsPassword = String(body.obsws_password ?? '').slice(0, 128);
      const obswsMicName = String(body.obsws_mic_name ?? '').trim().slice(0, 100);
      const hideLabels = Boolean(body.hide_labels);

      if (obswsUrl !== '' && !/^wss?:\/\/[^\s]+$/i.test(obswsUrl)) {
        return jsonResponse({ error: 'INVALID_OBSWS_URL' }, 400, cors);
      }

      const { error: cfgErr } = await admin.from('live_streamer_configs').upsert(
        {
          user_id: member.profile.user_id,
          default_game_aspect: defaultAspect,
          obsws_url: obswsUrl,
          obsws_password: obswsPassword,
          obsws_mic_name: obswsMicName,
          hide_labels: hideLabels,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' },
      );

      if (cfgErr) {
        console.error('update_streamer_config error:', cfgErr);
        return jsonResponse({ error: 'CONFIG_UPDATE_FAILED' }, 500, cors);
      }

      return jsonResponse(
        {
          config: {
            default_game_aspect: defaultAspect,
            obsws_url: obswsUrl,
            obsws_password: obswsPassword,
            obsws_mic_name: obswsMicName,
            hide_labels: hideLabels,
          },
        },
        200,
        cors,
      );
    }

    // 4g. 配信者専用 OBS 読み取り専用トークン発行・再発行（本人のみ・他人配信中はブロック）
    if (action === 'issue_member_overlay_token') {
      const { data: curStatus } = await admin
        .from('live_status')
        .select('*')
        .eq('id', 1)
        .maybeSingle<LiveStatusDbRow>();

      if (isStreamOccupiedByOther(curStatus, member.profile.user_id, member.profile.discord_id)) {
        return jsonResponse(
          { error: 'STREAM_OCCUPIED', streamer_name: curStatus?.streamer_names?.[0] ?? '他のメンバー' },
          403,
          cors,
        );
      }

      const rawToken = generateSecureHexToken32Bytes();
      const tokenHash = await sha256Hex(rawToken);
      const channelKey = (await sha256Hex(`obs-member:${member.profile.user_id}:${rawToken}`)).slice(0, 32);
      const nowIso = new Date().toISOString();

      await broadcastToMemberObsOverlay(admin, member.profile.user_id, 'revoked', {});

      const { error: tokErr } = await admin.from('live_member_overlay_tokens').upsert(
        {
          user_id: member.profile.user_id,
          token_sha256: tokenHash,
          broadcast_channel_key: channelKey,
          is_active: true,
          issued_at: nowIso,
          revoked_at: null,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' },
      );

      if (tokErr) {
        console.error('issue_member_overlay_token error:', tokErr);
        return jsonResponse({ error: 'TOKEN_ISSUE_FAILED' }, 500, cors);
      }

      return jsonResponse(
        {
          token: rawToken,
          issued_at: nowIso,
          is_active: true,
        },
        200,
        cors,
      );
    }

    // 4h. 配信者専用 OBS 読み取り専用トークン無効化（本人のみ・他人配信中はブロック）
    if (action === 'revoke_member_overlay_token') {
      const { data: curStatus } = await admin
        .from('live_status')
        .select('*')
        .eq('id', 1)
        .maybeSingle<LiveStatusDbRow>();

      if (isStreamOccupiedByOther(curStatus, member.profile.user_id, member.profile.discord_id)) {
        return jsonResponse(
          { error: 'STREAM_OCCUPIED', streamer_name: curStatus?.streamer_names?.[0] ?? '他のメンバー' },
          403,
          cors,
        );
      }

      await broadcastToMemberObsOverlay(admin, member.profile.user_id, 'revoked', {});
      const nowIso = new Date().toISOString();

      await admin
        .from('live_member_overlay_tokens')
        .update({
          token_sha256: '',
          broadcast_channel_key: '',
          is_active: false,
          revoked_at: nowIso,
          updated_at: nowIso,
        })
        .eq('user_id', member.profile.user_id);

      return jsonResponse({ is_active: false, revoked_at: nowIso }, 200, cors);
    }

    // 4i. 配信前テストコメント送信（本番DB・XP・レベルへ一切保存せず本人OBSチャンネルへ直接送信）
    if (action === 'send_test_overlay_comment') {
      const { data: curStatus } = await admin
        .from('live_status')
        .select('*')
        .eq('id', 1)
        .maybeSingle<LiveStatusDbRow>();

      if (isStreamOccupiedByOther(curStatus, member.profile.user_id, member.profile.discord_id)) {
        return jsonResponse(
          { error: 'STREAM_OCCUPIED', streamer_name: curStatus?.streamer_names?.[0] ?? '他のメンバー' },
          403,
          cors,
        );
      }
      if (!isMemberActiveStreamer(curStatus, member.profile.user_id, member.profile.discord_id)) {
        return jsonResponse({ error: 'STREAM_NOT_ACTIVE' }, 403, cors);
      }

      const preset = String(body.preset ?? 'normal');
      const { data: lp } = await admin
        .from('live_profiles')
        .select('live_level, comment_style')
        .eq('user_id', member.profile.user_id)
        .maybeSingle<{ live_level: number; comment_style: Record<string, string> }>();

      const myLv = lp?.live_level ?? 1;
      const myStyle = lp?.comment_style ?? {
        nameColorId: 'nashi_green',
        frameId: 'mint_card',
        badgeId: 'pear_fan',
      };
      const testId = -Date.now();
      const nowIso = new Date().toISOString();

      let testComment: Record<string, unknown>;
      if (preset === 'long') {
        testComment = {
          id: testId,
          comment_type: 'chat',
          source: 'web',
          author_name: `${member.profile.display_name}（テスト）`,
          author_live_level: myLv,
          body_text:
            '【長文テスト】3〜5行以上の長文コメントが途中で省略されずにロール紙へ全文印字され、上端へ押し出されたタイミングで真鍮ロータリーカッターが51px単位で裁断して天井コンベアからボイラー炉へ搬送される動作を確認しています！蒸気圧が上がって歯車が加速すれば成功です🍐✨',
          style_snapshot: myStyle,
          meta: { test: true },
          created_at: nowIso,
        };
      } else if (preset === 'levelup') {
        testComment = {
          id: testId,
          comment_type: 'celebration',
          source: 'system',
          author_name: member.profile.display_name,
          author_live_level: myLv + 1,
          body_text: `🎉 【テスト通知】${member.profile.display_name}さんが 梨Live Lv.${myLv + 1} にレベルアップしました！`,
          style_snapshot: myStyle,
          meta: { event: 'live_level_up', new_level: myLv + 1, test: true },
          created_at: nowIso,
        };
      } else if (preset === 'record') {
        testComment = {
          id: testId,
          comment_type: 'celebration',
          source: 'system',
          author_name: member.profile.display_name,
          author_live_level: myLv,
          body_text: `🏆 【テスト通知】${member.profile.display_name}さんが自己ベスト新記録を達成しました！`,
          style_snapshot: myStyle,
          meta: { event: 'arcade_new_best', test: true },
          created_at: nowIso,
        };
      } else {
        testComment = {
          id: testId,
          comment_type: 'chat',
          source: 'web',
          author_name: `${member.profile.display_name}（テスト）`,
          author_live_level: myLv,
          body_text: 'OBSオーバーレイ接続テスト！コメント装飾と紙送りが正常に動いています🍐',
          style_snapshot: myStyle,
          meta: { test: true },
          created_at: nowIso,
        };
      }

      const delivered = await broadcastToMemberObsOverlay(
        admin,
        member.profile.user_id,
        'test_comment',
        { comment: testComment },
      );

      if (!delivered) {
        return jsonResponse({ error: 'OVERLAY_TOKEN_NOT_ACTIVE' }, 400, cors);
      }

      return jsonResponse({ sent: true, preset }, 200, cors);
    }

    // 5. OBS透過オーバーレイ用トークン発行・再発行（256bit暗号学的乱数・DBにはSHA-256ハッシュのみ保存）
    if (action === 'issue_overlay_token') {
      if (!canManageLiveSettings(member.profile.discord_id)) {
        return jsonResponse({ error: 'LIVE_ADMIN_REQUIRED' }, 403, cors);
      }
      const rawToken = generateSecureHexToken32Bytes();
      const tokenHash = await sha256Hex(rawToken);
      const channelKey = (await sha256Hex(`obs-channel:${rawToken}`)).slice(0, 32);
      const nowIso = new Date().toISOString();

      // 旧チャンネルを購読中のOBSソースがあれば無効化通知を送出
      await broadcastToObsOverlayIfActive(admin, 'revoked', {});

      const { error: tokErr } = await admin.from('live_overlay_tokens').upsert(
        {
          id: 1,
          token_sha256: tokenHash,
          broadcast_channel_key: channelKey,
          is_active: true,
          issued_by: member.profile.user_id,
          issued_at: nowIso,
          revoked_at: null,
          updated_at: nowIso,
        },
        { onConflict: 'id' },
      );

      if (tokErr) {
        return jsonResponse({ error: 'TOKEN_ISSUE_FAILED' }, 500, cors);
      }

      return jsonResponse(
        {
          token: rawToken,
          issued_at: nowIso,
          is_active: true,
        },
        200,
        cors,
      );
    }

    // 6. OBS透過オーバーレイ用トークンの即時無効化
    if (action === 'revoke_overlay_token') {
      if (!canManageLiveSettings(member.profile.discord_id)) {
        return jsonResponse({ error: 'LIVE_ADMIN_REQUIRED' }, 403, cors);
      }
      await broadcastToObsOverlayIfActive(admin, 'revoked', {});
      const nowIso = new Date().toISOString();

      await admin
        .from('live_overlay_tokens')
        .update({
          token_sha256: '',
          broadcast_channel_key: '',
          is_active: false,
          revoked_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', 1);

      return jsonResponse({ is_active: false, revoked_at: nowIso }, 200, cors);
    }

    return jsonResponse({ error: 'UNKNOWN_ACTION' }, 400, cors);
  } catch (err) {
    console.error('nashi-live unexpected error:', err);
    return jsonResponse({ error: 'INTERNAL_ERROR' }, 500, cors);
  }
});
