// 조리 기록의 순수 함수. 저장소와 화면에 의존하지 않는다.
import { compute } from './calc';
import { toJSON } from './fraction';
import { parsePositive } from './parse';
import type { CookRow, CookSession, Recipe, WeightUnit } from './types';

export const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

export function newId(prefix = ''): string {
  const c = globalThis.crypto;
  const id = c && 'randomUUID' in c ? c.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return prefix + id;
}

/** 동기화용 필드를 뺀 사본 */
export function stripSync<T extends { ownerId?: unknown; syncStatus?: unknown; syncedVersion?: unknown; publicView?: unknown }>(v: T): T {
  const out = { ...v };
  delete out.publicView;
  delete out.ownerId;
  delete out.syncStatus;
  delete out.syncedVersion;
  return out;
}

/** 키 순서와 무관한 비교용 문자열 */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

export const sameContent = (a: object, b: object) => canonical(stripSync(a)) === canonical(stripSync(b));

export const nowISO = () => new Date().toISOString();

/** 현재 무게로 각 행의 계산량·표시량만 갱신한다. 실제량과 기록 당시 값은 그대로 둔다. */
export function recalcRows(rows: CookRow[], snapshot: Recipe, targetG: string): CookRow[] {
  const comp = compute(snapshot, targetG);
  return rows.map((row) => {
    const c = comp.rows.find((r) => r.ingredient.id === row.ingredientId);
    if (!c) return row;
    return { ...row, calculatedQty: c.calculated ? toJSON(c.calculated) : null, displayedQty: c.displayed };
  });
}

export function createSession(recipe: Recipe, targetG: string, inputUnit: WeightUnit, now = nowISO(), id = newId('cook-')): CookSession {
  const snapshot = stripSync(clone(recipe));
  const empty: CookRow[] = snapshot.ingredients
    .filter((i) => i.id !== snapshot.mainIngredientId)
    .map((i) => ({
      ingredientId: i.id,
      unit: i.unit,
      calculatedQty: null,
      displayedQty: null,
      actualQty: null,
      status: 'unrecorded',
      targetGAtEntry: null,
      displayedQtyAtEntry: null,
    }));
  return {
    id,
    recipeId: recipe.id,
    recipeSnapshot: snapshot,
    targetG,
    inputUnit,
    rows: recalcRows(empty, snapshot, targetG),
    note: '',
    status: 'active',
    startedAt: now,
    updatedAt: now,
    completedAt: null,
  };
}

export function setTarget(s: CookSession, targetG: string, inputUnit: WeightUnit, now = nowISO()): CookSession {
  return { ...s, targetG, inputUnit, rows: recalcRows(s.rows, s.recipeSnapshot, targetG), updatedAt: now };
}

export type RowAction =
  | { type: 'asShown' } // 넣었어요
  | { type: 'custom'; raw: string } // 다르게 넣음 / 기록 수정
  | { type: 'textAdded' } // 적당량 넣었어요
  | { type: 'omit' } // 넣지 않음
  | { type: 'uncheck' }; // 체크 취소

export class RowActionError extends Error {}

/** 행 하나만 바꾼다. 다른 행과 현재 계산값은 그대로 둔다. */
export function applyRowAction(s: CookSession, ingredientId: string, action: RowAction, now = nowISO()): CookSession {
  const rows = recalcRows(s.rows, s.recipeSnapshot, s.targetG);
  const idx = rows.findIndex((r) => r.ingredientId === ingredientId);
  if (idx < 0) throw new RowActionError('재료를 찾을 수 없습니다');
  const ing = s.recipeSnapshot.ingredients.find((i) => i.id === ingredientId)!;
  const row = rows[idx];
  let next: CookRow;
  switch (action.type) {
    case 'asShown':
      if (ing.rule === 'text') throw new RowActionError('적당량은 수치 없이 기록합니다');
      next = { ...row, status: 'added', actualQty: row.displayedQty, targetGAtEntry: s.targetG, displayedQtyAtEntry: row.displayedQty };
      break;
    case 'custom': {
      if (ing.rule === 'text') throw new RowActionError('적당량은 수치 입력을 받지 않습니다');
      const p = parsePositive(action.raw);
      if (!p.ok) {
        if (p.reason === 'zero') throw new RowActionError('넣지 않았다면 ‘넣지 않음’을 눌러 주세요');
        throw new RowActionError(p.message);
      }
      next = { ...row, status: 'added', actualQty: p.value, targetGAtEntry: s.targetG, displayedQtyAtEntry: row.displayedQty };
      break;
    }
    case 'textAdded':
      if (ing.rule !== 'text') throw new RowActionError('수치가 있는 재료입니다');
      next = { ...row, status: 'added', actualQty: null, targetGAtEntry: s.targetG, displayedQtyAtEntry: null };
      break;
    case 'omit':
      next = { ...row, status: 'omitted', actualQty: '0', targetGAtEntry: s.targetG, displayedQtyAtEntry: row.displayedQty };
      break;
    case 'uncheck':
      next = { ...row, status: 'unrecorded', actualQty: null, targetGAtEntry: null, displayedQtyAtEntry: null };
      break;
  }
  const out = rows.slice();
  out[idx] = next;
  return { ...s, rows: out, updatedAt: now };
}

export function completeSession(s: CookSession, now = nowISO()): CookSession {
  if (s.status !== 'active') return s;
  return { ...s, rows: recalcRows(s.rows, s.recipeSnapshot, s.targetG), status: 'completed', completedAt: now, updatedAt: now };
}

// 4.2 지난 기록 비교
export type PrevInfo =
  | { kind: 'none' } // 지난 기록 없음
  | { kind: 'unrecorded' }
  | { kind: 'omitted' }
  | { kind: 'textAdded' }
  | { kind: 'added'; qty: string; unit: string | null; unitChanged: boolean; targetGAtEntry: string | null; displayedQtyAtEntry: string | null };

export function previousRow(prev: CookSession | null | undefined, ingredientId: string, currentUnit: string | null): PrevInfo {
  if (!prev) return { kind: 'none' };
  const row = prev.rows.find((r) => r.ingredientId === ingredientId);
  if (!row) return { kind: 'none' };
  if (row.status === 'unrecorded') return { kind: 'unrecorded' };
  if (row.status === 'omitted') return { kind: 'omitted' };
  if (row.actualQty === null) return { kind: 'textAdded' };
  return {
    kind: 'added',
    qty: row.actualQty,
    unit: row.unit,
    unitChanged: row.unit !== currentUnit,
    targetGAtEntry: row.targetGAtEntry,
    displayedQtyAtEntry: row.displayedQtyAtEntry,
  };
}

export const latestCompleted = (sessions: CookSession[]) =>
  sessions
    .filter((s) => s.status === 'completed')
    .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))[0] ?? null;
