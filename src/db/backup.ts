// 5.2 백업과 복원
import { isDecimalString } from '../lib/fraction';
import { sameContent, stripSync, nowISO } from '../lib/session';
import { SCHEMA_VERSION, type BackupFile, type CookSession, type Recipe } from '../lib/types';
import { hasErrors, validateRecipe } from '../lib/validate';
import { req, tx } from './idb';
import { getOwner, isVisible, notify } from './store';

export async function buildBackup(): Promise<{ file: BackupFile; excludedActive: number }> {
  const { recipes, sessions } = await tx(['recipes', 'sessions'], 'readonly', async (t) => ({
    recipes: ((await req(t.objectStore('recipes').getAll())) as Recipe[]).filter(isVisible),
    sessions: ((await req(t.objectStore('sessions').getAll())) as CookSession[]).filter(isVisible),
  }));
  const completed = sessions.filter((s) => s.status === 'completed');
  return {
    file: {
      schemaVersion: SCHEMA_VERSION,
      exportedAt: nowISO(),
      recipes: recipes.map(stripSync),
      completedSessions: completed.map(stripSync),
    },
    excludedActive: sessions.length - completed.length,
  };
}

export class BackupError extends Error {}

const isStr = (v: unknown): v is string => typeof v === 'string';
const isISO = (v: unknown) => isStr(v) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(v);
const isFrac = (v: unknown) =>
  !!v && typeof v === 'object' && /^-?\d+$/.test((v as { n: string }).n) && /^[1-9]\d*$/.test((v as { d: string }).d);
const nullable = <T>(v: unknown, f: (x: unknown) => x is T) => v === null || f(v);

function checkRecipe(r: Recipe, where: string) {
  if (!r || typeof r !== 'object') throw new BackupError(`${where}: 형식이 올바르지 않습니다`);
  if (!isStr(r.id) || !r.id) throw new BackupError(`${where}: ID가 없습니다`);
  if (!Number.isInteger(r.version) || r.version < 1) throw new BackupError(`${where}: 버전이 올바르지 않습니다`);
  if (!isStr(r.title) || !isStr(r.mainIngredientId) || !isStr(r.weightBasis ?? ''))
    throw new BackupError(`${where}: 필수 항목이 비었습니다`);
  if (!Array.isArray(r.ingredients) || !Array.isArray(r.steps) || !r.steps.every(isStr))
    throw new BackupError(`${where}: 재료나 조리 순서 형식이 올바르지 않습니다`);
  if (!isISO(r.updatedAt) || !(r.archivedAt === null || isISO(r.archivedAt)))
    throw new BackupError(`${where}: 날짜 형식이 올바르지 않습니다`);
  for (const i of r.ingredients) {
    if (!i || !isStr(i.id) || !isStr(i.name)) throw new BackupError(`${where}: 재료 형식이 올바르지 않습니다`);
    if (i.rule !== 'text' && !isDecimalString(i.qty)) throw new BackupError(`${where}: ‘${i.name}’ 수량이 올바르지 않습니다`);
  }
  const errs = validateRecipe(r);
  if (hasErrors(errs)) throw new BackupError(`${where}: ${[...errs.form, ...Object.values(errs.rows).flat()][0]}`);
}

function checkSession(s: CookSession, where: string) {
  if (!s || typeof s !== 'object' || !isStr(s.id) || !isStr(s.recipeId)) throw new BackupError(`${where}: 형식이 올바르지 않습니다`);
  if (s.status !== 'completed') throw new BackupError(`${where}: 완료된 기록만 복원할 수 있습니다`);
  if (!isDecimalString(s.targetG) || !isISO(s.startedAt) || !isISO(s.updatedAt) || !isISO(s.completedAt))
    throw new BackupError(`${where}: 무게나 날짜가 올바르지 않습니다`);
  checkRecipe(s.recipeSnapshot, `${where}의 원본 사본`);
  if (!Array.isArray(s.rows) || !isStr(s.note ?? '')) throw new BackupError(`${where}: 행 형식이 올바르지 않습니다`);
  const ids = new Set(s.recipeSnapshot.ingredients.map((i) => i.id));
  for (const row of s.rows) {
    if (!row || !ids.has(row.ingredientId)) throw new BackupError(`${where}: 사본에 없는 재료를 가리킵니다`);
    if (!['unrecorded', 'added', 'omitted'].includes(row.status)) throw new BackupError(`${where}: 행 상태가 올바르지 않습니다`);
    if (!nullable(row.actualQty, isDecimalString) || !nullable(row.displayedQty, isDecimalString)) throw new BackupError(`${where}: 수량이 올바르지 않습니다`);
    if (!(row.calculatedQty === null || isFrac(row.calculatedQty))) throw new BackupError(`${where}: 계산량이 올바르지 않습니다`);
    if (!nullable(row.targetGAtEntry, isDecimalString) || !nullable(row.displayedQtyAtEntry, isDecimalString))
      throw new BackupError(`${where}: 기록 당시 값이 올바르지 않습니다`);
  }
}

/** 이후 형식 버전이 생기면 여기서 원본을 바꾸지 않고 변환한다. */
function migrate(raw: { schemaVersion: unknown }): BackupFile {
  if (raw.schemaVersion === SCHEMA_VERSION) return raw as BackupFile;
  throw new BackupError(`지원하지 않는 백업 형식 버전(${String(raw.schemaVersion)})입니다`);
}

export interface ImportPlan {
  file: BackupFile;
  newRecipes: Recipe[];
  newSessions: CookSession[];
  duplicates: number;
  conflicts: string[]; // 충돌 설명
}

/** 파일을 검사하고 새 건·동일 중복·충돌 건수를 계산한다. 아무것도 저장하지 않는다. */
export async function planImport(text: string): Promise<ImportPlan> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new BackupError('파일이 손상되었거나 JSON 형식이 아닙니다');
  }
  if (!raw || typeof raw !== 'object' || !('schemaVersion' in raw)) throw new BackupError('레시피 노트 백업 파일이 아닙니다');
  const file = migrate(raw as { schemaVersion: unknown });
  if (!Array.isArray(file.recipes) || !Array.isArray(file.completedSessions) || !isISO(file.exportedAt))
    throw new BackupError('필수 항목(recipes, completedSessions, exportedAt)이 없습니다');

  const seen = new Set<string>();
  file.recipes.forEach((r, i) => {
    checkRecipe(r, `레시피 ${i + 1}번`);
    if (seen.has(r.id)) throw new BackupError(`레시피 ID가 중복되었습니다: ${r.id}`);
    seen.add(r.id);
  });
  const seenS = new Set<string>();
  file.completedSessions.forEach((s, i) => {
    checkSession(s, `조리 기록 ${i + 1}번`);
    if (seenS.has(s.id)) throw new BackupError(`조리 기록 ID가 중복되었습니다: ${s.id}`);
    seenS.add(s.id);
  });

  return tx(['recipes', 'sessions'], 'readonly', async (t) => {
    const plan: ImportPlan = { file, newRecipes: [], newSessions: [], duplicates: 0, conflicts: [] };
    const rs = t.objectStore('recipes');
    const ss = t.objectStore('sessions');
    for (const r of file.recipes) {
      const cur = (await req(rs.get(r.id))) as Recipe | undefined;
      if (!cur) plan.newRecipes.push(r);
      else if (sameContent(cur, r)) plan.duplicates++;
      else plan.conflicts.push(`레시피 ‘${r.title}’: 같은 ID에 다른 내용이 있습니다`);
    }
    for (const s of file.completedSessions) {
      if (!seen.has(s.recipeId) && !(await req(rs.get(s.recipeId))))
        throw new BackupError(`조리 기록이 없는 레시피(${s.recipeId})를 가리킵니다`);
      const cur = (await req(ss.get(s.id))) as CookSession | undefined;
      if (!cur) plan.newSessions.push(s);
      else if (sameContent(cur, s)) plan.duplicates++;
      else plan.conflicts.push(`‘${s.recipeSnapshot.title}’ 조리 기록: 같은 ID에 다른 내용이 있습니다`);
    }
    return plan;
  });
}

/** 충돌이 없을 때만 한 번에 반영한다. 실패하면 아무것도 바뀌지 않는다. */
export async function applyImport(plan: ImportPlan): Promise<void> {
  if (plan.conflicts.length) throw new BackupError('충돌이 있어 복원을 보류했습니다');
  const owner = getOwner();
  const tag = <T extends object>(x: T): T => (owner ? { ...x, ownerId: owner, syncStatus: 'pending' } : x);
  await tx(['recipes', 'sessions'], 'readwrite', async (t) => {
    for (const r of plan.newRecipes) await req(t.objectStore('recipes').add(tag({ ...r, syncedVersion: null })));
    for (const s of plan.newSessions) await req(t.objectStore('sessions').add(tag(s)));
  });
  notify();
}
