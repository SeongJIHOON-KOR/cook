// A1: 화면·저장소와 분리된 계산 함수. 인수를 변경하지 않는다.
import { div, formatFrac, fromDecimal, mul, frac, type Frac, type Rounded } from './fraction';
import { kgToG } from './parse';
import type { Ingredient, Recipe, Unit } from './types';

export const DISPLAY_DIGITS: Record<string, number> = {
  g: 1,
  mL: 1,
  kg: 4,
  L: 4,
  개: 2,
  큰술: 2,
  작은술: 2,
  대: 2,
  컵: 2,
  쪽: 2,
  줌: 2,
  장: 2,
};

const HUNDRED = frac(100n);

export const isWeightUnit = (u: string | null | undefined) => u === 'g' || u === 'kg';
export const digitsFor = (u: string) => DISPLAY_DIGITS[u] ?? 2;

export function toGrams(qty: string, unit: Unit): string {
  if (unit === 'g') return qty;
  if (unit === 'kg') return kgToG(qty);
  throw new Error(`무게 단위가 아닙니다: ${unit}`);
}

export function mainIngredient(recipe: Recipe): Ingredient | undefined {
  return recipe.ingredients.find((i) => i.id === recipe.mainIngredientId);
}

/** 주재료 계산 단위: 무게형이면 'g', 수량형이면 그 개수 단위(예: 개) */
export function baseUnit(recipe: Recipe): string {
  const main = mainIngredient(recipe);
  return !main?.unit || isWeightUnit(main.unit) ? 'g' : main.unit;
}

/** 원본 주재료 양: 무게형은 g, 수량형은 개수(정확한 십진수 문자열) */
export function baseGrams(recipe: Recipe): string {
  const main = mainIngredient(recipe);
  if (!main || !main.qty || !main.unit) throw new Error('주재료가 올바르지 않습니다');
  return isWeightUnit(main.unit) ? toGrams(main.qty, main.unit) : main.qty;
}
export const baseAmount = baseGrams;

/** 배율 = T ÷ B. 최대 소수 3자리, 반올림했을 때만 rounded=true */
export function scaleFactor(baseG: string, targetG: string): { value: Frac; display: Rounded } {
  const value = div(fromDecimal(targetG), fromDecimal(baseG));
  return { value, display: formatFrac(value, 3) };
}

/** 비례 재료 q × T ÷ B (반올림 전) */
export function scaledQty(qty: string, baseG: string, targetG: string): Frac {
  return div(mul(fromDecimal(qty), fromDecimal(targetG)), fromDecimal(baseG));
}

export function displayQty(value: Frac, unit: Unit): string {
  return formatFrac(value, digitsFor(unit)).text;
}

/**
 * 기준 비율 표시. 무게형 주재료: 무게는 %, 부피·개수·스푼은 100g당 양.
 * 수량형 주재료(예: 가지 2개): 주재료 1개당 양.
 */
export function ratioLabel(ing: Ingredient, baseG: string, mainUnit = 'g'): string | null {
  if (ing.rule !== 'scale' || !ing.qty || !ing.unit) return null;
  const B = fromDecimal(baseG);
  if (mainUnit !== 'g') {
    const per = div(fromDecimal(ing.qty), B);
    const d = ing.unit === 'L' || ing.unit === 'kg' ? 4 : 2;
    return `1${mainUnit}당 ${formatFrac(per, d).text}${ing.unit}`;
  }
  if (ing.unit === 'g' || ing.unit === 'kg') {
    const pct = div(mul(fromDecimal(toGrams(ing.qty, ing.unit)), HUNDRED), B);
    return `${formatFrac(pct, 2).text}%`;
  }
  const per = div(mul(fromDecimal(ing.qty), HUNDRED), B);
  return `100g당 ${formatFrac(per, ing.unit === 'L' ? 4 : 2).text}${ing.unit}`;
}

export interface ComputedRow {
  ingredient: Ingredient;
  isMain: boolean;
  calculated: Frac | null; // 반올림 전. 적당량은 null
  displayed: string | null; // 단위 제외 표시 문자열. 적당량은 null
  ratio: string | null; // 기준 비율 표시
}

export interface Computation {
  baseG: string;
  targetG: string;
  scale: Rounded;
  rows: ComputedRow[];
}

/** 원본 사본과 오늘의 정확한 g 값으로 전체 재료표를 계산한다. */
export function compute(recipe: Recipe, targetG: string): Computation {
  const B = baseGrams(recipe);
  const mainUnit = baseUnit(recipe);
  const scale = scaleFactor(B, targetG).display;
  const rows = recipe.ingredients.map((ing): ComputedRow => {
    const isMain = ing.id === recipe.mainIngredientId;
    if (isMain) {
      const T = fromDecimal(targetG);
      return { ingredient: ing, isMain, calculated: T, displayed: targetG, ratio: '100%' };
    }
    if (ing.rule === 'text' || !ing.qty || !ing.unit) {
      return { ingredient: ing, isMain, calculated: null, displayed: null, ratio: null };
    }
    if (ing.rule === 'fixed') {
      return { ingredient: ing, isMain, calculated: fromDecimal(ing.qty), displayed: ing.qty, ratio: null };
    }
    const c = scaledQty(ing.qty, B, targetG);
    return { ingredient: ing, isMain, calculated: c, displayed: displayQty(c, ing.unit), ratio: ratioLabel(ing, B, mainUnit) };
  });
  return { baseG: B, targetG, scale, rows };
}
