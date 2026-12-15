import type { FracJSON } from './fraction';

export const UNITS = ['g', 'kg', 'mL', 'L', '개', '큰술', '작은술', '대', '컵', '쪽', '줌', '장'] as const;
export type Unit = (typeof UNITS)[number];
export type WeightUnit = 'g' | 'kg';
export type Rule = 'scale' | 'fixed' | 'text';

export interface Ingredient {
  id: string;
  name: string;
  purpose?: string | null;
  qty: string | null; // text 규칙이면 null
  unit: Unit | null; // text 규칙이면 null
  rule: Rule;
  text?: string | null; // text 규칙에서 필수
  prep?: string | null; // 손질 상태(선택)
}

export interface Recipe {
  id: string;
  version: number;
  title: string;
  mainIngredientId: string;
  weightBasis: string; // 계량 상태, 예: 손질 후
  ingredients: Ingredient[];
  steps: string[];
  memo?: string | null;
  updatedAt: string;
  archivedAt: string | null;
  ownerId?: string | null; // C 단계
  syncStatus?: SyncStatus; // C 단계
  syncedVersion?: number | null; // C 단계: 서버에서 마지막으로 확인한 버전
  publicView?: boolean; // 로그인 없이 받아 온 공개 레시피(보기 전용)
}

export type RowStatus = 'unrecorded' | 'added' | 'omitted';

export interface CookRow {
  ingredientId: string;
  unit: Unit | null;
  calculatedQty: FracJSON | null;
  displayedQty: string | null;
  actualQty: string | null;
  status: RowStatus;
  targetGAtEntry: string | null;
  displayedQtyAtEntry: string | null;
}

export type SessionStatus = 'active' | 'completed';
export type SyncStatus = 'pending' | 'synced' | 'conflict';

export interface CookSession {
  id: string;
  recipeId: string;
  recipeSnapshot: Recipe;
  targetG: string;
  inputUnit?: WeightUnit; // 화면에서 쓰던 단위(진행 중 복원용)
  rows: CookRow[];
  note: string;
  status: SessionStatus;
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
  ownerId?: string | null;
  syncStatus?: SyncStatus;
}

export const SCHEMA_VERSION = 1;

export interface BackupFile {
  schemaVersion: number;
  exportedAt: string;
  recipes: Recipe[];
  completedSessions: CookSession[];
}
