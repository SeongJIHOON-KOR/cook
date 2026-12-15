import { describe, expect, it } from 'vitest';
import { applyRowAction, completeSession, createSession, previousRow, setTarget } from './session';
import { initWeight, weightReducer, type WeightEvent, type WeightState } from './weightInput';
import { compute } from './calc';
import { jeyuk } from '../test/fixtures';

const run = (s: WeightState, ...events: WeightEvent[]) => events.reduce(weightReducer, s);
const typed = (...raws: string[]) => raws.map((raw) => ({ type: 'change', raw }) as WeightEvent);

describe('A2 무게 입력', () => {
  it('730.55g → kg → g 정확히 복원', () => {
    let s = run(initWeight('500', 'g'), { type: 'focus' }, ...typed('730.55'), { type: 'blur' });
    s = run(s, { type: 'toggleUnit', unit: 'kg' });
    expect(s.raw).toBe('0.73055');
    s = run(s, { type: 'toggleUnit', unit: 'g' });
    expect(s.raw).toBe('730.55');
    expect(s.validG).toBe('730.55');
  });
  it('06 730 → 빈칸 → 5 → 50 → 500 한 번에 되돌리면 730', () => {
    let s = run(initWeight('500', 'g'), { type: 'focus' }, ...typed('730'), { type: 'blur' });
    s = run(s, { type: 'focus' }, ...typed('', '5', '50', '500'));
    expect(s.validG).toBe('500');
    expect(s.undo).toEqual({ g: '730', unit: 'g' });
    s = run(s, { type: 'blur' }); // 포커스가 빠져도 유지
    expect(s.undo).toEqual({ g: '730', unit: 'g' });
    s = run(s, { type: 'toggleUnit', unit: 'kg' }); // 단위 전환은 새 편집이 아님
    expect(s.undo).toEqual({ g: '730', unit: 'g' });
    s = run(s, { type: 'undo' });
    expect(s).toMatchObject({ validG: '730', raw: '730', unit: 'g', undo: null });
  });
  it('04 잘못된 값은 계산에 쓰지 않고 이전 무게 복원 가능', () => {
    let s = run(initWeight('730', 'g'), { type: 'focus' }, ...typed('0'), { type: 'blur' });
    expect(s.valid).toBe(false);
    expect(s.validG).toBe('730');
    expect(run(s, { type: 'toggleUnit', unit: 'kg' })).toBe(s); // 단위 전환 비활성
    // 다시 들어와 고쳐도 미완성 편집의 시작값 유지
    s = run(s, { type: 'focus' }, ...typed('abc'));
    expect(s.undo).toEqual({ g: '730', unit: 'g' });
    s = run(s, { type: 'undo' });
    expect(s).toMatchObject({ valid: true, validG: '730', raw: '730' });
  });
  it('다른 편집 묶음의 첫 변경은 복귀점 교체', () => {
    let s = run(initWeight('500', 'g'), { type: 'focus' }, ...typed('600'), { type: 'blur' });
    s = run(s, { type: 'focus' }, ...typed('700'));
    expect(s.undo).toEqual({ g: '600', unit: 'g' });
  });
});

describe('조리 기록', () => {
  it('06·19 730g 간장 25mL 기록 후 500g으로 변경·완료', () => {
    let s = createSession(jeyuk(), '730', 'g', 't0', 'c1');
    s = applyRowAction(s, 'soy', { type: 'custom', raw: '25' });
    s = setTarget(s, '500', 'g');
    const soy = () => s.rows.find((r) => r.ingredientId === 'soy')!;
    expect(soy()).toMatchObject({ displayedQty: '20', actualQty: '25' });
    expect(s.rows.find((r) => r.ingredientId === 'paste')!.displayedQty).toBe('40');
    s = completeSession(s, 't1');
    expect(soy()).toEqual({
      ingredientId: 'soy',
      unit: 'mL',
      calculatedQty: { n: '20', d: '1' },
      displayedQty: '20',
      actualQty: '25',
      status: 'added',
      targetGAtEntry: '730',
      displayedQtyAtEntry: '29.2',
    });
    expect(s).toMatchObject({ status: 'completed', completedAt: 't1' });
  });
  it('06 되돌리면 29.2mL, 실제 25mL 유지', () => {
    let s = createSession(jeyuk(), '730', 'g');
    s = applyRowAction(s, 'soy', { type: 'custom', raw: '25' });
    s = setTarget(setTarget(s, '500', 'g'), '730', 'g');
    expect(s.rows.find((r) => r.ingredientId === 'soy')).toMatchObject({ displayedQty: '29.2', actualQty: '25' });
  });
  it('07 한 행만 체크하면 나머지는 미확인', () => {
    let s = createSession(jeyuk(), '730', 'g');
    s = applyRowAction(s, 'paste', { type: 'asShown' });
    expect(s.rows.filter((r) => r.status === 'unrecorded')).toHaveLength(5);
  });
  it('08 미확인·생략·적당량 구분', () => {
    let s = createSession(jeyuk(), '730', 'g');
    s = applyRowAction(s, 'oil', { type: 'omit' });
    s = applyRowAction(s, 'pepper', { type: 'textAdded' });
    s = completeSession(s);
    const by = (id: string) => s.rows.find((r) => r.ingredientId === id)!;
    expect(by('soy')).toMatchObject({ status: 'unrecorded', actualQty: null });
    expect(by('oil')).toMatchObject({ status: 'omitted', actualQty: '0' });
    expect(by('pepper')).toMatchObject({ status: 'added', actualQty: null, calculatedQty: null, displayedQty: null });
    expect(previousRow(s, 'soy', 'mL').kind).toBe('unrecorded');
    expect(previousRow(s, 'oil', 'mL').kind).toBe('omitted');
    expect(previousRow(s, 'pepper', null).kind).toBe('textAdded');
    expect(previousRow(s, 'new-row', 'g').kind).toBe('none');
  });
  it('16 50.8g 표시대로 → 49g 정정 → 체크 취소', () => {
    const r = jeyuk();
    r.ingredients = [
      { id: 'meat', name: '고기', qty: '400', unit: 'g', rule: 'scale' },
      { id: 'x', name: '양념', qty: '35', unit: 'g', rule: 'scale' },
      { id: 'y', name: '물', qty: '100', unit: 'mL', rule: 'scale' },
    ];
    r.mainIngredientId = 'meat';
    let s = createSession(r, '580', 'g');
    s = applyRowAction(s, 'y', { type: 'asShown' });
    s = applyRowAction(s, 'x', { type: 'asShown' });
    expect(s.rows[0].actualQty).toBe('50.8');
    s = applyRowAction(s, 'x', { type: 'custom', raw: '49' });
    expect(s.rows[0].actualQty).toBe('49');
    s = applyRowAction(s, 'x', { type: 'uncheck' });
    expect(s.rows[0]).toMatchObject({ status: 'unrecorded', actualQty: null, targetGAtEntry: null, displayedQtyAtEntry: null, displayedQty: '50.8' });
    expect(s.rows[1].status).toBe('added');
  });
  it('0 입력은 넣지 않음 안내', () => {
    const s = createSession(jeyuk(), '730', 'g');
    expect(() => applyRowAction(s, 'soy', { type: 'custom', raw: '0' })).toThrow('넣지 않음');
  });
  it('10 완료 후 원본 편집해도 사본 유지', () => {
    const r = jeyuk();
    const done = completeSession(createSession(r, '500', 'g'));
    r.ingredients[2].qty = '18';
    expect(done.recipeSnapshot.ingredients[2].qty).toBe('20');
    const fresh = createSession(r, '500', 'g');
    expect(fresh.rows.find((x) => x.ingredientId === 'soy')).toMatchObject({ displayedQty: '18', status: 'unrecorded' });
    expect(compute(done.recipeSnapshot, '500').rows[2].displayed).toBe('20');
  });
});
