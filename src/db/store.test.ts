import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDBForTests, DB_NAME } from './idb';
import * as store from './store';
import { applyImport, buildBackup, planImport } from './backup';
import { applyRowAction, createSession } from '../lib/session';
import { jeyuk } from '../test/fixtures';

beforeEach(async () => {
  await resetDBForTests();
  await new Promise<void>((res) => {
    const r = indexedDB.deleteDatabase(DB_NAME);
    r.onsuccess = r.onerror = r.onblocked = () => res();
  });
  store.setOwner(null);
});

async function seed() {
  const r = await store.saveRecipe(jeyuk());
  return r;
}

describe('저장소', () => {
  it('14 주재료 조건 위반은 저장 거부', async () => {
    const r = jeyuk();
    r.mainIngredientId = 'soy';
    await expect(store.saveRecipe(r)).rejects.toThrow('주재료');
    expect(await store.listRecipes()).toHaveLength(0);
  });

  it('15·09 조회만으로 생성 0건, 첫 체크에 1건, 두 탭에서도 1건', async () => {
    const r = await seed();
    expect(await store.listSessions(r.id)).toHaveLength(0);
    const make = () => createSession(r, '730', 'g');
    const [a, b] = await Promise.all([store.ensureActiveSession(r.id, make), store.ensureActiveSession(r.id, make)]);
    expect(a.session.id).toBe(b.session.id);
    expect([a.created, b.created].filter(Boolean)).toHaveLength(1);
    expect(await store.listSessions(r.id)).toHaveLength(1);
    // 다른 요리는 별도
    const other = await store.saveRecipe({ ...jeyuk(), id: 'other', title: '카레' });
    await store.ensureActiveSession(other.id, () => createSession(other, '500', 'g'));
    expect(await store.listSessions(r.id)).toHaveLength(1);
    // 버리기 → 진행 건만 제거
    await store.discardSession(a.session.id);
    expect(await store.listSessions(r.id)).toHaveLength(0);
    expect(await store.getRecipe(r.id)).toBeTruthy();
  });

  it('완료는 한 건, 보관은 진행 중이면 막힘', async () => {
    const r = await seed();
    const { session } = await store.ensureActiveSession(r.id, () => createSession(r, '730', 'g'));
    await expect(store.setArchived(r.id, true)).rejects.toThrow('진행 중');
    await store.updateActiveSession(session.id, (s) => applyRowAction(s, 'soy', { type: 'custom', raw: '25' }));
    const [x, y] = await Promise.all([store.finishSession(session.id), store.finishSession(session.id)]);
    expect(x!.completedAt).toBe(y!.completedAt);
    expect((await store.listSessions(r.id)).filter((s) => s.status === 'completed')).toHaveLength(1);
    const archived = await store.setArchived(r.id, true);
    expect(archived.archivedAt).not.toBeNull();
    expect(archived.version).toBe(2);
  });

  it('계정이 다르면 기록을 보여 주지 않는다', async () => {
    store.setOwner('user-a');
    await seed();
    store.setOwner('user-b');
    expect(await store.listRecipes()).toHaveLength(0);
    store.setOwner('user-a');
    expect(await store.listRecipes()).toHaveLength(1);
  });
});

describe('12 백업과 복원', () => {
  async function makeBackup() {
    const r = await seed();
    const { session } = await store.ensureActiveSession(r.id, () => createSession(r, '730', 'g'));
    await store.finishSession(session.id);
    await store.ensureActiveSession(r.id, () => createSession(r, '500', 'g'));
    const { file, excludedActive } = await buildBackup();
    expect(excludedActive).toBe(1);
    return JSON.stringify(file);
  }
  async function wipe() {
    await resetDBForTests();
    await new Promise<void>((res) => {
      const q = indexedDB.deleteDatabase(DB_NAME);
      q.onsuccess = q.onerror = q.onblocked = () => res();
    });
  }

  it('빈 환경에 복원, 재복원 시 중복 없음', async () => {
    const text = await makeBackup();
    await wipe();
    const plan = await planImport(text);
    expect([plan.newRecipes.length, plan.newSessions.length, plan.duplicates, plan.conflicts.length]).toEqual([1, 1, 0, 0]);
    await applyImport(plan);
    const again = await planImport(text);
    expect([again.newRecipes.length, again.newSessions.length, again.duplicates]).toEqual([0, 0, 2]);
    await applyImport(again);
    expect(await store.listRecipes()).toHaveLength(1);
    expect(await store.listSessions()).toHaveLength(1);
  });

  it('손상·미지원 버전·충돌 파일은 기존 자료와 진행 중 조리 유지', async () => {
    const text = await makeBackup();
    await expect(planImport('{bad')).rejects.toThrow('손상');
    await expect(planImport(JSON.stringify({ ...JSON.parse(text), schemaVersion: 99 }))).rejects.toThrow('지원하지 않는');
    const broken = JSON.parse(text);
    broken.recipes[0].mainIngredientId = 'soy';
    await expect(planImport(JSON.stringify(broken))).rejects.toThrow('주재료');
    const conflict = JSON.parse(text);
    conflict.recipes[0].title = '다른 제육';
    const plan = await planImport(JSON.stringify(conflict));
    expect(plan.conflicts).toHaveLength(1);
    await expect(applyImport(plan)).rejects.toThrow('충돌');
    expect((await store.listSessions()).map((s) => s.status).sort()).toEqual(['active', 'completed']);
    expect((await store.listRecipes())[0].title).toBe('제육볶음');
  });
});
