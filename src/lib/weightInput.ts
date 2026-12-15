// A2: 오늘 무게 입력칸 상태. 확인창 없이 매번 재계산하고, 한 번의 편집 묶음을 통째로 되돌린다.
import { gToKg, kgToG, parsePositive } from './parse';
import type { WeightUnit } from './types';

export interface WeightPoint {
  g: string;
  unit: WeightUnit;
}

export interface WeightState {
  raw: string; // 입력칸 원문(강제 변환하지 않음)
  unit: WeightUnit;
  validG: string; // 마지막 유효 무게(g, 정확한 값)
  valid: boolean;
  error: string | null;
  groupOpen: boolean; // 현재 포커스에서 이미 값을 고쳤는지
  undo: WeightPoint | null; // 되돌리기 복귀점
}

export type WeightEvent =
  | { type: 'focus' }
  | { type: 'blur' }
  | { type: 'change'; raw: string }
  | { type: 'toggleUnit'; unit: WeightUnit }
  | { type: 'undo' }
  | { type: 'reset'; g: string; unit: WeightUnit };

export const inUnit = (g: string, unit: WeightUnit) => (unit === 'kg' ? gToKg(g) : g);

export function initWeight(g: string, unit: WeightUnit): WeightState {
  return { raw: inUnit(g, unit), unit, validG: g, valid: true, error: null, groupOpen: false, undo: null };
}

export function weightReducer(s: WeightState, e: WeightEvent): WeightState {
  switch (e.type) {
    case 'focus':
    case 'blur':
      return { ...s, groupOpen: false };
    case 'change': {
      let undo = s.undo;
      if (!s.groupOpen && s.valid) undo = { g: s.validG, unit: s.unit };
      // 유효하지 않은 상태로 떠났다면 미완성 편집의 시작값(기존 복귀점)을 유지한다.
      const p = parsePositive(e.raw);
      if (p.ok) {
        const g = s.unit === 'kg' ? kgToG(p.value) : p.value;
        return { ...s, raw: e.raw, validG: g, valid: true, error: null, groupOpen: true, undo };
      }
      return { ...s, raw: e.raw, valid: false, error: p.message, groupOpen: true, undo: undo ?? { g: s.validG, unit: s.unit } };
    }
    case 'toggleUnit':
      if (!s.valid || e.unit === s.unit) return s;
      if (!['g', 'kg'].includes(s.unit) || !['g', 'kg'].includes(e.unit)) return s; // 개수 단위는 바꾸지 않음
      return { ...s, unit: e.unit, raw: inUnit(s.validG, e.unit) };
    case 'undo': {
      const target = s.undo ?? (s.valid ? null : { g: s.validG, unit: s.unit });
      if (!target) return s;
      return { ...initWeight(target.g, target.unit) };
    }
    case 'reset':
      return initWeight(e.g, e.unit);
  }
}
