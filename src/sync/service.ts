// 서버 레시피를 주기적으로 읽어 온다(로그인 없음).
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import { SUPABASE_KEY, SUPABASE_URL, SYNC_ENABLED } from '../config';
import { pullPublic, type ServerRecipe } from './sync';

export interface SyncState {
  enabled: boolean;
  phase: 'off' | 'loading' | 'ok' | 'error';
  lastSyncedAt: string | null;
  message: string | null;
  invalid: string[];
}

let state: SyncState = { enabled: SYNC_ENABLED, phase: SYNC_ENABLED ? 'loading' : 'off', lastSyncedAt: null, message: null, invalid: [] };
const listeners = new Set<() => void>();
function set(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
export function useSync(): SyncState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

let client: SupabaseClient | null = null;
function getClient() {
  if (!SYNC_ENABLED) return null;
  client ??= createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

let running = false;
export async function refreshRecipes(): Promise<void> {
  const c = getClient();
  if (!c || running) return;
  running = true;
  set({ phase: 'loading' });
  try {
    const { data, error } = await c.from('recipes').select('id, data');
    if (error) throw new Error(error.message);
    const res = await pullPublic((data ?? []) as ServerRecipe[]);
    set({ phase: 'ok', lastSyncedAt: new Date().toISOString(), message: null, invalid: res.invalid });
  } catch (e) {
    set({ phase: 'error', message: e instanceof Error ? e.message : String(e) });
  } finally {
    running = false;
  }
}

let started = false;
export function startSync() {
  if (started || !SYNC_ENABLED) return;
  started = true;
  void refreshRecipes();
  window.addEventListener('online', () => void refreshRecipes());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshRecipes();
  });
  setInterval(() => void refreshRecipes(), 5 * 60_000);
}
