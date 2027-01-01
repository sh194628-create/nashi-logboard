import { ENV } from '../config/env';
import { getSessionWithTimeout } from './supabaseClient';
import type {
  ArchiveItem,
  BoardDataPayload,
  BoardPost,
  ChangelogEntry,
  DraftPost,
  PostRewards,
} from '../types/models';

export class ApiError extends Error {
  status: number;
  code: string;
  extra?: Record<string, unknown>;

  constructor(status: number, code: string, extra?: Record<string, unknown>) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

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

async function callEdge<T>(
  functionName: string,
  options: { method: 'GET' | 'POST'; body?: BodyInit | Record<string, unknown>; isFormData?: boolean },
): Promise<T> {
  const token = await getAccessToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    apikey: ENV.supabaseAnonKey,
  };

  let fetchBody: BodyInit | undefined;
  if (options.isFormData && options.body instanceof FormData) {
    fetchBody = options.body;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    fetchBody = JSON.stringify(options.body);
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 20_000);
  let res: Response;
  try {
    res = await fetch(`${ENV.supabaseUrl}/functions/v1/${functionName}`, {
      method: options.method,
      headers,
      body: fetchBody,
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

export async function callEdgeJson<T>(
  functionName: string,
  options: { method: 'GET' | 'POST'; body?: Record<string, unknown> },
): Promise<T> {
  return callEdge<T>(functionName, options);
}

export async function verifyMembership(providerToken: string): Promise<{ verified: boolean }> {
  return callEdge<{ verified: boolean }>('verify-membership', {
    method: 'POST',
    body: { providerToken },
  });
}

export async function fetchBoardData(): Promise<BoardDataPayload> {
  return callEdge<BoardDataPayload>('get-board-data', { method: 'GET' });
}

export async function createPost(
  draft: DraftPost,
): Promise<{ post: BoardPost; rewards: PostRewards }> {
  const metaPayload: Record<string, unknown> = {};
  if (draft.boardMode && draft.boardMode !== 'normal') {
    metaPayload.board_mode = draft.boardMode;
  }
  if (draft.capturedAtIso) {
    metaPayload.captured_at = draft.capturedAtIso;
  }
  if (draft.replyToPostId) {
    metaPayload.reply_to_post_id = draft.replyToPostId;
  }
  if (draft.setlogTargetUserId) {
    metaPayload.setlog_target_user_id = draft.setlogTargetUserId;
  }
  if (draft.setlogDayJst) {
    metaPayload.setlog_day_jst = draft.setlogDayJst;
  }
  if (typeof draft.setlogSlotHour === 'number') {
    metaPayload.setlog_slot_hour = draft.setlogSlotHour;
  }
  if (draft.usedPens) {
    metaPayload.usedPens = draft.usedPens;
  }

  if (draft.post_type === 'text') {
    return callEdge<{ post: BoardPost; rewards: PostRewards }>('create-post', {
      method: 'POST',
      body: {
        post_type: 'text',
        body_text: draft.body_text,
        size_tier: draft.size_tier,
        pos_x: draft.pos_x,
        pos_y: draft.pos_y,
        rotation: draft.rotation,
        deco_id: draft.deco_id,
        meta: metaPayload,
      },
    });
  }

  const form = new FormData();
  form.append('post_type', draft.post_type);
  form.append('body_text', draft.body_text);
  form.append('size_tier', draft.size_tier);
  form.append('pos_x', String(draft.pos_x));
  form.append('pos_y', String(draft.pos_y));
  form.append('rotation', String(draft.rotation));
  form.append('deco_id', draft.deco_id);
  form.append('meta', JSON.stringify(metaPayload));
  if (draft.file) {
    form.append('file', draft.file);
  }

  return callEdge<{ post: BoardPost; rewards: PostRewards }>('create-post', {
    method: 'POST',
    body: form,
    isFormData: true,
  });
}

export async function refreshMediaUrls(
  paths: string[],
  bucket: 'post-media' | 'board-archives' = 'post-media',
): Promise<{ urls: Record<string, string>; expires_in: number }> {
  return callEdge<{ urls: Record<string, string>; expires_in: number }>('refresh-media-urls', {
    method: 'POST',
    body: { bucket, paths },
  });
}

export async function fetchArchives(): Promise<{ archives: ArchiveItem[]; expires_in: number }> {
  return callEdge<{ archives: ArchiveItem[]; expires_in: number }>('get-archives', {
    method: 'GET',
  });
}

export async function fetchChangelogs(): Promise<{ changelogs: ChangelogEntry[] }> {
  return callEdge<{ changelogs: ChangelogEntry[] }>('get-changelogs', {
    method: 'GET',
  });
}
