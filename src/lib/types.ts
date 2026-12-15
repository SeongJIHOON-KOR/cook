import type { FracJSON } from './fraction';

/** 입력 화면에서 고를 수 있는 단위. 데이터에는 다른 단위(예: 밥숟가락)도 그대로 보존한다. */
export const UNITS = ['g', 'kg', 'mL', 'L', '개', '큰술', '작은술', '밥숟가락', '대', '컵', '쪽', '줌', '장'] as const;
export type Unit = string;
/** 주재료로 쓸 수 있는 개수 단위(무게 대신 개수로 계산) */
export const MAIN_COUNT_UNITS = ['개', '대', '쪽', '장'] as const;
/** 오늘 주재료 입력 단위: g·kg 또는 주재료의 개수 단위 */
export type WeightUnit = string;
export type Rule = 'scale' | 'fixed' | 'text';
export const CATEGORIES = ['한식', '중식', '일식', '양식', '분식', '디저트'] as const;
export const UNCATEGORIZED = '기타';

export interface Ingredient {
  id: string;
  name: string;
  purpose?: string | null;
  qty: string | null; // text 규칙이면 null
  unit: Unit | null; // text 규칙이면 null
  rule: Rule;
  text?: string | null; // text 규칙에서 필수
  prep?: string | null; // 손질 상태(선택)
  optional?: boolean; // 선택 재료(넣어도 되고 빼도 됨)
}

export interface Recipe {
  id: string;
  version: number;
  title: string;
  category?: string | null; // 분류(한식·중식·일식 등), 선택
  mainIngredientId: string;
  weightBasis: string; // 계량 상태, 예: 손질 후
  ingredients: Ingredient[];
  steps: string[];
  stepIngredients?: string[][] | null; // 단계별로 쓰는 재료 ID(선택). 없으면 문장에서 재료명을 찾는다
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
