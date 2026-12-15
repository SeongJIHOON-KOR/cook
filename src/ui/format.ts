import { inUnit } from '../lib/weightInput';
import type { Ingredient, Recipe, WeightUnit } from '../lib/types';

export const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' }) : '';
export const fmtDateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

export const qtyText = (q: string | null, unit: string | null) => (q === null ? '' : `${q}${unit ?? ''}`);
export const weightText = (g: string, unit: WeightUnit = 'g') => `${inUnit(g, unit)}${unit}`;

export function ingLabel(i: Ingredient) {
  return i.purpose ? `${i.name} (${i.purpose})` : i.name;
}

export function originalText(i: Ingredient) {
  if (i.rule === 'text') return i.text ?? '';
  return qtyText(i.qty, i.unit);
}

export function mainSummary(r: Recipe) {
  const m = r.ingredients.find((i) => i.id === r.mainIngredientId);
  return m ? `${m.name} ${qtyText(m.qty, m.unit)}` : '';
}
