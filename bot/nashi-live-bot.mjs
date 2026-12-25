// bot/nashi-live-bot.mjs
// 梨Live Discord Gateway v10 軽量常駐Bot（Node 22+ 標準 WebSocket / fetch 使用・追加外部依存ゼロ）
// ・最小権限の原則: GUILDS | GUILD_VOICE_STATES | GUILD_MESSAGES | MESSAGE_CONTENT のみ購読
// ・Go Live (VOICE_STATE_UPDATE self_stream) および ステージチャンネル (STAGE_INSTANCE_* + スピーカー状態) の両方に対応
// ・指定テキストチャンネルのコメントをリアルタイムで梨Liveへ反映（Bot自身・Webhook・重複IDを完全除外し無限ループを防止）

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const DISCORD_BOT_TOKEN = (process.env.DISCORD_BOT_TOKEN || '').trim();
const DISCORD_GUILD_ID = (process.env.DISCORD_GUILD_ID || '').trim();

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !DISCORD_BOT_TOKEN || !DISCORD_GUILD_ID) {
  console.error(
    '[nashi-live-bot] 必須環境変数（SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DISCORD_BOT_TOKEN, DISCORD_GUILD_ID）を設定してください。',
  );
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// Intents: GUILDS (1<<0) | GUILD_VOICE_STATES (1<<7) | GUILD_MESSAGES (1<<9) | MESSAGE_CONTENT (1<<15)
const INTENTS = (1 << 0) | (1 << 7) | (1 << 9) | (1 << 15);

let botUserId = '';
let watchedVoiceIds = new Set();
let watchedStageIds = new Set();
let commentChannelId = '';

// 現在のギルド内状態メモリ
const channelMeta = new Map(); // channelId -> { name, type }
const activeGoLiveStreams = new Map(); // `${channelId}:${userId}` -> { channelId, userId, displayName }
const activeStageInstances = new Map(); // channelId -> { topic }
const activeStageSpeakers = new Map(); // `${channelId}:${userId}` -> { channelId, userId, displayName }

async function reloadLiveSettings() {
  const { data } = await supabase.from('live_settings').select('*').eq('id', 1).maybeSingle();
  if (!data) return;
  watchedVoiceIds = new Set((data.watched_voice_channel_ids || []).map(String));
  watchedStageIds = new Set((data.watched_stage_channel_ids || []).map(String));
  commentChannelId = String(data.comment_channel_id || '').trim();
  console.log(
    `[nashi-live-bot] 設定同期: VC監視=${watchedVoiceIds.size}件 / Stage監視=${watchedStageIds.size}件 / コメントCH=${commentChannelId || '未設定'}`,
  );
}

async function broadcastObsIfActive(eventName, payload) {
  try {
    const channelKeys = new Set();

    const { data: tok } = await supabase
      .from('live_overlay_tokens')
      .select('is_active, broadcast_channel_key')
      .eq('id', 1)
      .maybeSingle();
    if (tok?.is_active && tok.broadcast_channel_key) {
      channelKeys.add(tok.broadcast_channel_key);
    }

    const { data: memberToks, error: mErr } = await supabase
      .from('live_member_overlay_tokens')
      .select('broadcast_channel_key')
      .eq('is_active', true);
    if (!mErr && Array.isArray(memberToks)) {
      for (const row of memberToks) {
        if (row.broadcast_channel_key) channelKeys.add(row.broadcast_channel_key);
      }
    }

    if (channelKeys.size === 0) return;

    const messages = Array.from(channelKeys).map((key) => ({
      topic: `obs-live-${key}`,
      event: eventName,
      payload,
    }));

    await fetch(`${SUPABASE_URL}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ messages }),
    });
  } catch {
    // ignore
  }
}

async function syncComputedLiveStatus() {
  // 1. 監視対象ステージチャンネルの進行中ステージを優先チェック
  let chosenChannelId = '';
  let chosenChannelType = '';
  let streamTitle = '';
  const streamerNames = [];
  const streamerDiscordIds = [];

  for (const [chId, info] of activeStageInstances.entries()) {
    if (watchedStageIds.has(chId)) {
      chosenChannelId = chId;
      chosenChannelType = 'stage';
      streamTitle = info.topic || 'ステージ配信中';
      for (const sp of activeStageSpeakers.values()) {
        if (sp.channelId === chId) {
          if (sp.displayName && !streamerNames.includes(sp.displayName)) {
            streamerNames.push(sp.displayName);
          }
          if (sp.userId && !streamerDiscordIds.includes(sp.userId)) {
            streamerDiscordIds.push(sp.userId);
          }
        }
      }
      break;
    }
  }

  // ステージインスタンス未作成でもステージチャンネルでスピーカー発話中なら検知
  if (!chosenChannelId) {
    for (const sp of activeStageSpeakers.values()) {
      if (watchedStageIds.has(sp.channelId)) {
        chosenChannelId = sp.channelId;
        chosenChannelType = 'stage';
        if (sp.displayName && !streamerNames.includes(sp.displayName)) {
          streamerNames.push(sp.displayName);
        }
        if (sp.userId && !streamerDiscordIds.includes(sp.userId)) {
          streamerDiscordIds.push(sp.userId);
        }
      }
    }
    if (chosenChannelId) {
      streamTitle = `${channelMeta.get(chosenChannelId)?.name || 'ステージ'} 配信中`;
    }
  }

  // 2. 監視対象ボイスチャンネルの Go Live (self_stream) チェック
  if (!chosenChannelId) {
    for (const st of activeGoLiveStreams.values()) {
      if (watchedVoiceIds.has(st.channelId)) {
        if (!chosenChannelId) {
          chosenChannelId = st.channelId;
          chosenChannelType = 'voice';
        }
        if (st.channelId === chosenChannelId) {
          if (st.displayName && !streamerNames.includes(st.displayName)) {
            streamerNames.push(st.displayName);
          }
          if (st.userId && !streamerDiscordIds.includes(st.userId)) {
            streamerDiscordIds.push(st.userId);
          }
        }
      }
    }
    if (chosenChannelId) {
      const who = streamerNames.length > 0 ? `${streamerNames.join('・')}さんの` : '';
      streamTitle = `${who}Go Live 配信中`;
    }
  }

  const isLive = Boolean(chosenChannelId);
  const channelName = chosenChannelId ? channelMeta.get(chosenChannelId)?.name || '配信チャンネル' : '';
  const nowIso = new Date().toISOString();

  const { data: prev } = await supabase
    .from('live_status')
    .select('is_live, started_at, active_channel_type, active_streamer_user_id')
    .eq('id', 1)
    .maybeSingle();

  // 手動配信セッション中かつDiscord上で新規配信が検知されていない場合は手動セッションを上書きしない
  if (!isLive && prev?.is_live && prev?.active_channel_type === 'manual') {
    await supabase
      .from('live_status')
      .update({ last_bot_heartbeat_at: nowIso })
      .eq('id', 1);
    return;
  }

  // 配信者のDiscord IDから profiles.user_id を解決
  let activeStreamerDiscordId = streamerDiscordIds[0] || '';
  let activeStreamerUserId = null;
  if (isLive && streamerDiscordIds.length > 0) {
    const { data: profRows } = await supabase
      .from('profiles')
      .select('user_id, discord_id')
      .in('discord_id', streamerDiscordIds);
    if (Array.isArray(profRows) && profRows.length > 0) {
      const firstMatch =
        profRows.find((p) => String(p.discord_id) === activeStreamerDiscordId) || profRows[0];
      activeStreamerUserId = firstMatch.user_id;
      activeStreamerDiscordId = String(firstMatch.discord_id);
    }
  }

  const startedAt = isLive ? (prev?.is_live && prev.started_at ? prev.started_at : nowIso) : null;

  const { data: updated } = await supabase
    .from('live_status')
    .update({
      is_live: isLive,
      active_channel_id: chosenChannelId,
      active_channel_name: channelName,
      active_channel_type: chosenChannelType,
      stream_title: streamTitle,
      streamer_names: streamerNames,
      active_streamer_user_id: isLive ? activeStreamerUserId : null,
      active_streamer_discord_id: isLive ? activeStreamerDiscordId : '',
      streamer_discord_ids: isLive ? streamerDiscordIds : [],
      started_at: startedAt,
      last_bot_heartbeat_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', 1)
    .select('*')
    .maybeSingle();

  if (prev?.is_live !== isLive && updated) {
    console.log(`[nashi-live-bot] 配信状態変更: is_live=${isLive} (${channelName} / ${streamTitle})`);
    await broadcastObsIfActive('status', { status: updated });
  }
}

async function handleDiscordMessageCreate(msg) {
  if (!msg || String(msg.guild_id || '') !== DISCORD_GUILD_ID) return;
  if (!commentChannelId || String(msg.channel_id || '') !== commentChannelId) return;

  // Bot自身の投稿・他Bot・Webhookは確実に除外して無限ループを完全防止
  if (!msg.author || msg.author.bot || msg.webhook_id) return;
  if (botUserId && String(msg.author.id) === botUserId) return;

  const content = String(msg.content || '').trim();
  if (!content) return;

  const discordMsgId = String(msg.id);
  const discordUserId = String(msg.author.id);

  // 既に登録済みのメッセージIDなら二重登録しない
  const { data: dup } = await supabase
    .from('live_comments')
    .select('id')
    .eq('discord_message_id', discordMsgId)
    .maybeSingle();
  if (dup) return;

  const { data: prof } = await supabase
    .from('profiles')
    .select('user_id, display_name, avatar_url, equipped_cosmetics')
    .eq('discord_id', discordUserId)
    .maybeSingle();

  let liveLv = 1;
  let commentStyle = {};
  if (prof?.user_id) {
    const { data: lp } = await supabase
      .from('live_profiles')
      .select('live_level, comment_style')
      .eq('user_id', prof.user_id)
      .maybeSingle();
    if (lp) {
      liveLv = lp.live_level || 1;
      commentStyle = lp.comment_style || {};
    }
  }

  const displayName = (
    prof?.display_name ||
    msg.member?.nick ||
    msg.author.global_name ||
    msg.author.username ||
    'メンバー'
  ).slice(0, 80);

  const fallbackAvatar = msg.author.avatar
    ? `https://cdn.discordapp.com/avatars/${discordUserId}/${msg.author.avatar}.png`
    : null;

  const { data: inserted, error } = await supabase
    .from('live_comments')
    .insert({
      comment_type: 'chat',
      source: 'discord',
      user_id: prof?.user_id ?? null,
      discord_message_id: discordMsgId,
      author_discord_id: discordUserId,
      author_name: displayName,
      author_avatar_url: prof?.avatar_url ?? fallbackAvatar,
      author_live_level: liveLv,
      body_text: content.slice(0, 300),
      style_snapshot: commentStyle,
      meta: prof?.equipped_cosmetics ? { cosmetics: prof.equipped_cosmetics } : {},
    })
    .select('*')
    .maybeSingle();

  if (!error && inserted) {
    await broadcastObsIfActive('comment', { comment: inserted });
  }
}

function applyVoiceStateRecord(vs) {
  const userId = String(vs.user_id || '');
  if (!userId) return;

  // 既存エントリを一旦クリア
  for (const key of Array.from(activeGoLiveStreams.keys())) {
    if (key.endsWith(`:${userId}`)) activeGoLiveStreams.delete(key);
  }
  for (const key of Array.from(activeStageSpeakers.keys())) {
    if (key.endsWith(`:${userId}`)) activeStageSpeakers.delete(key);
  }

  const channelId = vs.channel_id ? String(vs.channel_id) : '';
  if (!channelId) return;

  const displayName =
    vs.member?.nick ||
    vs.member?.user?.global_name ||
    vs.member?.user?.username ||
    '配信者';

  const chInfo = channelMeta.get(channelId);
  if (vs.self_stream === true) {
    activeGoLiveStreams.set(`${channelId}:${userId}`, { channelId, userId, displayName });
  }
  if ((chInfo?.type === 13 || watchedStageIds.has(channelId)) && vs.suppress === false) {
    activeStageSpeakers.set(`${channelId}:${userId}`, { channelId, userId, displayName });
  }
}

// Gateway WebSocket 接続管理（OP 6 RESUME・Heartbeat ACK監視・指数バックオフ再接続対応）
const DEFAULT_GATEWAY_URL = 'wss://gateway.discord.gg/?v=10&encoding=json';
let ws = null;
let heartbeatTimer = null;
let dbHeartbeatTimer = null;
let lastSeq = null;
let sessionId = '';
let resumeGatewayUrl = '';
let heartbeatAcked = true;
let reconnectAttempts = 0;
let shuttingDown = false;

function buildGatewayUrl() {
  if (sessionId && resumeGatewayUrl) {
    const base = resumeGatewayUrl.replace(/\/+$/, '');
    return base.includes('?') ? base : `${base}/?v=10&encoding=json`;
  }
  return DEFAULT_GATEWAY_URL;
}

function connectGateway() {
  if (shuttingDown) return;
  const targetUrl = buildGatewayUrl();
  ws = new WebSocket(targetUrl);
  heartbeatAcked = true;

  ws.addEventListener('message', async (ev) => {
    let pkt;
    try {
      pkt = JSON.parse(String(ev.data));
    } catch {
      return;
    }

    if (pkt.s !== null && pkt.s !== undefined) {
      lastSeq = pkt.s;
    }

    // OP 11: Heartbeat ACK
    if (pkt.op === 11) {
      heartbeatAcked = true;
      return;
    }

    // OP 1: サーバーからの即時ハートビート要求
    if (pkt.op === 1) {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ op: 1, d: lastSeq }));
      }
      return;
    }

    // OP 10: Hello
    if (pkt.op === 10) {
      const intervalMs = Number(pkt.d?.heartbeat_interval) || 41250;
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      heartbeatAcked = true;
      heartbeatTimer = setInterval(() => {
        if (!ws || ws.readyState !== WebSocket.OPEN) return;
        if (!heartbeatAcked) {
          console.warn('[nashi-live-bot] Heartbeat ACK 無応答のため再接続します...');
          ws.close(4000, 'Heartbeat ACK timeout');
          return;
        }
        heartbeatAcked = false;
        ws.send(JSON.stringify({ op: 1, d: lastSeq }));
      }, intervalMs);

      // セッション保持中は OP 6 RESUME を優先し、Identify レート制限消費を防止
      if (sessionId && lastSeq !== null) {
        ws.send(
          JSON.stringify({
            op: 6,
            d: {
              token: DISCORD_BOT_TOKEN,
              session_id: sessionId,
              seq: lastSeq,
            },
          }),
        );
      } else {
        ws.send(
          JSON.stringify({
            op: 2,
            d: {
              token: DISCORD_BOT_TOKEN,
              intents: INTENTS,
              properties: {
                os: process.platform,
                browser: 'nashi-live-bot',
                device: 'nashi-live-bot',
              },
            },
          }),
        );
      }
      return;
    }

    // OP 7: Reconnect（セッション維持のまま再接続して RESUME）
    if (pkt.op === 7) {
      ws.close(4001, 'Reconnect requested');
      return;
    }

    // OP 9: Invalid Session（d=false ならセッション破棄して次回 Identify）
    if (pkt.op === 9) {
      if (pkt.d !== true) {
        sessionId = '';
        resumeGatewayUrl = '';
        lastSeq = null;
      }
      ws.close(4002, 'Invalid session');
      return;
    }

    // OP 0: Dispatch
    if (pkt.op === 0) {
      const t = pkt.t;
      const d = pkt.d;

      if (t === 'READY') {
        botUserId = String(d?.user?.id || '');
        sessionId = String(d?.session_id || '');
        resumeGatewayUrl = String(d?.resume_gateway_url || '');
        reconnectAttempts = 0;
        console.log(`[nashi-live-bot] Discord Gateway 接続完了 (botUserId=${botUserId})`);
      } else if (t === 'RESUMED') {
        reconnectAttempts = 0;
        console.log('[nashi-live-bot] Discord Gateway セッションを再開しました (RESUMED)');
      } else if (t === 'GUILD_CREATE' && String(d?.id) === DISCORD_GUILD_ID) {
        channelMeta.clear();
        for (const ch of d.channels || []) {
          channelMeta.set(String(ch.id), { name: String(ch.name || ''), type: Number(ch.type) });
        }
        activeStageInstances.clear();
        for (const si of d.stage_instances || []) {
          activeStageInstances.set(String(si.channel_id), { topic: String(si.topic || '') });
        }
        activeGoLiveStreams.clear();
        activeStageSpeakers.clear();
        for (const vs of d.voice_states || []) {
          applyVoiceStateRecord(vs);
        }
        await reloadLiveSettings();
        await syncComputedLiveStatus();
      } else if ((t === 'CHANNEL_CREATE' || t === 'CHANNEL_UPDATE') && String(d?.guild_id) === DISCORD_GUILD_ID) {
        channelMeta.set(String(d.id), { name: String(d.name || ''), type: Number(d.type) });
      } else if (t === 'VOICE_STATE_UPDATE' && String(d?.guild_id) === DISCORD_GUILD_ID) {
        applyVoiceStateRecord(d);
        await syncComputedLiveStatus();
      } else if (
        (t === 'STAGE_INSTANCE_CREATE' || t === 'STAGE_INSTANCE_UPDATE') &&
        String(d?.guild_id) === DISCORD_GUILD_ID
      ) {
        activeStageInstances.set(String(d.channel_id), { topic: String(d.topic || '') });
        await syncComputedLiveStatus();
      } else if (t === 'STAGE_INSTANCE_DELETE' && String(d?.guild_id) === DISCORD_GUILD_ID) {
        activeStageInstances.delete(String(d.channel_id));
        await syncComputedLiveStatus();
      } else if (t === 'MESSAGE_CREATE') {
        await handleDiscordMessageCreate(d);
      }
    }
  });

  ws.addEventListener('close', (ev) => {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    // 復旧不可なクローズコード（認証失敗・Intent未許可等）ではセッションを破棄
    if ([4004, 4010, 4011, 4012, 4013, 4014].includes(ev.code)) {
      console.error(`[nashi-live-bot] Gateway 致命的クローズ (code=${ev.code})。トークン・Intent設定を確認してください。`);
      sessionId = '';
      resumeGatewayUrl = '';
      lastSeq = null;
    }
    if (!shuttingDown) {
      const baseDelayMs = Math.min(60_000, 5_000 * Math.pow(2, Math.min(reconnectAttempts, 4)));
      const jitterMs = Math.floor(Math.random() * 1_500);
      const waitMs = baseDelayMs + jitterMs;
      reconnectAttempts++;
      console.warn(
        `[nashi-live-bot] Gateway 切断 (code=${ev.code})。${Math.round(waitMs / 1000)}秒後に再接続します...`,
      );
      setTimeout(connectGateway, waitMs);
    }
  });

  ws.addEventListener('error', (err) => {
    console.error('[nashi-live-bot] WebSocket エラー:', err?.message || err);
  });
}

async function start() {
  await reloadLiveSettings();

  // Web管理画面からのチャンネル設定変更を30秒間隔＋Realtimeで自動反映
  supabase
    .channel('nashi-live-bot-settings')
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'live_settings' }, async () => {
      await reloadLiveSettings();
      await syncComputedLiveStatus();
    })
    .subscribe();

  dbHeartbeatTimer = setInterval(async () => {
    await reloadLiveSettings();
    await supabase
      .from('live_status')
      .update({ last_bot_heartbeat_at: new Date().toISOString() })
      .eq('id', 1);
  }, 45_000);

  connectGateway();
}

function shutdown() {
  shuttingDown = true;
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  if (dbHeartbeatTimer) clearInterval(dbHeartbeatTimer);
  if (ws) ws.close();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

start().catch((err) => {
  console.error('[nashi-live-bot] 起動エラー:', err);
  process.exit(1);
});
