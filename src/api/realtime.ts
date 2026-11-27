// src/api/realtime.ts
// Supabase Realtime 購読＋スリープ復帰・定期サイレント同期によるリアルタイム更新

import type { RealtimeChannel } from '@supabase/supabase-js';
import { getSupabaseClient } from './supabaseClient';

export interface BoardRealtimeHandle {
  stop: () => void;
}

export function startBoardRealtime(callbacks: {
  onRemoteChange: () => void;
  onStatusChange?: (connected: boolean) => void;
}): BoardRealtimeHandle {
  const supabase = getSupabaseClient();
  let debounceTimer: number | null = null;
  let stopped = false;

  const triggerSync = () => {
    if (stopped) return;
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
    }
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      if (!stopped) callbacks.onRemoteChange();
    }, 600);
  };

  const channel: RealtimeChannel = supabase
    .channel('nashi-board-realtime')
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'posts' },
      () => {
        triggerSync();
      },
    )
    .subscribe((status) => {
      if (stopped) return;
      callbacks.onStatusChange?.(status === 'SUBSCRIBED');
    });

  // WebSocket 切断時やスリープ復帰時でも取りこぼさない軽量バックアップ同期（35秒間隔・画面表示中のみ）
  const pollId = window.setInterval(() => {
    if (stopped || document.visibilityState !== 'visible') return;
    callbacks.onRemoteChange();
  }, 35_000);

  return {
    stop: () => {
      stopped = true;
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      window.clearInterval(pollId);
      callbacks.onStatusChange?.(false);
      void supabase.removeChannel(channel);
    },
  };
}
