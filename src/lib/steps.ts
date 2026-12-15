// 조리 단계 문장에 나오는 재료를 찾아 오늘 분량을 붙인다. 문장 자체(시간·온도·길이)는 바꾸지 않는다.
import type { Recipe } from './types';

const norm = (s: string) => s.replace(/\s+/g, '');

/**
 * 단계 문장에서 언급된 재료 ID를 문장 순서대로 돌려준다.
 * 긴 이름부터 찾아 겹치는 짧은 이름(예: 국간장 안의 간장)은 제외한다. 주재료는 제외.
 * recipe.stepIngredients[i]가 있으면 그것을 우선한다.
 */
export function ingredientsInStep(recipe: Recipe, stepIndex: number): string[] {
  const explicit = recipe.stepIngredients?.[stepIndex];
  if (Array.isArray(explicit)) return explicit.filter((id) => recipe.ingredients.some((i) => i.id === id));
  const text = norm(recipe.steps[stepIndex] ?? '');
  if (!text) return [];
  const taken: boolean[] = new Array(text.length).fill(false);
  const found: { id: string; at: number }[] = [];
  const seenNames = new Map<string, number>(); // 같은 이름이 여러 행이면(용도별) 모두 표시
  const cands = recipe.ingredients
    .filter((i) => i.id !== recipe.mainIngredientId && norm(i.name).length > 0)
    .sort((a, b) => norm(b.name).length - norm(a.name).length);
  for (const ing of cands) {
    const name = norm(ing.name);
    if (seenNames.has(name)) {
      found.push({ id: ing.id, at: seenNames.get(name)! });
      continue;
    }
    let from = 0;
    while (from <= text.length - name.length) {
      const at = text.indexOf(name, from);
      if (at < 0) break;
      if (!taken.slice(at, at + name.length).some(Boolean)) {
        for (let k = at; k < at + name.length; k++) taken[k] = true;
        found.push({ id: ing.id, at });
        seenNames.set(name, at);
        break;
      }
      from = at + 1;
    }
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.id);
}

/** 검색용: 공백을 모두 지우고 소문자로 */
export const searchKey = (s: string) => norm(s).toLowerCase();
