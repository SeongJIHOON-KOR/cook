// 로그인 상태와 자동 동기화를 관리한다.
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import { SUPABASE_KEY, SUPABASE_URL, SYNC_ENABLED } from '../config';
import { getMeta, setMeta, setOwner, subscribe } from '../db/store';
import { listPublicRecipes, supabaseRemote } from './remote';
import { countUnlinked, linkDeviceData, pullPublic, syncNow } from './sync';

export type SyncPhase = 'off' | 'signedOut' | 'idle' | 'syncing' | 'pending' | 'error';

export interface SyncState {
  enabled: boolean;
  ready: boolean; // 로그인 상태 확인 완료
  user: { id: string; email: string } | null;
  phase: SyncPhase;
  message: string | null;
  lastSyncedAt: string | null;
  conflicts: string[];
  linkPrompt: { recipes: number; sessions: number } | null; // 처음 연결 시 올릴 건수
}

let state: SyncState = {
  enabled: SYNC_ENABLED,
  ready: !SYNC_ENABLED,
  user: null,
  phase: SYNC_ENABLED ? 'signedOut' : 'off',
  message: null,
  lastSyncedAt: null,
  conflicts: [],
  linkPrompt: null,
};
const listeners = new Set<() => void>();
function set(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
export const getSyncState = () => state;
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
export function getClient(): SupabaseClient | null {
  if (!SYNC_ENABLED) return null;
  if (!client) client = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, detectSessionInUrl: true } });
  return client;
}

let running = false;
let again = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let debounce: ReturnType<typeof setTimeout> | null = null;

export async function runSync(): Promise<void> {
  const c = getClient();
  const user = state.user;
  if (!c || state.linkPrompt) return;
  if (!user) {
    // 로그인하지 않았으면 공개 레시피만 보기 전용으로 받아 온다.
    try {
      await pullPublic(await listPublicRecipes(c), null);
      set({ lastSyncedAt: new Date().toISOString(), message: null });
    } catch (e) {
      set({ message: e instanceof Error ? e.message : String(e) });
    }
    return;
  }
  if (running) {
    again = true;
    return;
  }
  running = true;
  set({ phase: 'syncing', message: null });
  try {
    let res = await syncNow(supabaseRemote(c, user.id), user.id);
    // 충돌로 생긴 사본 등 남은 대기 건을 한 번 더 올린다.
    if (res.pending > 0) res = { ...(await syncNow(supabaseRemote(c, user.id), user.id)), conflicts: res.conflicts };
    await pullPublic(await listPublicRecipes(c), user.id);
    const at = new Date().toISOString();
    set({
      phase: res.pending ? 'pending' : 'idle',
      lastSyncedAt: at,
      conflicts: res.conflicts.length ? [...state.conflicts, ...res.conflicts] : state.conflicts,
    });
  } catch (e) {
    set({ phase: 'error', message: e instanceof Error ? e.message : String(e) });
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => void runSync(), 30_000);
  } finally {
    running = false;
    if (again) {
      again = false;
      void runSync();
    }
  }
}

function scheduleSync() {
  if (debounce) clearTimeout(debounce);
  debounce = setTimeout(() => void runSync(), 1500);
}

async function onUser(user: User | null) {
  const u = user ? { id: user.id, email: user.email ?? '' } : null;
  if (u?.id === state.user?.id && state.ready) return;
  setOwner(u?.id ?? null);
  if (!u) {
    set({ user: null, phase: 'signedOut', ready: true, linkPrompt: null, conflicts: [] });
    void runSync();
    return;
  }
  // 이 기기의 연결 전 자료가 있으면 올릴 건수와 계정을 먼저 보여 준다.
  const linked = await getMeta<string[]>('linkedOwners');
  const unlinked = await countUnlinked();
  const needPrompt = (unlinked.recipes || unlinked.sessions) && !(linked ?? []).includes(u.id + ':declined');
  set({ user: u, ready: true, phase: 'pending', linkPrompt: needPrompt ? unlinked : null });
  if (!needPrompt) void runSync();
}

export async function answerLinkPrompt(upload: boolean) {
  const u = state.user;
  if (!u) return;
  if (upload) await linkDeviceData(u.id);
  else {
    const linked = (await getMeta<string[]>('linkedOwners')) ?? [];
    await setMeta('linkedOwners', [...linked, u.id + ':declined']);
  }
  set({ linkPrompt: null });
  void runSync();
}

export function dismissConflicts() {
  set({ conflicts: [] });
}

let started = false;
export function startSync() {
  if (started || !SYNC_ENABLED) return;
  started = true;
  const c = getClient()!;
  c.auth.getSession().then(({ data }) => onUser(data.session?.user ?? null));
  c.auth.onAuthStateChange((_event, session) => {
    void onUser(session?.user ?? null);
  });
  subscribe(() => {
    if (state.user) scheduleSync();
  });
  window.addEventListener('online', () => void runSync());
  setInterval(() => void runSync(), 5 * 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void runSync();
  });
}

export async function signIn(email: string, password: string) {
  const c = getClient();
  if (!c) throw new Error('동기화가 설정되지 않았습니다');
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(translateAuthError(error.message));
}

export async function signUp(email: string, password: string): Promise<'signedIn' | 'checkEmail'> {
  const c = getClient();
  if (!c) throw new Error('동기화가 설정되지 않았습니다');
  const { data, error } = await c.auth.signUp({ email, password, options: { emailRedirectTo: location.href.split('#')[0] } });
  if (error) throw new Error(translateAuthError(error.message));
  return data.session ? 'signedIn' : 'checkEmail';
}

export async function signOut() {
  await getClient()?.auth.signOut();
}

function translateAuthError(msg: string): string {
  if (/invalid login/i.test(msg)) return '이메일 또는 비밀번호가 맞지 않아요';
  if (/email not confirmed/i.test(msg)) return '메일함에서 가입 확인 링크를 먼저 눌러 주세요';
  if (/already registered/i.test(msg)) return '이미 가입된 이메일이에요. 로그인해 주세요';
  if (/password should be at least/i.test(msg)) return '비밀번호는 6자 이상이어야 해요';
  if (/rate limit/i.test(msg)) return '잠시 후 다시 시도해 주세요';
  return msg;
}
