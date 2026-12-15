// 기기 내 저장(IndexedDB). 화면은 이 모듈만 통해 데이터를 읽고 쓴다.
import { completeSession, nowISO } from '../lib/session';
import type { CookSession, Recipe } from '../lib/types';
import { hasErrors, validateRecipe } from '../lib/validate';
import { req, tx } from './idb';

// ── 소유자(로그인 계정) ─────────────────────────────
let owner: string | null = null;
export const getOwner = () => owner;
export function setOwner(id: string | null) {
  owner = id;
  notify();
}
/** 계정이 바뀌면 다른 계정의 기록은 보여 주지 않는다. 연결 전 기기 자료(ownerId 없음)는 보인다. */
export const isVisible = (x: { ownerId?: string | null; publicView?: boolean }) =>
  !x.ownerId || x.ownerId === owner || x.publicView === true;
/** 고칠 수 있는지: 이 기기 자료이거나 내 계정 자료일 때만. 공개 레시피는 보기 전용. */
export const canEdit = (x: { ownerId?: string | null; publicView?: boolean }) => !x.publicView && (!x.ownerId || x.ownerId === owner);

// ── 변경 알림(같은 탭 + 다른 탭) ─────────────────────
type Listener = () => void;
const listeners = new Set<Listener>();
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('recipe-note') : null;
channel?.addEventListener('message', () => listeners.forEach((l) => l()));
export function subscribe(l: Listener) {
  listeners.add(l);
  return () => listeners.delete(l);
}
export function notify() {
  listeners.forEach((l) => l());
  channel?.postMessage('changed');
}

const touchSync = <T extends { ownerId?: string | null; syncStatus?: unknown }>(x: T): T =>
  x.ownerId ? { ...x, syncStatus: 'pending' } : x;

export class StoreError extends Error {}

// ── 레시피 ────────────────────────────────────────
export async function listRecipes(): Promise<Recipe[]> {
  const all = await tx(['recipes'], 'readonly', (t) => req(t.objectStore('recipes').getAll() as IDBRequest<Recipe[]>));
  return all.filter(isVisible);
}

export async function getRecipe(id: string): Promise<Recipe | undefined> {
  const r = await tx(['recipes'], 'readonly', (t) => req(t.objectStore('recipes').get(id) as IDBRequest<Recipe | undefined>));
  return r && isVisible(r) ? r : undefined;
}

/** 원본 저장. 주재료 조건을 어기면 거부한다. 버전을 올린다. */
export async function saveRecipe(input: Recipe): Promise<Recipe> {
  const errs = validateRecipe(input);
  if (hasErrors(errs)) throw new StoreError([...errs.form, ...Object.values(errs.rows).flat()][0]);
  const saved = await tx(['recipes'], 'readwrite', async (t) => {
    const store = t.objectStore('recipes');
    const existing = (await req(store.get(input.id))) as Recipe | undefined;
    if (existing && !canEdit(existing)) throw new StoreError('보기 전용 레시피예요. 레시피는 서버에서만 고칠 수 있어요');
    const next: Recipe = touchSync({
      ...input,
      version: (existing?.version ?? 0) + 1,
      updatedAt: nowISO(),
      archivedAt: existing?.archivedAt ?? input.archivedAt ?? null,
      ownerId: existing ? (existing.ownerId ?? null) : owner,
      syncedVersion: existing?.syncedVersion ?? null,
      publicView: undefined,
    });
    await req(store.put(next));
    return next;
  });
  notify();
  return saved;
}

export async function setArchived(id: string, archived: boolean): Promise<Recipe> {
  const saved = await tx(['recipes', 'sessions'], 'readwrite', async (t) => {
    const r = (await req(t.objectStore('recipes').get(id))) as Recipe | undefined;
    if (!r || !isVisible(r)) throw new StoreError('레시피를 찾을 수 없습니다');
    if (!canEdit(r)) throw new StoreError('보기 전용 레시피예요. 레시피는 서버에서만 고칠 수 있어요');
    if (archived) {
      const sessions = (await req(t.objectStore('sessions').index('recipeId').getAll(id))) as CookSession[];
      if (sessions.some((s) => s.status === 'active')) throw new StoreError('진행 중인 조리를 먼저 완료하거나 버려 주세요');
    }
    const now = nowISO();
    const next = touchSync({ ...r, version: r.version + 1, updatedAt: now, archivedAt: archived ? now : null });
    await req(t.objectStore('recipes').put(next));
    return next;
  });
  notify();
  return saved;
}

// ── 조리 기록 ─────────────────────────────────────
export async function listSessions(recipeId?: string): Promise<CookSession[]> {
  const all = await tx(['sessions'], 'readonly', (t) => {
    const s = t.objectStore('sessions');
    return req((recipeId ? s.index('recipeId').getAll(recipeId) : s.getAll()) as IDBRequest<CookSession[]>);
  });
  return all.filter(isVisible);
}

export async function getSession(id: string): Promise<CookSession | undefined> {
  const s = await tx(['sessions'], 'readonly', (t) => req(t.objectStore('sessions').get(id) as IDBRequest<CookSession | undefined>));
  return s && isVisible(s) ? s : undefined;
}

export async function getActiveSession(recipeId: string): Promise<CookSession | null> {
  return (await listSessions(recipeId)).find((s) => s.status === 'active') ?? null;
}

/**
 * 레시피당 진행 기록은 한 건. 하나의 트랜잭션에서 확인하고 만들기 때문에
 * 탭이 둘이어도 하나만 생긴다. 이미 있으면 그것을 돌려준다.
 */
export async function ensureActiveSession(recipeId: string, make: () => CookSession): Promise<{ session: CookSession; created: boolean }> {
  const result = await tx(['sessions'], 'readwrite', async (t) => {
    const store = t.objectStore('sessions');
    const list = ((await req(store.index('recipeId').getAll(recipeId))) as CookSession[]).filter(isVisible);
    const active = list.find((s) => s.status === 'active');
    if (active) return { session: active, created: false };
    const s = make();
    await req(store.add(s));
    return { session: s, created: true };
  });
  notify();
  return result;
}

/** 진행 중인 기록만 갱신한다. 이미 완료·삭제되었으면 null */
export async function updateActiveSession(id: string, fn: (s: CookSession) => CookSession): Promise<CookSession | null> {
  const result = await tx(['sessions'], 'readwrite', async (t) => {
    const store = t.objectStore('sessions');
    const s = (await req(store.get(id))) as CookSession | undefined;
    if (!s || s.status !== 'active') return null;
    const next = fn(s);
    await req(store.put(next));
    return next;
  });
  notify();
  return result;
}

/** 완료. 중복 탭에서 눌러도 같은 ID로 한 건만 남는다. */
export async function finishSession(id: string): Promise<CookSession | null> {
  const result = await tx(['sessions'], 'readwrite', async (t) => {
    const store = t.objectStore('sessions');
    const s = (await req(store.get(id))) as CookSession | undefined;
    if (!s) return null;
    if (s.status === 'completed') return s;
    const done: CookSession = { ...completeSession(s), ownerId: owner, syncStatus: owner ? 'pending' : undefined };
    await req(store.put(done));
    return done;
  });
  notify();
  return result;
}

/** 진행 기록 한 건만 삭제 */
export async function discardSession(id: string): Promise<void> {
  await tx(['sessions'], 'readwrite', async (t) => {
    const store = t.objectStore('sessions');
    const s = (await req(store.get(id))) as CookSession | undefined;
    if (s && s.status === 'active') await req(store.delete(id));
  });
  notify();
}

// ── 메타 ─────────────────────────────────────────
export async function getMeta<T>(key: string): Promise<T | undefined> {
  return tx(['meta'], 'readonly', (t) => req(t.objectStore('meta').get(key) as IDBRequest<T | undefined>));
}
export async function setMeta(key: string, value: unknown): Promise<void> {
  await tx(['meta'], 'readwrite', (t) => req(t.objectStore('meta').put(value, key)).then(() => undefined));
}
