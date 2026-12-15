// 5.3 C 단계: 원본과 완료 이력 동기화. 진행 중인 조리는 동기화하지 않는다.
import { req, tx } from '../db/idb';
import { notify } from '../db/store';
import { newId, nowISO, sameContent, stripSync } from '../lib/session';
import type { CookSession, Recipe } from '../lib/types';
import type { PublicRecipe, Remote } from './remote';

export interface SyncResult {
  pushed: number;
  pulled: number;
  conflicts: string[];
  pending: number;
}

async function localAll(ownerId: string) {
  return tx(['recipes', 'sessions'], 'readonly', async (t) => ({
    recipes: ((await req(t.objectStore('recipes').getAll())) as Recipe[]).filter((r) => r.ownerId === ownerId),
    sessions: ((await req(t.objectStore('sessions').getAll())) as CookSession[]).filter((s) => s.ownerId === ownerId),
  }));
}

async function putAll(recipes: Recipe[], sessions: CookSession[]) {
  if (!recipes.length && !sessions.length) return;
  await tx(['recipes', 'sessions'], 'readwrite', async (t) => {
    for (const r of recipes) await req(t.objectStore('recipes').put(r));
    for (const s of sessions) await req(t.objectStore('sessions').put(s));
  });
}

/** 처음 연결할 때 올릴 이 기기 자료 건수 */
export async function countUnlinked(): Promise<{ recipes: number; sessions: number }> {
  return tx(['recipes', 'sessions'], 'readonly', async (t) => ({
    recipes: ((await req(t.objectStore('recipes').getAll())) as Recipe[]).filter((r) => !r.ownerId).length,
    sessions: ((await req(t.objectStore('sessions').getAll())) as CookSession[]).filter((s) => !s.ownerId && s.status === 'completed').length,
  }));
}

/** 이 기기의 연결 전 자료를 계정에 묶는다(사용자 확인 후). */
export async function linkDeviceData(ownerId: string): Promise<void> {
  await tx(['recipes', 'sessions'], 'readwrite', async (t) => {
    for (const r of (await req(t.objectStore('recipes').getAll())) as Recipe[])
      if (!r.ownerId) await req(t.objectStore('recipes').put({ ...r, ownerId, syncStatus: 'pending', syncedVersion: null }));
    for (const s of (await req(t.objectStore('sessions').getAll())) as CookSession[])
      if (!s.ownerId && s.status === 'completed') await req(t.objectStore('sessions').put({ ...s, ownerId, syncStatus: 'pending' }));
  });
  notify();
}

export async function syncNow(remote: Remote, ownerId: string): Promise<SyncResult> {
  const result: SyncResult = { pushed: 0, pulled: 0, conflicts: [], pending: 0 };
  const { recipes, sessions } = await localAll(ownerId);
  const writeR: Recipe[] = [];
  const writeS: CookSession[] = [];

  // 1) 원본 올리기: 편집을 시작한 버전(syncedVersion)이 서버와 같을 때만 덮어쓴다.
  for (const r of recipes.filter((x) => x.syncStatus === 'pending')) {
    const payload = { id: r.id, version: r.version, data: stripSync(r) };
    let ok = false;
    if (r.syncedVersion == null) {
      ok = (await remote.insertRecipe(payload)) === 'ok';
    } else {
      ok = await remote.updateRecipe(payload, r.syncedVersion);
    }
    if (ok) {
      writeR.push({ ...r, syncStatus: 'synced', syncedVersion: r.version });
      result.pushed++;
      continue;
    }
    const server = await remote.getRecipe(r.id);
    if (server && sameContent(server.data, r)) {
      writeR.push({ ...r, version: server.version, syncStatus: 'synced', syncedVersion: server.version });
      continue;
    }
    // 충돌: 서버 원본을 받고, 내 편집본은 사본으로 보관한다.
    const copy: Recipe = {
      ...r,
      id: newId('recipe-'),
      title: `${r.title} (내 편집본)`,
      version: 1,
      updatedAt: nowISO(),
      syncStatus: 'pending',
      syncedVersion: null,
    };
    writeR.push(copy);
    if (server) writeR.push({ ...server.data, ownerId, syncStatus: 'synced', syncedVersion: server.version });
    result.conflicts.push(`‘${r.title}’이(가) 다른 기기에서도 바뀌어서, 내 편집본을 ‘${copy.title}’으로 따로 보관했어요`);
  }

  // 2) 완료 이력 올리기: 같은 ID·같은 내용이면 한 건 유지, 다른 내용이면 충돌.
  for (const s of sessions.filter((x) => x.status === 'completed' && x.syncStatus === 'pending')) {
    const res = await remote.insertSession({ id: s.id, data: stripSync(s) });
    if (res === 'ok') {
      writeS.push({ ...s, syncStatus: 'synced' });
      result.pushed++;
      continue;
    }
    const server = await remote.getSession(s.id);
    if (server && sameContent(server.data, s)) writeS.push({ ...s, syncStatus: 'synced' });
    else {
      writeS.push({ ...s, syncStatus: 'conflict' });
      result.conflicts.push(`‘${s.recipeSnapshot.title}’ 조리 기록이 서버 내용과 달라 덮어쓰지 않았어요`);
    }
  }
  await putAll(writeR, writeS);

  // 3) 받아오기
  const [remoteRecipes, remoteSessions] = await Promise.all([remote.listRecipes(), remote.listSessions()]);
  const { recipes: nowLocal, sessions: nowSessions } = await localAll(ownerId);
  const byId = new Map(nowLocal.map((r) => [r.id, r]));
  const sessIds = new Set(nowSessions.map((s) => s.id));
  const pullR: Recipe[] = [];
  const pullS: CookSession[] = [];
  const existingIds = await tx(['recipes', 'sessions'], 'readonly', async (t) => ({
    recipes: new Set((await req(t.objectStore('recipes').getAllKeys())) as string[]),
    sessions: new Set((await req(t.objectStore('sessions').getAllKeys())) as string[]),
  }));
  for (const rr of remoteRecipes) {
    const local = byId.get(rr.id);
    if (!local) {
      if (existingIds.recipes.has(rr.id)) continue; // 다른 계정·미연결 자료와 같은 ID면 건드리지 않음
      pullR.push({ ...rr.data, version: rr.version, ownerId, syncStatus: 'synced', syncedVersion: rr.version });
      result.pulled++;
    } else if (local.syncStatus === 'synced' && rr.version > (local.syncedVersion ?? 0)) {
      pullR.push({ ...rr.data, version: rr.version, ownerId, syncStatus: 'synced', syncedVersion: rr.version });
      result.pulled++;
    }
  }
  for (const rs of remoteSessions) {
    if (sessIds.has(rs.id) || existingIds.sessions.has(rs.id)) continue;
    pullS.push({ ...rs.data, ownerId, syncStatus: 'synced' });
    result.pulled++;
  }
  await putAll(pullR, pullS);

  const after = await localAll(ownerId);
  result.pending =
    after.recipes.filter((r) => r.syncStatus === 'pending').length +
    after.sessions.filter((s) => s.status === 'completed' && s.syncStatus === 'pending').length;
  if (writeR.length || writeS.length || pullR.length || pullS.length) notify();
  return result;
}

/**
 * 공개 레시피를 보기 전용으로 받아 온다. 내 계정 자료와 이 기기 자료는 건드리지 않는다.
 * currentOwner가 소유자면 그 레시피는 계정 동기화(syncNow)가 맡는다.
 */
export async function pullPublic(list: PublicRecipe[], currentOwner: string | null): Promise<number> {
  const writes = await tx(['recipes'], 'readonly', async (t) => {
    const out: Recipe[] = [];
    for (const rr of list) {
      if (rr.owner_id === currentOwner) continue;
      const local = (await req(t.objectStore('recipes').get(rr.id))) as Recipe | undefined;
      if (local && !(local.publicView && local.ownerId === rr.owner_id)) continue;
      if (local && rr.version <= (local.syncedVersion ?? 0)) continue;
      out.push({ ...rr.data, version: rr.version, ownerId: rr.owner_id, publicView: true, syncStatus: 'synced', syncedVersion: rr.version });
    }
    return out;
  });
  await putAll(writes, []);
  if (writes.length) notify();
  return writes.length;
}
