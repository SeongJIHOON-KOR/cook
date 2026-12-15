import type { Recipe } from '../lib/types';

export const jeyuk = (): Recipe => ({
  id: 'example-01',
  version: 1,
  title: '제육볶음',
  mainIngredientId: 'pork',
  weightBasis: '손질 후',
  ingredients: [
    { id: 'pork', name: '돼지고기', qty: '500', unit: 'g', rule: 'scale' },
    { id: 'paste', name: '고추장', qty: '40', unit: 'g', rule: 'scale' },
    { id: 'soy', name: '간장', qty: '20', unit: 'mL', rule: 'scale' },
    { id: 'sugar', name: '설탕', qty: '15', unit: 'g', rule: 'scale' },
    { id: 'onion', name: '양파', qty: '0.5', unit: '개', rule: 'scale' },
    { id: 'oil', name: '식용유', qty: '5', unit: 'mL', rule: 'fixed' },
    { id: 'pepper', name: '후추', qty: null, unit: null, rule: 'text', text: '약간' },
  ],
  steps: ['밑간 후 10분 둔다.', '나머지 양념을 섞는다.'],
  updatedAt: '2026-12-15T10:00:00+09:00',
  archivedAt: null,
});
