import { describe, expect, it } from 'vitest';
import { compute, displayQty, ratioLabel, scaledQty, scaleFactor } from './calc';
import { toJSON } from './fraction';
import { gToKg, kgToG, parsePositive } from './parse';
import { validateRecipe, hasErrors } from './validate';
import { jeyuk } from '../test/fixtures';
import type { Recipe, Unit } from './types';

const shown = (r: Recipe, targetG: string) =>
  Object.fromEntries(compute(r, targetG).rows.map((row) => [row.ingredient.id, row.displayed ?? row.ingredient.text]));

describe('01·02·03 제육볶음 계산', () => {
  it('01 730g → 1.46배', () => {
    const r = jeyuk();
    const before = JSON.stringify(r);
    const c = compute(r, '730');
    expect(c.scale).toEqual({ text: '1.46', rounded: false });
    expect(shown(r, '730')).toMatchObject({ pork: '730', paste: '58.4', soy: '29.2', sugar: '21.9', onion: '0.73' });
    expect(JSON.stringify(r)).toBe(before); // 인수 불변
  });
  it('02 0.73kg → 333g → 500g', () => {
    const r = jeyuk();
    expect(shown(r, kgToG('0.73'))).toMatchObject({ soy: '29.2' });
    expect(compute(r, '333').scale).toEqual({ text: '0.666', rounded: false });
    expect(compute(r, '331').scale).toEqual({ text: '0.662', rounded: false });
    expect(compute(r, '333.3').scale).toEqual({ text: '0.667', rounded: true });
    expect(shown(r, '500')).toMatchObject({ paste: '40', soy: '20', sugar: '15', onion: '0.5' });
  });
  it('02 730.55g ↔ kg 20회 왕복', () => {
    let g = '730.55';
    for (let i = 0; i < 20; i++) {
      const kg = gToKg(g);
      expect(kg).toBe('0.73055');
      g = kgToG(kg);
      expect(g).toBe('730.55');
    }
  });
  it('03 1kg', () => {
    const r = jeyuk();
    const s = shown(r, kgToG('1'));
    expect(s).toMatchObject({ paste: '80', soy: '40', oil: '5', pepper: '약간' });
    expect(r.steps[0]).toContain('10분');
  });
});

describe('05 자동 시험 입력', () => {
  const cases: { id: string; baseG: string; targetG: string; qty: string; unit: Unit; expected: string }[] = [
    { id: '05a', baseG: '400', targetG: '100', qty: '0.1', unit: 'g', expected: '0.025' },
    { id: '05b', baseG: '400', targetG: '580', qty: '35', unit: 'g', expected: '50.8' },
    { id: '05c', baseG: '400', targetG: '600', qty: '1', unit: '개', expected: '1.5' },
    { id: '05d', baseG: '100', targetG: '113', qty: '15', unit: 'g', expected: '17' },
    { id: '05e', baseG: '300', targetG: '100', qty: '10', unit: 'g', expected: '3.3' },
  ];
  for (const c of cases) {
    it(c.id, () => {
      expect(displayQty(scaledQty(c.qty, c.baseG, c.targetG), c.unit)).toBe(c.expected);
    });
  }
  it('05e 계산량은 10/3 보존', () => {
    expect(toJSON(scaledQty('10', '300', '100'))).toEqual({ n: '10', d: '3' });
  });
  it('배율 반올림 시에만 약', () => {
    expect(scaleFactor('300', '100').display).toEqual({ text: '0.333', rounded: true });
    expect(scaleFactor('400', '580').display).toEqual({ text: '1.45', rounded: false });
  });
});

describe('07 용도별 행', () => {
  it('간장 15mL·5mL → 21.9mL·7.3mL', () => {
    const r = jeyuk();
    r.ingredients = [
      r.ingredients[0],
      { id: 'soy-a', name: '간장', purpose: '밑간', qty: '15', unit: 'mL', rule: 'scale' },
      { id: 'soy-b', name: '간장', purpose: '마무리', qty: '5', unit: 'mL', rule: 'scale' },
    ];
    expect(shown(r, '730')).toMatchObject({ 'soy-a': '21.9', 'soy-b': '7.3' });
  });
});

describe('13 쉼표 입력', () => {
  it.each([
    ['730,55', '730.55'],
    ['0,730', '0.73'],
    ['.5', '0.5'],
    [',5', '0.5'],
    [' 12 ', '12'],
  ])('%s → %s', (raw, v) => {
    expect(parsePositive(raw)).toEqual({ ok: true, value: v });
  });
  it('0,730kg → 730g', () => {
    const p = parsePositive('0,730');
    expect(p.ok && kgToG(p.value)).toBe('730');
  });
  it.each([
    ['1,234', 'ambiguous'],
    ['1,2.3', 'invalid'],
    ['', 'empty'],
    ['0', 'zero'],
    ['0.0', 'zero'],
    ['-5', 'negative'],
    ['abc', 'invalid'],
    ['1e3', 'invalid'],
    ['1 2', 'invalid'],
    ['5.', 'incomplete'],
    ['1..2', 'invalid'],
  ])('%s 보류 (%s)', (raw, reason) => {
    const p = parsePositive(raw);
    expect(p.ok).toBe(false);
    if (!p.ok) expect(p.reason).toBe(reason);
  });
});

describe('14 주재료 조건', () => {
  const withMain = (patch: (r: Recipe) => void) => {
    const r = jeyuk();
    patch(r);
    return hasErrors(validateRecipe(r));
  };
  it('mL 행, 고정 행, 0g 행, 없는 ID → 거부', () => {
    expect(withMain((r) => (r.mainIngredientId = 'soy'))).toBe(true);
    expect(withMain((r) => (r.ingredients[0].rule = 'fixed'))).toBe(true);
    expect(withMain((r) => (r.ingredients[0].qty = '0'))).toBe(true);
    expect(withMain((r) => (r.mainIngredientId = 'nope'))).toBe(true);
  });
  it('양수 비례 kg 행 → 허용', () => {
    expect(withMain((r) => Object.assign(r.ingredients[0], { qty: '0.5', unit: 'kg' }))).toBe(false);
    expect(compute(Object.assign(jeyuk(), { ingredients: jeyuk().ingredients.map((i) => (i.id === 'pork' ? { ...i, qty: '0.5', unit: 'kg' as const } : i)) }), '730').scale.text).toBe('1.46');
  });
});

describe('18 비율 표시', () => {
  it('700g에 7g → 1%, 300g에 10g → 3.33%, 20mL → 100g당 6.67mL', () => {
    expect(ratioLabel({ id: 'a', name: 'a', qty: '7', unit: 'g', rule: 'scale' }, '700')).toBe('1%');
    expect(ratioLabel({ id: 'b', name: 'b', qty: '10', unit: 'g', rule: 'scale' }, '300')).toBe('3.33%');
    expect(ratioLabel({ id: 'c', name: 'c', qty: '20', unit: 'mL', rule: 'scale' }, '300')).toBe('100g당 6.67mL');
  });
  it('제육 기준 비율', () => {
    const rows = compute(jeyuk(), '500').rows;
    expect(rows.map((r) => r.ratio)).toEqual(['100%', '8%', '100g당 4mL', '3%', '100g당 0.1개', null, null]);
  });
});

describe('개수 단위 추가', () => {
  it('대파 0.5대 → 300g에서 600g이면 1대', () => {
    expect(displayQty(scaledQty('0.5', '300', '600'), '대')).toBe('1');
    expect(ratioLabel({ id: 'p', name: '대파', qty: '0.5', unit: '대', rule: 'scale' }, '300')).toBe('100g당 0.17대');
  });
});

describe('분류', () => {
  it('분류는 선택, 문자열만 허용', () => {
    expect(hasErrors(validateRecipe({ ...jeyuk(), category: '한식' }))).toBe(false);
    expect(hasErrors(validateRecipe({ ...jeyuk(), category: null }))).toBe(false);
    expect(hasErrors(validateRecipe({ ...jeyuk(), category: 3 as unknown as string }))).toBe(true);
  });
});

describe('02 수량형 주재료', () => {
  const gaji = (): Recipe => ({
    ...jeyuk(),
    id: 'gaji',
    mainIngredientId: 'gaji',
    weightBasis: '',
    ingredients: [
      { id: 'gaji', name: '가지', qty: '2', unit: '개', rule: 'scale' },
      { id: 'pa', name: '대파', qty: '0.5', unit: '대', rule: 'scale' },
      { id: 'chili', name: '고춧가루', qty: '2', unit: '밥숟가락', rule: 'scale' },
      { id: 'pork', name: '돼지고기', qty: '50', unit: 'g', rule: 'scale', optional: true },
      { id: 'buchu', name: '부추', qty: null, unit: null, rule: 'text', text: '적당량' },
    ],
  });
  it('가지 2개 → 3개는 1.5배', () => {
    const c = compute(gaji(), '3');
    expect(c.scale).toEqual({ text: '1.5', rounded: false });
    expect(c.rows.map((r) => r.displayed ?? r.ingredient.text)).toEqual(['3', '0.75', '3', '75', '적당량']);
    expect(c.rows.map((r) => r.ratio)).toEqual(['100%', '1개당 0.25대', '1개당 1밥숟가락', '1개당 25g', null]);
  });
  it('수량형 주재료와 밥숟가락 단위는 저장 가능, mL 주재료는 거부', () => {
    expect(validateRecipe(gaji())).toEqual({ form: [], rows: {} });
    const bad = gaji();
    bad.ingredients[0] = { ...bad.ingredients[0]!, unit: 'mL' };
    expect(hasErrors(validateRecipe(bad))).toBe(true);
  });
  it('5개 → 2개는 0.4배', () => {
    const r = gaji();
    r.ingredients[0] = { ...r.ingredients[0]!, qty: '5' };
    r.ingredients[1] = { id: 'g', name: '고추장', qty: '1.5', unit: '큰술', rule: 'scale' };
    expect(compute(r, '2').rows[1]!.displayed).toBe('0.6');
    expect(compute(r, '2').scale.text).toBe('0.4');
  });
});

describe('04 단계별 오늘 분량', () => {
  it('어묵볶음 4단계는 설탕·맛술·간장, 국간장 안의 간장은 겹치지 않음', async () => {
    const { ingredientsInStep } = await import('./steps');
    const r: Recipe = {
      ...jeyuk(),
      mainIngredientId: 'eomuk',
      ingredients: [
        { id: 'eomuk', name: '어묵', qty: '320', unit: 'g', rule: 'scale' },
        { id: 'sugar', name: '설탕', qty: '1', unit: '큰술', rule: 'scale' },
        { id: 'mirin', name: '맛술', qty: '3', unit: '큰술', rule: 'scale' },
        { id: 'soy', name: '간장', qty: '2.5', unit: '큰술', rule: 'scale' },
        { id: 'guk', name: '국간장', qty: '1', unit: '작은술', rule: 'scale' },
        { id: 'garlic', name: '다진 마늘', qty: '0.5', unit: '큰술', rule: 'scale' },
      ],
      steps: ['데친 어묵을 넣고 설탕(1큰술), 맛술(3큰술), 간장(2.5큰술)을 넣어 양념하기', '국간장과 다진마늘을 넣는다'],
    };
    expect(ingredientsInStep(r, 0)).toEqual(['sugar', 'mirin', 'soy']);
    expect(ingredientsInStep(r, 1)).toEqual(['guk', 'garlic']);
    expect(compute(r, '640').rows.filter((x) => ['sugar', 'mirin', 'soy'].includes(x.ingredient.id)).map((x) => x.displayed)).toEqual(['2', '6', '5']);
  });
  it('08 검색 키는 띄어쓰기 무시', async () => {
    const { searchKey } = await import('./steps');
    expect(searchKey('다진 마늘')).toBe(searchKey('다진마늘'));
  });
});
