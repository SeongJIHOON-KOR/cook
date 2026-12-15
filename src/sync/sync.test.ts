import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { DB_NAME, resetDBForTests } from '../db/idb';
import * as store from '../db/store';
import { createSession } from '../lib/session';
import { jeyuk } from '../test/fixtures';
import { pullPublic } from './sync';

beforeEach(async () => {
  await resetDBForTests();
  await new Promise<void>((res) => {
    const r = indexedDB.deleteDatabase(DB_NAME);
    r.onsuccess = r.onerror = r.onblocked = () => res();
  });
});

describe('서버 레시피 받기', () => {
  it('받기·갱신·삭제, 보기 전용', async () => {
    const data = jeyuk();
    expect(await pullPublic([{ id: data.id, data }])).toMatchObject({ added: 1 });
    const r = (await store.listRecipes())[0]!;
    expect(r).toMatchObject({ title: '제육볶음', publicView: true });
    expect(store.canEdit(r)).toBe(false);
    await expect(store.saveRecipe({ ...r, title: '바꿈' })).rejects.toThrow('보기 전용');
    expect(await pullPublic([{ id: data.id, data }])).toMatchObject({ added: 0, updated: 0 });
    expect(await pullPublic([{ id: data.id, data: { ...data, title: '제육2' } }])).toMatchObject({ updated: 1 });
    // 조리 기록은 이 기기에만, 서버에서 지워져도 기록은 남는다
    const cur = (await store.getRecipe(data.id))!;
    const { session } = await store.ensureActiveSession(cur.id, () => createSession(cur, '730', 'g'));
    await store.finishSession(session.id);
    expect(await pullPublic([])).toMatchObject({ removed: 1 });
    expect(await store.listRecipes()).toHaveLength(0);
    expect((await store.getSession(session.id))!.recipeSnapshot.title).toBe('제육2');
  });
  it('형식이 틀린 레시피는 건너뛰고, 이 기기 자료는 보존', async () => {
    await store.saveRecipe(jeyuk());
    const bad = { ...jeyuk(), id: 'bad', mainIngredientId: 'soy' };
    const res = await pullPublic([{ id: 'example-01', data: { ...jeyuk(), title: 'x' } }, { id: 'bad', data: bad }]);
    expect(res.invalid).toEqual(['제육볶음']);
    expect((await store.getRecipe('example-01'))!.title).toBe('제육볶음');
  });
});
