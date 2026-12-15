// 서버(Supabase)의 레시피를 읽기 전용으로 받아 온다. 등록·수정은 서버에서만 한다.
// 조리 기록은 이 기기에만 저장한다.
import { req, tx } from '../db/idb';
import { notify } from '../db/store';
import { sameContent } from '../lib/session';
import type { Recipe } from '../lib/types';
import { hasErrors, validateRecipe } from '../lib/validate';

export interface ServerRecipe {
  id: string;
  data: Recipe;
}

export interface PullResult {
  added: number;
  updated: number;
  removed: number;
  invalid: string[]; // 형식이 맞지 않아 건너뛴 레시피
}

/**
 * 서버 목록과 이 기기의 공개 레시피를 맞춘다.
 * 내용이 바뀌었으면 교체, 서버에서 지워졌으면 이 기기에서도 지운다(조리 기록은 원본 사본이 있어 남는다).
 * 이 기기에서 만든 레시피(publicView 아님)는 건드리지 않는다.
 */
export async function pullPublic(list: ServerRecipe[]): Promise<PullResult> {
  const result: PullResult = { added: 0, updated: 0, removed: 0, invalid: [] };
  const valid = new Map<string, Recipe>();
  const invalidIds = new Set<string>();
  for (const row of list) {
    const data = { ...row.data, id: row.id, archivedAt: row.data?.archivedAt ?? null } as Recipe;
    if (!data || hasErrors(validateRecipe(data))) {
      result.invalid.push(row.data?.title ?? row.id);
      invalidIds.add(row.id);
      continue;
    }
    valid.set(row.id, { ...data, version: Number.isInteger(data.version) && data.version > 0 ? data.version : 1, publicView: true, ownerId: null });
  }
  let changed = false;
  await tx(['recipes'], 'readwrite', async (t) => {
    const store = t.objectStore('recipes');
    const local = (await req(store.getAll())) as Recipe[];
    const byId = new Map(local.map((r) => [r.id, r]));
    for (const [id, r] of valid) {
      const cur = byId.get(id);
      if (cur && !cur.publicView) continue; // 같은 ID의 이 기기 자료는 보존
      if (cur && sameContent(cur, r)) continue;
      await req(store.put(r));
      if (cur) result.updated++;
      else result.added++;
      changed = true;
    }
    for (const r of local) {
      if (r.publicView && !valid.has(r.id) && !invalidIds.has(r.id)) {
        await req(store.delete(r.id));
        result.removed++;
        changed = true;
      }
    }
  });
  if (changed) notify();
  return result;
}
