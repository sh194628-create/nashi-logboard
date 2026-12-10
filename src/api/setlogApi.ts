// src/api/setlogApi.ts
// セットログモード（朝4:00リセット24時間タイムテーブル・zzz一言メモ・スタンプ＆一言コメント）API

import type {
  SetlogInteractionItem,
  SetlogSlotMemo,
  SetlogStampId,
  SetlogTimetablePayload,
} from '../types/models';
import { callEdgeJson } from './edgeApi';

export function computeSetlogLogicalContext(nowMs = Date.now()): {
  dayJst: string;
  slotHour: number;
  timeLabel: string;
} {
  const jstObj = new Date(nowMs + 9 * 3600 * 1000);
  const h = jstObj.getUTCHours();
  const m = jstObj.getUTCMinutes();
  const timeLabel = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  const logicalObj = new Date(nowMs + (9 - 4) * 3600 * 1000);
  const dayJst = logicalObj.toISOString().slice(0, 10);
  const slotHour = h < 4 ? h + 24 : h;
  return { dayJst, slotHour, timeLabel };
}

export function shiftDateJst(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function formatSetlogSlotLabel(slotHour: number): string {
  if (slotHour >= 24) {
    const actual = slotHour - 24;
    return `翌${String(actual).padStart(2, '0')}:00`;
  }
  return `${String(slotHour).padStart(2, '0')}:00`;
}

export async function fetchSetlogTimetable(dayJst?: string): Promise<SetlogTimetablePayload> {
  const qs = dayJst ? `?day=${encodeURIComponent(dayJst)}` : '';
  return callEdgeJson<SetlogTimetablePayload>(`logboard-setlog${qs}`, {
    method: 'GET',
  });
}

export async function saveSetlogMemo(params: {
  setlogDayJst: string;
  slotHour: number;
  memoText: string;
}): Promise<{ memo: SetlogSlotMemo }> {
  return callEdgeJson<{ memo: SetlogSlotMemo }>('logboard-setlog', {
    method: 'POST',
    body: {
      action: 'save_memo',
      setlog_day_jst: params.setlogDayJst,
      slot_hour: params.slotHour,
      memo_text: params.memoText,
    },
  });
}

export async function sendSetlogStamp(params: {
  targetUserId: string;
  setlogDayJst: string;
  slotHour: number;
  stampId: SetlogStampId;
}): Promise<{ action: 'added' | 'removed'; id?: string; item?: SetlogInteractionItem }> {
  return callEdgeJson<{ action: 'added' | 'removed'; id?: string; item?: SetlogInteractionItem }>(
    'logboard-setlog',
    {
      method: 'POST',
      body: {
        action: 'interact',
        target_user_id: params.targetUserId,
        setlog_day_jst: params.setlogDayJst,
        slot_hour: params.slotHour,
        kind: 'stamp',
        stamp_id: params.stampId,
      },
    },
  );
}

export async function sendSetlogComment(params: {
  targetUserId: string;
  setlogDayJst: string;
  slotHour: number;
  commentText: string;
}): Promise<{ action: 'added'; item: SetlogInteractionItem }> {
  return callEdgeJson<{ action: 'added'; item: SetlogInteractionItem }>('logboard-setlog', {
    method: 'POST',
    body: {
      action: 'interact',
      target_user_id: params.targetUserId,
      setlog_day_jst: params.setlogDayJst,
      slot_hour: params.slotHour,
      kind: 'comment',
      comment_text: params.commentText,
    },
  });
}
