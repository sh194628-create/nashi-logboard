// supabase/functions/arcade-icchi/index.ts
// 『一致するまで終われまテン』（最大20人マルチプレイ）専用 Edge Function
// ・カンニング完全防止：status === 'answering' 中は他メンバーの回答テキスト・署名URLを一切返却しない
// ・手書き回答検証：上限80KB・WebP/PNGマジックバイト検証（SVG/HTML偽装を完全拒否）
// ・無料枠節約：12時間経過した古い部屋および終了後2時間経過した部屋と手書き画像を自動削除

import { handlePreflight, jsonResponse, resolveCorsHeaders } from '../_shared/cors.ts';
import { createAdminClient, requireActiveMember } from '../_shared/auth.ts';
import { ARCADE_CONFIG } from '../_shared/arcadeConfig.ts';
import { emitLiveCelebration } from '../_shared/liveEvents.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ROOM_PLAYERS = 20;
const MAX_DRAWING_BYTES = 81920; // 80KB

export const ICCHI_GENRES = [
  '食べ物・飲み物',
  '生き物・自然',
  '学校・日常あるある',
  'エンタメ・遊び',
  '色・モノ・連想',
  'もしも・シチュエーション',
  '季節・イベント',
  'ちょっと難問・センス',
] as const;

const graphemeSeg = new Intl.Segmenter('ja', { granularity: 'grapheme' });
function countGraphemes(s: string): number {
  let n = 0;
  for (const _ of graphemeSeg.segment(s)) n++;
  return n;
}

/**
 * 表記ゆれ吸収正規化（NFKC全半角統一・小文字化・空白＆記号除去・カタカナ→ひらがな統一）
 */
function normalizeJapaneseAnswer(raw: string): string {
  const nfkc = raw.normalize('NFKC').trim().toLowerCase();
  const stripped = nfkc.replace(/[\s・、。！？!?,.\-〜~「」『』()（）【】]/g, '');
  let out = '';
  for (let i = 0; i < stripped.length; i++) {
    const code = stripped.charCodeAt(i);
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60);
    } else {
      out += stripped[i];
    }
  }
  return out;
}

function detectDrawingFormat(
  bytes: Uint8Array,
): { ext: 'webp' | 'png'; mime: 'image/webp' | 'image/png' } | null {
  if (bytes.length < 12) return null;
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  return null;
}

async function cleanupStaleIcchiRooms(admin: ReturnType<typeof createAdminClient>): Promise<void> {
  try {
    const twelveHoursAgo = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
    const twoHoursAgo = new Date(Date.now() - 2 * 3600 * 1000).toISOString();

    const [{ data: staleAny }, { data: staleFinished }] = await Promise.all([
      admin.from('arcade_icchi_rooms').select('id').lt('updated_at', twelveHoursAgo).limit(30),
      admin
        .from('arcade_icchi_rooms')
        .select('id')
        .eq('status', 'finished')
        .lt('updated_at', twoHoursAgo)
        .limit(30),
    ]);

    const ids = Array.from(
      new Set([...(staleAny ?? []).map((r) => r.id), ...(staleFinished ?? []).map((r) => r.id)]),
    );
    if (ids.length === 0) return;

    await removeRoomsAndDrawings(admin, ids);
  } catch (err) {
    console.warn('cleanupStaleIcchiRooms warning:', err);
  }
}

async function removeRoomsAndDrawings(
  admin: ReturnType<typeof createAdminClient>,
  roomIds: string[],
): Promise<void> {
  if (roomIds.length === 0) return;
  const { data: ansRows } = await admin
    .from('arcade_icchi_answers')
    .select('drawing_path')
    .in('room_id', roomIds)
    .not('drawing_path', 'is', null);

  const paths = (ansRows ?? [])
    .map((r) => r.drawing_path as string | null)
    .filter((p): p is string => Boolean(p));

  for (let i = 0; i < paths.length; i += 100) {
    await admin.storage.from('icchi-drawings').remove(paths.slice(i, i + 100));
  }

  await admin.from('arcade_icchi_rooms').delete().in('id', roomIds);
}

async function pickNextPrompt(
  admin: ReturnType<typeof createAdminClient>,
  selectedGenres: string[],
  usedIds: number[],
): Promise<{ id: number; genre: string; prompt_text: string }> {
  let query = admin
    .from('arcade_icchi_prompts')
    .select('id, genre, prompt_text')
    .eq('is_active', true);

  const validGenres = selectedGenres.filter((g) =>
    (ICCHI_GENRES as readonly string[]).includes(g),
  );
  if (validGenres.length > 0) {
    query = query.in('genre', validGenres);
  }

  const { data } = await query;
  const all = (data ?? []) as Array<{ id: number; genre: string; prompt_text: string }>;
  if (all.length === 0) {
    return { id: 0, genre: 'おまかせ', prompt_text: 'おにぎりの定番の具といえば？' };
  }

  const usedSet = new Set(usedIds.map(Number));
  const unused = all.filter((p) => !usedSet.has(Number(p.id)));
  const pool = unused.length > 0 ? unused : all;
  return pool[Math.floor(Math.random() * pool.length)];
}

async function transitionToRevealing(
  admin: ReturnType<typeof createAdminClient>,
  roomId: string,
  roundNumber: number,
  playerCount: number,
): Promise<boolean> {
  const { data: answers } = await admin
    .from('arcade_icchi_answers')
    .select('answer_type, normalized_text')
    .eq('room_id', roomId)
    .eq('round_number', roundNumber);

  const list = answers ?? [];
  let autoMatched = false;
  if (
    list.length >= 2 &&
    list.length >= playerCount &&
    list.every((a) => a.answer_type === 'text' && Boolean(a.normalized_text))
  ) {
    const first = list[0].normalized_text;
    autoMatched = list.every((a) => a.normalized_text === first);
  }

  await admin
    .from('arcade_icchi_rooms')
    .update({
      status: 'revealing',
      auto_matched: autoMatched,
      round_deadline_at: null,
    })
    .eq('id', roomId)
    .eq('status', 'answering');

  return autoMatched;
}

async function buildRoomDetailResponse(
  admin: ReturnType<typeof createAdminClient>,
  roomId: string,
  callerUserId: string,
): Promise<Record<string, unknown> | null> {
  const { data: room } = await admin
    .from('arcade_icchi_rooms')
    .select('*')
    .eq('id', roomId)
    .maybeSingle();

  if (!room) return null;

  const { data: rawPlayers } = await admin
    .from('arcade_icchi_players')
    .select(
      'user_id, has_answered, vote, reward_xp_granted, joined_at, profiles!inner(display_name, avatar_url, level, equipped_cosmetics)',
    )
    .eq('room_id', roomId)
    .order('joined_at', { ascending: true });

  const players = ((rawPlayers ?? []) as Array<Record<string, unknown>>).map((row) => {
    const prof = row.profiles as {
      display_name?: string;
      avatar_url?: string | null;
      level?: number;
      equipped_cosmetics?: Record<string, string> | null;
    } | null;
    return {
      user_id: row.user_id,
      display_name: prof?.display_name ?? 'メンバー',
      avatar_url: prof?.avatar_url ?? null,
      equipped_cosmetics: prof?.equipped_cosmetics ?? {},
      has_answered: Boolean(row.has_answered),
      vote: row.vote ?? null,
      reward_xp_granted: Number(row.reward_xp_granted ?? 0),
    };
  });

  // カンニング完全防止: status === 'revealing' または 'finished' のときのみ全員の回答を取得・署名する
  let revealedAnswers: Array<Record<string, unknown>> = [];
  let mySubmitted = false;

  if (room.status === 'answering') {
    const meRow = players.find((p) => p.user_id === callerUserId);
    mySubmitted = Boolean(meRow?.has_answered);
  } else if (room.status === 'revealing' || room.status === 'finished') {
    const { data: ansRows } = await admin
      .from('arcade_icchi_answers')
      .select('user_id, answer_type, answer_text, drawing_path')
      .eq('room_id', roomId)
      .eq('round_number', room.round_number);

    const drawPaths = (ansRows ?? [])
      .map((a) => (typeof a.drawing_path === 'string' && a.drawing_path ? a.drawing_path : null))
      .filter((p): p is string => Boolean(p));

    const signedMap = new Map<string, string>();
    if (drawPaths.length > 0) {
      const { data: signed } = await admin.storage
        .from('icchi-drawings')
        .createSignedUrls(drawPaths, 600);
      for (const s of signed ?? []) {
        if (s.path && s.signedUrl) signedMap.set(s.path, s.signedUrl);
      }
    }

    revealedAnswers = (ansRows ?? []).map((a) => ({
      user_id: a.user_id,
      answer_type: a.answer_type,
      answer_text: a.answer_text ?? '',
      signed_drawing_url: a.drawing_path ? signedMap.get(a.drawing_path) ?? null : null,
    }));
  }

  return {
    room: {
      id: room.id,
      room_title: room.room_title,
      host_user_id: room.host_user_id,
      status: room.status,
      selected_genres: room.selected_genres ?? [],
      win_mode: room.win_mode,
      target_clears: room.target_clears,
      time_limit_sec: room.time_limit_sec,
      round_number: room.round_number,
      clear_count: room.clear_count,
      streak_count: room.streak_count,
      current_prompt_genre: room.current_prompt_genre,
      current_prompt_text: room.current_prompt_text,
      round_deadline_at: room.round_deadline_at,
      player_count: players.length,
      answered_count: players.filter((p) => p.has_answered).length,
      auto_matched: Boolean(room.auto_matched),
      last_judgment: room.last_judgment,
    },
    players,
    my_submitted: mySubmitted,
    revealed_answers: revealedAnswers,
  };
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

  try {
    const member = await requireActiveMember(req, admin);
    if ('error' in member) {
      return jsonResponse({ error: member.error }, member.status, cors);
    }
    const userId = member.profile.user_id;

    if (req.method === 'GET') {
      const urlObj = new URL(req.url);
      const qAction = urlObj.searchParams.get('action') ?? 'lobby';

      if (qAction === 'lobby') {
        await cleanupStaleIcchiRooms(admin);

        const threeHoursAgo = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
        const { data: rooms, error: roomsErr } = await admin
          .from('arcade_icchi_rooms')
          .select(
            'id, room_title, host_user_id, status, selected_genres, win_mode, target_clears, time_limit_sec, round_number, clear_count, player_count, updated_at',
          )
          .in('status', ['waiting', 'answering', 'revealing'])
          .gt('updated_at', threeHoursAgo)
          .order('created_at', { ascending: false })
          .limit(20);

        if (roomsErr) {
          console.error('arcade_icchi_rooms lobby query error:', roomsErr);
        }

        const roomList = (rooms ?? []) as Array<Record<string, unknown>>;
        const hostIds = Array.from(
          new Set(roomList.map((r) => String(r.host_user_id ?? '')).filter(Boolean)),
        );
        const hostMap = new Map<string, { display_name?: string; avatar_url?: string | null }>();
        if (hostIds.length > 0) {
          const { data: hostProfs } = await admin
            .from('profiles')
            .select('user_id, display_name, avatar_url')
            .in('user_id', hostIds);
          for (const hp of hostProfs ?? []) {
            hostMap.set(String(hp.user_id), {
              display_name: hp.display_name,
              avatar_url: hp.avatar_url,
            });
          }
        }

        const formattedRooms = roomList.map((r) => {
          const prof = hostMap.get(String(r.host_user_id ?? ''));
          return {
            id: r.id,
            room_title: r.room_title,
            host_user_id: r.host_user_id,
            host_name: prof?.display_name ?? 'ホスト',
            host_avatar_url: prof?.avatar_url ?? null,
            status: r.status,
            selected_genres: r.selected_genres ?? [],
            win_mode: r.win_mode,
            target_clears: r.target_clears,
            time_limit_sec: r.time_limit_sec,
            round_number: r.round_number,
            clear_count: r.clear_count,
            player_count: r.player_count,
          };
        });

        return jsonResponse(
          {
            genres: ICCHI_GENRES,
            rooms: formattedRooms,
          },
          200,
          cors,
        );
      }

      if (qAction === 'room') {
        const roomId = String(urlObj.searchParams.get('room_id') ?? '').trim();
        if (!UUID_RE.test(roomId)) {
          return jsonResponse({ error: 'INVALID_ROOM_ID' }, 400, cors);
        }
        const detail = await buildRoomDetailResponse(admin, roomId, userId);
        if (!detail) {
          return jsonResponse({ error: 'ROOM_NOT_FOUND' }, 404, cors);
        }
        return jsonResponse(detail, 200, cors);
      }

      return jsonResponse({ error: 'UNKNOWN_GET_ACTION' }, 400, cors);
    }

    if (req.method !== 'POST') {
      return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405, cors);
    }

    const contentType = req.headers.get('content-type') ?? '';

    // 手書き回答アップロード（multipart/form-data）
    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      const action = String(form.get('action') ?? '');
      if (action !== 'submit_answer') {
        return jsonResponse({ error: 'INVALID_MULTIPART_ACTION' }, 400, cors);
      }

      const roomId = String(form.get('room_id') ?? '').trim();
      if (!UUID_RE.test(roomId)) {
        return jsonResponse({ error: 'INVALID_ROOM_ID' }, 400, cors);
      }

      const file = form.get('file');
      if (!(file instanceof File)) {
        return jsonResponse({ error: 'DRAWING_FILE_REQUIRED' }, 400, cors);
      }
      if (file.size <= 0 || file.size > MAX_DRAWING_BYTES) {
        return jsonResponse({ error: 'DRAWING_TOO_LARGE' }, 400, cors);
      }

      const bytes = new Uint8Array(await file.arrayBuffer());
      const fmt = detectDrawingFormat(bytes);
      if (!fmt) {
        return jsonResponse({ error: 'INVALID_DRAWING_MAGIC_BYTES' }, 400, cors);
      }

      const { data: room } = await admin
        .from('arcade_icchi_rooms')
        .select('id, status, round_number')
        .eq('id', roomId)
        .maybeSingle();

      if (!room || room.status !== 'answering') {
        return jsonResponse({ error: 'ROOM_NOT_ANSWERING' }, 400, cors);
      }

      const { data: memberRow } = await admin
        .from('arcade_icchi_players')
        .select('user_id')
        .eq('room_id', roomId)
        .eq('user_id', userId)
        .maybeSingle();

      if (!memberRow) {
        return jsonResponse({ error: 'NOT_IN_ROOM' }, 403, cors);
      }

      const storagePath = `${roomId}/r${room.round_number}_${userId}.${fmt.ext}`;
      const { error: upErr } = await admin.storage
        .from('icchi-drawings')
        .upload(storagePath, bytes, {
          contentType: fmt.mime,
          upsert: true,
        });

      if (upErr) {
        console.error('icchi drawing upload error:', upErr);
        return jsonResponse({ error: 'UPLOAD_FAILED' }, 500, cors);
      }

      await admin.from('arcade_icchi_answers').upsert(
        {
          room_id: roomId,
          round_number: room.round_number,
          user_id: userId,
          answer_type: 'draw',
          answer_text: '',
          normalized_text: '',
          drawing_path: storagePath,
          submitted_at: new Date().toISOString(),
        },
        { onConflict: 'room_id,round_number,user_id' },
      );

      await admin
        .from('arcade_icchi_players')
        .update({ has_answered: true })
        .eq('room_id', roomId)
        .eq('user_id', userId);

      const { data: allPlayers } = await admin
        .from('arcade_icchi_players')
        .select('has_answered')
        .eq('room_id', roomId);

      const pCount = (allPlayers ?? []).length;
      const aCount = (allPlayers ?? []).filter((p) => p.has_answered).length;

      await admin
        .from('arcade_icchi_rooms')
        .update({ player_count: pCount, answered_count: aCount })
        .eq('id', roomId);

      if (pCount >= 2 && aCount >= pCount) {
        await transitionToRevealing(admin, roomId, room.round_number, pCount);
      }

      const detail = await buildRoomDetailResponse(admin, roomId, userId);
      return jsonResponse(detail ?? { ok: true }, 200, cors);
    }

    // JSON アクション群
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action ?? '');

    // 1. 部屋作成
    if (action === 'create_room') {
      await cleanupStaleIcchiRooms(admin);

      const rawTitle = String(body.room_title ?? '').trim();
      const roomTitle =
        rawTitle && countGraphemes(rawTitle) <= 28
          ? rawTitle
          : `${member.profile.display_name.slice(0, 14)}の部屋`;

      const rawGenres = Array.isArray(body.selected_genres)
        ? body.selected_genres
            .map(String)
            .filter((g) => (ICCHI_GENRES as readonly string[]).includes(g))
        : [];
      const winMode = ['total', 'streak', 'endless'].includes(String(body.win_mode))
        ? String(body.win_mode)
        : 'total';
      const targetClears = Math.min(30, Math.max(1, Number(body.target_clears ?? 10) || 10));
      const timeLimitSec = [0, 30, 45, 60, 90].includes(Number(body.time_limit_sec))
        ? Number(body.time_limit_sec)
        : 0;

      const { data: created, error: createErr } = await admin
        .from('arcade_icchi_rooms')
        .insert({
          room_title: roomTitle,
          host_user_id: userId,
          status: 'waiting',
          selected_genres: rawGenres,
          win_mode: winMode,
          target_clears: targetClears,
          time_limit_sec: timeLimitSec,
          player_count: 1,
          answered_count: 0,
        })
        .select('id')
        .single();

      if (createErr || !created) {
        console.error('create_room error:', createErr);
        return jsonResponse({ error: 'ROOM_CREATE_FAILED' }, 500, cors);
      }

      await admin.from('arcade_icchi_players').insert({
        room_id: created.id,
        user_id: userId,
        has_answered: false,
      });

      const detail = await buildRoomDetailResponse(admin, created.id, userId);
      return jsonResponse(detail, 201, cors);
    }

    const roomId = String(body.room_id ?? '').trim();
    if (!UUID_RE.test(roomId)) {
      return jsonResponse({ error: 'INVALID_ROOM_ID' }, 400, cors);
    }

    // 2. 部屋入室（最大20人制御）
    if (action === 'join_room') {
      const { data: room } = await admin
        .from('arcade_icchi_rooms')
        .select('id, status')
        .eq('id', roomId)
        .maybeSingle();

      if (!room || room.status === 'finished') {
        return jsonResponse({ error: 'ROOM_CLOSED_OR_NOT_FOUND' }, 404, cors);
      }

      const { data: curPlayers } = await admin
        .from('arcade_icchi_players')
        .select('user_id, has_answered')
        .eq('room_id', roomId);

      const alreadyIn = (curPlayers ?? []).some((p) => p.user_id === userId);
      if (!alreadyIn && (curPlayers ?? []).length >= MAX_ROOM_PLAYERS) {
        return jsonResponse({ error: 'ROOM_FULL' }, 409, cors);
      }

      if (!alreadyIn) {
        await admin.from('arcade_icchi_players').insert({
          room_id: roomId,
          user_id: userId,
          has_answered: false,
        });
      }

      const { data: afterPlayers } = await admin
        .from('arcade_icchi_players')
        .select('has_answered')
        .eq('room_id', roomId);

      await admin
        .from('arcade_icchi_rooms')
        .update({
          player_count: (afterPlayers ?? []).length,
          answered_count: (afterPlayers ?? []).filter((p) => p.has_answered).length,
        })
        .eq('id', roomId);

      const detail = await buildRoomDetailResponse(admin, roomId, userId);
      return jsonResponse(detail, 200, cors);
    }

    // 3. 退室 または ホストによる放置プレイヤー除外
    if (action === 'leave_room' || action === 'kick_player') {
      const { data: room } = await admin
        .from('arcade_icchi_rooms')
        .select('*')
        .eq('id', roomId)
        .maybeSingle();

      if (!room) return jsonResponse({ ok: true }, 200, cors);

      const targetUserId =
        action === 'kick_player' ? String(body.target_user_id ?? '').trim() : userId;

      if (action === 'kick_player' && room.host_user_id !== userId) {
        return jsonResponse({ error: 'HOST_ONLY' }, 403, cors);
      }

      await admin
        .from('arcade_icchi_players')
        .delete()
        .eq('room_id', roomId)
        .eq('user_id', targetUserId);

      const { data: remaining } = await admin
        .from('arcade_icchi_players')
        .select('user_id, has_answered, joined_at')
        .eq('room_id', roomId)
        .order('joined_at', { ascending: true });

      if (!remaining || remaining.length === 0) {
        await removeRoomsAndDrawings(admin, [roomId]);
        return jsonResponse({ ok: true, deleted: true }, 200, cors);
      }

      const nextHost =
        remaining.some((p) => p.user_id === room.host_user_id)
          ? room.host_user_id
          : remaining[0].user_id;
      const pCount = remaining.length;
      const aCount = remaining.filter((p) => p.has_answered).length;

      await admin
        .from('arcade_icchi_rooms')
        .update({
          host_user_id: nextHost,
          player_count: pCount,
          answered_count: aCount,
        })
        .eq('id', roomId);

      if (room.status === 'answering' && pCount >= 2 && aCount >= pCount) {
        await transitionToRevealing(admin, roomId, room.round_number, pCount);
      }

      if (action === 'leave_room') {
        return jsonResponse({ ok: true }, 200, cors);
      }
      const detail = await buildRoomDetailResponse(admin, roomId, userId);
      return jsonResponse(detail, 200, cors);
    }

    // 4. ゲーム開始・第1問出題（ホスト専用、2人以上）
    if (action === 'start_round') {
      const { data: room } = await admin
        .from('arcade_icchi_rooms')
        .select('*')
        .eq('id', roomId)
        .maybeSingle();

      if (!room) return jsonResponse({ error: 'ROOM_NOT_FOUND' }, 404, cors);
      if (room.host_user_id !== userId) return jsonResponse({ error: 'HOST_ONLY' }, 403, cors);

      const { data: curPlayers } = await admin
        .from('arcade_icchi_players')
        .select('user_id')
        .eq('room_id', roomId);

      const pCount = (curPlayers ?? []).length;
      if (pCount < 2) {
        return jsonResponse({ error: 'NEED_AT_LEAST_2_PLAYERS' }, 400, cors);
      }

      const resetScores = room.status === 'finished' || room.status === 'waiting';
      const usedIds: number[] = resetScores ? [] : (room.used_prompt_ids ?? []);
      const prompt = await pickNextPrompt(admin, room.selected_genres ?? [], usedIds);
      const nextRound = resetScores ? 1 : Number(room.round_number) + 1;
      const deadline =
        room.time_limit_sec > 0
          ? new Date(Date.now() + room.time_limit_sec * 1000).toISOString()
          : null;

      await admin
        .from('arcade_icchi_players')
        .update({
          has_answered: false,
          vote: null,
          ...(resetScores ? { reward_xp_granted: 0 } : {}),
        })
        .eq('room_id', roomId);

      await admin
        .from('arcade_icchi_rooms')
        .update({
          status: 'answering',
          round_number: nextRound,
          clear_count: resetScores ? 0 : room.clear_count,
          streak_count: resetScores ? 0 : room.streak_count,
          current_prompt_id: prompt.id,
          current_prompt_genre: prompt.genre,
          current_prompt_text: prompt.prompt_text,
          round_deadline_at: deadline,
          player_count: pCount,
          answered_count: 0,
          auto_matched: false,
          last_judgment: null,
          used_prompt_ids: [...usedIds.slice(-180), prompt.id],
        })
        .eq('id', roomId);

      const detail = await buildRoomDetailResponse(admin, roomId, userId);
      return jsonResponse(detail, 200, cors);
    }

    // 5. テキスト回答提出
    if (action === 'submit_answer') {
      const rawText = String(body.answer_text ?? '').trim();
      const len = countGraphemes(rawText);
      if (len === 0 || len > 40) {
        return jsonResponse({ error: 'INVALID_ANSWER_LENGTH' }, 400, cors);
      }

      const { data: room } = await admin
        .from('arcade_icchi_rooms')
        .select('id, status, round_number')
        .eq('id', roomId)
        .maybeSingle();

      if (!room || room.status !== 'answering') {
        return jsonResponse({ error: 'ROOM_NOT_ANSWERING' }, 400, cors);
      }

      const { data: memberRow } = await admin
        .from('arcade_icchi_players')
        .select('user_id')
        .eq('room_id', roomId)
        .eq('user_id', userId)
        .maybeSingle();

      if (!memberRow) {
        return jsonResponse({ error: 'NOT_IN_ROOM' }, 403, cors);
      }

      await admin.from('arcade_icchi_answers').upsert(
        {
          room_id: roomId,
          round_number: room.round_number,
          user_id: userId,
          answer_type: 'text',
          answer_text: rawText,
          normalized_text: normalizeJapaneseAnswer(rawText),
          drawing_path: null,
          submitted_at: new Date().toISOString(),
        },
        { onConflict: 'room_id,round_number,user_id' },
      );

      await admin
        .from('arcade_icchi_players')
        .update({ has_answered: true })
        .eq('room_id', roomId)
        .eq('user_id', userId);

      const { data: allPlayers } = await admin
        .from('arcade_icchi_players')
        .select('has_answered')
        .eq('room_id', roomId);

      const pCount = (allPlayers ?? []).length;
      const aCount = (allPlayers ?? []).filter((p) => p.has_answered).length;

      await admin
        .from('arcade_icchi_rooms')
        .update({ player_count: pCount, answered_count: aCount })
        .eq('id', roomId);

      if (pCount >= 2 && aCount >= pCount) {
        await transitionToRevealing(admin, roomId, room.round_number, pCount);
      }

      const detail = await buildRoomDetailResponse(admin, roomId, userId);
      return jsonResponse(detail, 200, cors);
    }

    // 6. 強制オープン（ホスト操作 または 制限時間超過時）
    if (action === 'force_reveal') {
      const { data: room } = await admin
        .from('arcade_icchi_rooms')
        .select('*')
        .eq('id', roomId)
        .maybeSingle();

      if (!room) return jsonResponse({ error: 'ROOM_NOT_FOUND' }, 404, cors);
      if (room.status === 'answering') {
        const deadlinePassed =
          room.round_deadline_at && new Date(room.round_deadline_at).getTime() <= Date.now() + 1000;
        if (room.host_user_id !== userId && !deadlinePassed) {
          return jsonResponse({ error: 'HOST_OR_DEADLINE_ONLY' }, 403, cors);
        }
        await transitionToRevealing(admin, roomId, room.round_number, room.player_count);
      }
      const detail = await buildRoomDetailResponse(admin, roomId, userId);
      return jsonResponse(detail, 200, cors);
    }

    // 7. 参加者リアクション投票（⭕ / ❌）
    if (action === 'cast_vote') {
      const vote = body.vote === 'ok' ? 'ok' : body.vote === 'ng' ? 'ng' : null;
      await admin
        .from('arcade_icchi_players')
        .update({ vote })
        .eq('room_id', roomId)
        .eq('user_id', userId);

      const detail = await buildRoomDetailResponse(admin, roomId, userId);
      return jsonResponse(detail, 200, cors);
    }

    // 8. ホスト判定確定（一致OK / 不一致で次へ / 同じお題でもう1回 / エンドレス終了）
    if (action === 'judge_round' || action === 'finish_game') {
      const { data: room } = await admin
        .from('arcade_icchi_rooms')
        .select('*')
        .eq('id', roomId)
        .maybeSingle();

      if (!room) return jsonResponse({ error: 'ROOM_NOT_FOUND' }, 404, cors);
      if (room.host_user_id !== userId) return jsonResponse({ error: 'HOST_ONLY' }, 403, cors);

      const decision = String(body.decision ?? '');
      let nextClear = Number(room.clear_count);
      let nextStreak = Number(room.streak_count);
      let lastJudg: 'matched' | 'unmatched' | null = null;

      if (action === 'judge_round') {
        if (decision === 'matched') {
          nextClear += 1;
          nextStreak += 1;
          lastJudg = 'matched';
        } else if (decision === 'unmatched' || decision === 'retry_same') {
          nextStreak = 0;
          lastJudg = 'unmatched';
        } else {
          return jsonResponse({ error: 'INVALID_DECISION' }, 400, cors);
        }
      }

      const goalReached =
        action === 'finish_game' ||
        (room.win_mode === 'total' && nextClear >= room.target_clears) ||
        (room.win_mode === 'streak' && nextStreak >= room.target_clears);

      const { data: curPlayers } = await admin
        .from('arcade_icchi_players')
        .select('user_id, reward_xp_granted')
        .eq('room_id', roomId);

      const pList = curPlayers ?? [];

      if (goalReached) {
        // 目標クリア達成！参加メンバー全員に Arcade XP を付与
        const baseXp = Math.min(45, Math.max(8, 12 + nextClear * 4));
        let callerReward: Record<string, unknown> | null = null;

        for (const p of pList) {
          if (Number(p.reward_xp_granted ?? 0) > 0) continue;
          const { data: xpRes } = await admin.rpc('grant_arcade_multi_xp', {
            p_user_id: p.user_id,
            p_base_xp: baseXp,
            p_daily_xp_limit: ARCADE_CONFIG.dailyXpLimit,
            p_first_play_bonus: ARCADE_CONFIG.dailyFirstPlayBonusXp,
          });
          const xpObj = xpRes as Record<string, unknown> | null;
          const gained = Number(xpObj?.gained_xp ?? 0);
          await admin
            .from('arcade_icchi_players')
            .update({ reward_xp_granted: gained })
            .eq('room_id', roomId)
            .eq('user_id', p.user_id);

          if (xpObj?.leveled_up === true) {
            const { data: lvProf } = await admin
              .from('profiles')
              .select('display_name, avatar_url')
              .eq('user_id', p.user_id)
              .maybeSingle<{ display_name: string; avatar_url: string | null }>();
            if (lvProf) {
              await emitLiveCelebration(admin, {
                userId: String(p.user_id),
                authorName: lvProf.display_name,
                authorAvatarUrl: lvProf.avatar_url,
                message: `🎉 【LEVEL UP!】${lvProf.display_name}さんが 梨Arcade Lv.${xpObj.new_level} にレベルアップしました！`,
                meta: { event: 'arcade_level_up', game_id: 'icchi_owarematen', new_level: xpObj.new_level },
              });
            }
          }

          if (p.user_id === userId && xpRes) {
            callerReward = xpRes as Record<string, unknown>;
          }
        }

        await admin
          .from('arcade_icchi_rooms')
          .update({
            status: 'finished',
            clear_count: nextClear,
            streak_count: nextStreak,
            last_judgment: lastJudg ?? 'matched',
            round_deadline_at: null,
          })
          .eq('id', roomId);

        const detail = await buildRoomDetailResponse(admin, roomId, userId);
        return jsonResponse({ ...detail, my_xp_result: callerReward }, 200, cors);
      }

      // 次のお題（または同じお題リトライ）へ進行
      const usedIds: number[] = room.used_prompt_ids ?? [];
      const nextPrompt =
        decision === 'retry_same'
          ? {
              id: Number(room.current_prompt_id ?? 0),
              genre: String(room.current_prompt_genre),
              prompt_text: String(room.current_prompt_text),
            }
          : await pickNextPrompt(admin, room.selected_genres ?? [], usedIds);

      const nextRound = Number(room.round_number) + 1;
      const deadline =
        room.time_limit_sec > 0
          ? new Date(Date.now() + room.time_limit_sec * 1000).toISOString()
          : null;

      await admin
        .from('arcade_icchi_players')
        .update({ has_answered: false, vote: null })
        .eq('room_id', roomId);

      await admin
        .from('arcade_icchi_rooms')
        .update({
          status: 'answering',
          round_number: nextRound,
          clear_count: nextClear,
          streak_count: nextStreak,
          current_prompt_id: nextPrompt.id,
          current_prompt_genre: nextPrompt.genre,
          current_prompt_text: nextPrompt.prompt_text,
          round_deadline_at: deadline,
          player_count: pList.length,
          answered_count: 0,
          auto_matched: false,
          last_judgment: lastJudg,
          used_prompt_ids:
            decision === 'retry_same' ? usedIds : [...usedIds.slice(-180), nextPrompt.id],
        })
        .eq('id', roomId);

      const detail = await buildRoomDetailResponse(admin, roomId, userId);
      return jsonResponse(detail, 200, cors);
    }

    return jsonResponse({ error: 'UNKNOWN_ACTION' }, 400, cors);
  } catch (err) {
    console.error('arcade-icchi unexpected error:', err);
    return jsonResponse({ error: 'INTERNAL_ERROR' }, 500, cors);
  }
});
