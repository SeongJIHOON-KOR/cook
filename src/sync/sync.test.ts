import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { DB_NAME, resetDBForTests } from '../db/idb';
import * as store from '../db/store';
import { createSession } from '../lib/session';
import { jeyuk } from '../test/fixtures';
import { memoryRemote } from './remote';
import { countUnlinked, linkDeviceData, pullPublic, syncNow } from './sync';

async function freshDevice() {
  await resetDBForTests();
  await new Promise<void>((res) => {
    const r = indexedDB.deleteDatabase(DB_NAME);
    r.onsuccess = r.onerror = r.onblocked = () => res();
  });
}

beforeEach(async () => {
  await freshDevice();
  store.setOwner(null);
});

describe('11 동기화', () => {
  it('기기 자료 연결 → 다른 기기에서 받아오기', async () => {
    const remote = memoryRemote();
    const r = await store.saveRecipe(jeyuk());
    const { session } = await store.ensureActiveSession(r.id, () => createSession(r, '730', 'g'));
    await store.finishSession(session.id);
    expect(await countUnlinked()).toEqual({ recipes: 1, sessions: 1 });
    store.setOwner('u1');
    await linkDeviceData('u1');
    const res = await syncNow(remote, 'u1');
    expect(res).toMatchObject({ pushed: 2, pending: 0, conflicts: [] });
    expect(remote.recipes.get(r.id)!.data.ownerId).toBeUndefined();

    await freshDevice(); // 태블릿
    store.setOwner('u1');
    const res2 = await syncNow(remote, 'u1');
    expect(res2.pulled).toBe(2);
    expect((await store.listRecipes())[0].title).toBe('제육볶음');
    expect(await store.listSessions()).toHaveLength(1);
  });

  it('전송 끊김 → 대기 유지 → 재시도 시 한 건', async () => {
    const remote = memoryRemote();
    store.setOwner('u1');
    const r = await store.saveRecipe(jeyuk());
    expect(r.syncStatus).toBe('pending');
    remote.offline = true;
    await expect(syncNow(remote, 'u1')).rejects.toThrow();
    expect((await store.getRecipe(r.id))!.syncStatus).toBe('pending');
    remote.offline = false;
    await syncNow(remote, 'u1');
    await syncNow(remote, 'u1');
    expect(remote.recipes.size).toBe(1);
    expect((await store.getRecipe(r.id))!.syncStatus).toBe('synced');
  });

  it('다른 기기에서 먼저 바뀐 원본 → 내 편집본은 사본으로 보관', async () => {
    const remote = memoryRemote();
    store.setOwner('u1');
    const r = await store.saveRecipe(jeyuk());
    await syncNow(remote, 'u1');
    // 다른 기기가 먼저 v2를 올림
    remote.recipes.set(r.id, { id: r.id, version: 2, data: { ...remote.recipes.get(r.id)!.data, title: '제육볶음(PC)', version: 2 } });
    await store.saveRecipe({ ...(await store.getRecipe(r.id))!, title: '제육볶음(폰)' });
    const res = await syncNow(remote, 'u1');
    expect(res.conflicts).toHaveLength(1);
    const titles = (await store.listRecipes()).map((x) => x.title).sort();
    expect(titles).toEqual(['제육볶음(PC)', '제육볶음(폰) (내 편집본)']);
    await syncNow(remote, 'u1');
    expect(remote.recipes.size).toBe(2);
  });

  it('같은 조리 ID에 다른 내용 → 충돌, 덮어쓰지 않음', async () => {
    const remote = memoryRemote();
    store.setOwner('u1');
    const r = await store.saveRecipe(jeyuk());
    const { session } = await store.ensureActiveSession(r.id, () => createSession(r, '730', 'g'));
    const done = (await store.finishSession(session.id))!;
    remote.sessions.set(done.id, { id: done.id, data: { ...done, note: '다른 내용', ownerId: undefined, syncStatus: undefined } });
    const res = await syncNow(remote, 'u1');
    expect(res.conflicts).toHaveLength(1);
    expect(remote.sessions.get(done.id)!.data.note).toBe('다른 내용');
  });

  it('다른 계정 자료는 보이지도 올라가지도 않음', async () => {
    const remote = memoryRemote();
    store.setOwner('u1');
    await store.saveRecipe(jeyuk());
    store.setOwner('u2');
    const res = await syncNow(remote, 'u2');
    expect(res.pushed).toBe(0);
    expect(remote.recipes.size).toBe(0);
    expect(await store.listRecipes()).toHaveLength(0);
  });
});

describe('공개 보기', () => {
  it('로그인 없이 공개 레시피를 보기 전용으로 받는다', async () => {
    const data = jeyuk();
    const n = await pullPublic([{ id: data.id, version: 3, data, owner_id: 'hoon' }], null);
    expect(n).toBe(1);
    const r = (await store.listRecipes())[0]!;
    expect(r).toMatchObject({ title: '제육볶음', publicView: true, ownerId: 'hoon' });
    expect(store.canEdit(r)).toBe(false);
    await expect(store.saveRecipe({ ...r, title: '바꿈' })).rejects.toThrow('보기 전용');
    // 같은 버전은 다시 쓰지 않고, 새 버전은 갱신
    expect(await pullPublic([{ id: data.id, version: 3, data, owner_id: 'hoon' }], null)).toBe(0);
    expect(await pullPublic([{ id: data.id, version: 4, data: { ...data, title: '제육볶음2' }, owner_id: 'hoon' }], null)).toBe(1);
    // 소유자가 로그인하면 고칠 수 있다
    store.setOwner('hoon');
    const mine = (await store.listRecipes())[0]!;
    expect(store.canEdit(mine)).toBe(true);
    const saved = await store.saveRecipe({ ...mine, title: '제육볶음3' });
    expect(saved).toMatchObject({ syncStatus: 'pending', version: 5 });
    expect(saved.publicView).toBeUndefined();
  });
  it('이 기기 자료와 같은 ID면 덮어쓰지 않는다', async () => {
    await store.saveRecipe(jeyuk());
    expect(await pullPublic([{ id: 'example-01', version: 9, data: { ...jeyuk(), title: 'x' }, owner_id: 'hoon' }], null)).toBe(0);
  });
});
