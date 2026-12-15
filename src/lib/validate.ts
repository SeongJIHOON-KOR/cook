// 원본 레시피 검증. 등록·변경·삭제·복원에서 같은 검사를 한다.
import { isDecimalString } from './fraction';
import { MAIN_COUNT_UNITS, type Ingredient, type Recipe } from './types';

export interface RecipeErrors {
  form: string[];
  rows: Record<string, string[]>; // ingredientId → 메시지
}

const isPositiveDecimal = (s: unknown) => isDecimalString(s) && !/^-/.test(s) && !/^0+(\.0+)?$/.test(s);

function rowErrors(ing: Ingredient, isMain: boolean): string[] {
  const e: string[] = [];
  if (!ing.name || !ing.name.trim()) e.push('재료 이름을 입력해 주세요');
  if (ing.rule === 'text') {
    if (!ing.text || !ing.text.trim()) e.push('‘약간’ 같은 문구를 입력해 주세요');
  } else if (ing.rule === 'scale' || ing.rule === 'fixed') {
    if (!isPositiveDecimal(ing.qty)) e.push('0보다 큰 양을 입력해 주세요');
    if (typeof ing.unit !== 'string' || !ing.unit.trim() || ing.unit.length > 12) e.push(`‘${ing.name || '재료'}’의 단위를 적어 주세요(예: g, 큰술, 밥숟가락)`);
  } else {
    e.push('계산 방식이 올바르지 않습니다');
  }
  if (isMain) {
    if (ing.unit !== 'g' && ing.unit !== 'kg' && !(MAIN_COUNT_UNITS as readonly string[]).includes(ing.unit ?? ''))
      e.push(`주재료 ‘${ing.name}’는 g·kg 또는 ${MAIN_COUNT_UNITS.join('·')} 단위여야 해요(지금: ${ing.unit ?? '없음'})`);
    if (ing.rule !== 'scale') e.push('주재료는 ‘비례’ 방식이어야 해요');
  }
  return e;
}

export function validateRecipe(r: Recipe): RecipeErrors {
  const errors: RecipeErrors = { form: [], rows: {} };
  if (!r.title || !r.title.trim()) errors.form.push('요리명을 입력해 주세요');
  if (r.category != null && typeof r.category !== 'string') errors.form.push('분류 형식이 올바르지 않습니다');
  if (!Array.isArray(r.ingredients)) {
    errors.form.push('재료 목록이 없습니다');
    return errors;
  }
  const ids = new Set<string>();
  for (const ing of r.ingredients) {
    if (!ing.id || ids.has(ing.id)) errors.form.push('재료 ID가 비었거나 중복되었습니다');
    ids.add(ing.id);
  }
  const mains = r.ingredients.filter((i) => i.id === r.mainIngredientId);
  if (mains.length !== 1) errors.form.push('주재료를 하나 골라 주세요');
  if (r.ingredients.length - mains.length < 1) errors.form.push('주재료 외에 재료를 하나 이상 넣어 주세요');
  for (const ing of r.ingredients) {
    const e = rowErrors(ing, ing.id === r.mainIngredientId);
    if (e.length) errors.rows[ing.id] = e;
  }
  return errors;
}

export const hasErrors = (e: RecipeErrors) => e.form.length > 0 || Object.keys(e.rows).length > 0;
export const isValidRecipe = (r: Recipe) => !hasErrors(validateRecipe(r));
