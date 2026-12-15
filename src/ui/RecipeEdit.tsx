import { useEffect, useMemo, useState } from 'react';
import { canEdit, getActiveSession, getRecipe, saveRecipe, setArchived } from '../db/store';
import { baseGrams, baseUnit, ratioLabel } from '../lib/calc';
import { parsePositive } from '../lib/parse';
import { newId } from '../lib/session';
import { CATEGORIES, UNITS, type Ingredient, type Recipe, type Rule, type Unit } from '../lib/types';
import { hasErrors, validateRecipe, type RecipeErrors } from '../lib/validate';
import { go } from './hooks';
import { useSync } from '../sync/service';

interface RowDraft {
  id: string;
  name: string;
  purpose: string;
  prep: string;
  rule: Rule;
  qtyRaw: string;
  unit: Unit;
  text: string;
}

interface Draft {
  id: string;
  title: string;
  category: string;
  weightBasis: string;
  mainIngredientId: string;
  rows: RowDraft[];
  stepsText: string;
  memo: string;
}

const RULE_LABEL: Record<Rule, string> = { scale: '비례', fixed: '고정', text: '적당량' };

const emptyRow = (patch: Partial<RowDraft> = {}): RowDraft => ({
  id: newId('ing-'),
  name: '',
  purpose: '',
  prep: '',
  rule: 'scale',
  qtyRaw: '',
  unit: 'g',
  text: '',
  ...patch,
});

function toDraft(r: Recipe): Draft {
  return {
    id: r.id,
    title: r.title,
    category: r.category ?? '',
    weightBasis: r.weightBasis,
    mainIngredientId: r.mainIngredientId,
    rows: r.ingredients.map((i) => ({
      id: i.id,
      name: i.name,
      purpose: i.purpose ?? '',
      prep: i.prep ?? '',
      rule: i.rule,
      qtyRaw: i.qty ?? '',
      unit: i.unit ?? 'g',
      text: i.text ?? '',
    })),
    stepsText: r.steps.join('\n'),
    memo: r.memo ?? '',
  };
}

function newDraft(): Draft {
  const main = emptyRow();
  return { id: newId('recipe-'), title: '', category: '', weightBasis: '손질 후', mainIngredientId: main.id, rows: [main, emptyRow()], stepsText: '', memo: '' };
}

/** 초안을 원본 형태로. 숫자 해석 오류는 행별로 모은다. */
function fromDraft(d: Draft, base?: Recipe): { recipe: Recipe; parseErrors: Record<string, string[]> } {
  const parseErrors: Record<string, string[]> = {};
  const ingredients: Ingredient[] = d.rows.map((r) => {
    const common = { id: r.id, name: r.name.trim(), purpose: r.purpose.trim() || null, prep: r.prep.trim() || null, rule: r.rule };
    if (r.rule === 'text') return { ...common, qty: null, unit: null, text: r.text.trim() };
    const p = parsePositive(r.qtyRaw);
    if (!p.ok) parseErrors[r.id] = [p.message];
    return { ...common, qty: p.ok ? p.value : r.qtyRaw.trim() || null, unit: r.unit, text: null };
  });
  return {
    recipe: {
      id: d.id,
      version: base?.version ?? 0,
      title: d.title.trim(),
      category: d.category.trim() || null,
      mainIngredientId: d.mainIngredientId,
      weightBasis: d.weightBasis.trim(),
      ingredients,
      steps: d.stepsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      memo: d.memo.trim() || null,
      updatedAt: base?.updatedAt ?? new Date().toISOString(),
      archivedAt: base?.archivedAt ?? null,
    },
    parseErrors,
  };
}

function safeRatios(r: Recipe): Map<string, string | null> | null {
  try {
    const B = baseGrams(r);
    return new Map(r.ingredients.map((i) => [i.id, i.id === r.mainIngredientId ? '주재료' : ratioLabel(i, B, baseUnit(r))]));
  } catch {
    return null;
  }
}

export function RecipeEdit({ id }: { id?: string }) {
  const [base, setBase] = useState<Recipe>();
  const [draft, setDraft] = useState<Draft | null>(id ? null : newDraft());
  const [errors, setErrors] = useState<RecipeErrors | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [hasActive, setHasActive] = useState(false);
  const sync = useSync();

  useEffect(() => {
    if (!id) return;
    getRecipe(id).then((r) => {
      if (!r) return setMsg('레시피를 찾을 수 없어요');
      if (!canEdit(r)) return setMsg('보기 전용 레시피예요. 레시피는 서버에서만 고칠 수 있어요.');
      setBase(r);
      setDraft(toDraft(r));
    });
    getActiveSession(id).then((s) => setHasActive(!!s));
  }, [id]);

  const preview = useMemo(() => {
    if (!draft || !base) return [];
    const before = safeRatios(base);
    const after = safeRatios(fromDraft(draft, base).recipe);
    if (!before || !after) return [];
    const out: { name: string; from: string; to: string }[] = [];
    for (const row of draft.rows) {
      if (!before.has(row.id)) continue;
      const a = before.get(row.id) ?? '—';
      const b = after.get(row.id) ?? '—';
      if (a !== b) out.push({ name: row.name || '(이름 없음)', from: a, to: b });
    }
    return out;
  }, [draft, base]);

  if (!id && sync.enabled)
    return (
      <div className="page">
        <h1>레시피 등록</h1>
        <p className="note">이 사이트는 누구나 볼 수 있는 <b>읽기 전용</b>이에요. 레시피 등록과 수정은 관리자가 서버에서 해요.</p>
        <button className="primary" onClick={() => go('/')}>
          레시피 목록으로
        </button>
      </div>
    );
  if (!draft) return <div className="page">{msg ?? '불러오는 중…'}</div>;

  const update = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const updateRow = (rid: string, patch: Partial<RowDraft>) =>
    update({ rows: draft.rows.map((r) => (r.id === rid ? { ...r, ...patch } : r)) });
  const move = (idx: number, dir: -1 | 1) => {
    const rows = draft.rows.slice();
    const j = idx + dir;
    if (j < 0 || j >= rows.length) return;
    [rows[idx], rows[j]] = [rows[j]!, rows[idx]!];
    update({ rows });
  };
  const remove = (rid: string) => update({ rows: draft.rows.filter((r) => r.id !== rid) });
  /** 용도별로 나누기: 기존 행을 새 ID 두 행으로 바꾼다(지난 기록과 연결되지 않음). */
  const split = (rid: string) => {
    const idx = draft.rows.findIndex((r) => r.id === rid);
    const src = draft.rows[idx]!;
    const a = { ...src, id: newId('ing-'), purpose: src.purpose || '용도 1' };
    const b = { ...src, id: newId('ing-'), purpose: '용도 2', qtyRaw: '' };
    const rows = draft.rows.slice();
    rows.splice(idx, 1, a, b);
    update({ rows, mainIngredientId: draft.mainIngredientId === rid ? a.id : draft.mainIngredientId });
  };

  async function save() {
    setMsg(null);
    const { recipe, parseErrors } = fromDraft(draft!, base);
    const v = validateRecipe(recipe);
    for (const [rid, e] of Object.entries(parseErrors)) v.rows[rid] = [...new Set([...e, ...(v.rows[rid] ?? []).filter((x) => !x.includes('0보다 큰 양'))])];
    setErrors(v);
    if (hasErrors(v)) {
      setMsg('표시된 항목을 고쳐 주세요');
      return;
    }
    setSaving(true);
    try {
      const saved = await saveRecipe(recipe);
      go(`/r/${encodeURIComponent(saved.id)}`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  async function toggleArchive() {
    if (!base) return;
    try {
      const r = await setArchived(base.id, !base.archivedAt);
      setBase(r);
      setMsg(r.archivedAt ? '보관했어요. 목록의 ‘보관한 레시피 보기’에서 찾을 수 있어요' : '보관을 해제했어요');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  }

  const rowErr = (rid: string) => errors?.rows[rid] ?? [];

  return (
    <div className="page">
      <h1>{id ? '레시피 편집' : '새 레시피'}</h1>
      {hasActive && <p className="note">진행 중인 조리는 시작할 때의 원본을 계속 사용해요. 여기서 고친 내용은 다음 조리부터 적용돼요.</p>}

      <label className="field">
        <span>요리명</span>
        <input value={draft.title} onChange={(e) => update({ title: e.target.value })} placeholder="예: 제육볶음" />
      </label>
      <label className="field">
        <span>분류</span>
        <input list="categories" value={draft.category} onChange={(e) => update({ category: e.target.value })} placeholder="예: 한식" />
        <datalist id="categories">
          {CATEGORIES.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </label>
      <label className="field">
        <span>주재료 계량 상태</span>
        <input value={draft.weightBasis} onChange={(e) => update({ weightBasis: e.target.value })} placeholder="예: 손질 후, 뼈 포함" />
      </label>

      <h2>재료</h2>
      <p className="muted small">
        평소 쓰는 양 그대로 적어 주세요. <b>주재료</b>(g·kg, 비례) 하나를 고르면 나머지 비율은 자동으로 계산돼요. 같은 재료라도 용도가 다르면
        따로 적어요(예: 밑간용 간장, 마무리용 간장).
      </p>
      <ul className="edit-rows">
        {draft.rows.map((r, idx) => {
          const isMain = r.id === draft.mainIngredientId;
          const errs = rowErr(r.id);
          return (
            <li key={r.id} className={`edit-row${isMain ? ' main' : ''}${errs.length ? ' has-error' : ''}`}>
              <div className="row gap wrap">
                <label className="check">
                  <input type="radio" name="main" checked={isMain} onChange={() => update({ mainIngredientId: r.id })} /> 주재료
                </label>
                <span className="spacer" />
                <button className="ghost" onClick={() => move(idx, -1)} aria-label="위로">
                  ↑
                </button>
                <button className="ghost" onClick={() => move(idx, 1)} aria-label="아래로">
                  ↓
                </button>
                <button className="ghost" onClick={() => split(r.id)} title="용도별로 나누기">
                  나누기
                </button>
                <button className="ghost danger" onClick={() => remove(r.id)}>
                  삭제
                </button>
              </div>
              <div className="grid2">
                <input value={r.name} onChange={(e) => updateRow(r.id, { name: e.target.value })} placeholder="재료 이름" aria-label="재료 이름" />
                <input value={r.purpose} onChange={(e) => updateRow(r.id, { purpose: e.target.value })} placeholder="용도(선택) 예: 밑간" aria-label="용도" />
              </div>
              <div className="row gap wrap">
                <select value={r.rule} onChange={(e) => updateRow(r.id, { rule: e.target.value as Rule })} aria-label="계산 방식">
                  {(Object.keys(RULE_LABEL) as Rule[]).map((k) => (
                    <option key={k} value={k}>
                      {RULE_LABEL[k]}
                    </option>
                  ))}
                </select>
                {r.rule === 'text' ? (
                  <input className="grow" value={r.text} onChange={(e) => updateRow(r.id, { text: e.target.value })} placeholder="예: 약간, 취향껏" aria-label="문구" />
                ) : (
                  <>
                    <input
                      className="qty"
                      inputMode="decimal"
                      value={r.qtyRaw}
                      onChange={(e) => updateRow(r.id, { qtyRaw: e.target.value })}
                      placeholder="양"
                      aria-label="양"
                    />
                    <input className="unit-in" list="unit-list" value={r.unit} onChange={(e) => updateRow(r.id, { unit: e.target.value as Unit })} aria-label="단위" />
                  </>
                )}
                <input className="grow" value={r.prep} onChange={(e) => updateRow(r.id, { prep: e.target.value })} placeholder="손질(선택)" aria-label="손질 상태" />
              </div>
              {errs.map((e) => (
                <div key={e} className="error small">
                  {e}
                </div>
              ))}
            </li>
          );
        })}
      </ul>
      <datalist id="unit-list">
        {UNITS.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
      <button onClick={() => update({ rows: [...draft.rows, emptyRow()] })}>+ 재료 추가</button>

      {preview.length > 0 && (
        <div className="note">
          <b>저장하면 바뀌는 기준 비율</b>
          <ul className="plain">
            {preview.map((p) => (
              <li key={p.name}>
                {p.name}: {p.from} → {p.to}
              </li>
            ))}
          </ul>
          <span className="small muted">다른 재료의 원본량은 그대로 두고 비율만 다시 계산해요.</span>
        </div>
      )}

      <h2>조리 순서</h2>
      <textarea rows={5} value={draft.stepsText} onChange={(e) => update({ stepsText: e.target.value })} placeholder={'한 줄에 한 단계씩\n예: 밑간 후 10분 둔다.'} />
      <h2>메모</h2>
      <textarea rows={2} value={draft.memo} onChange={(e) => update({ memo: e.target.value })} placeholder="선택" />

      {errors?.form.map((e) => (
        <p key={e} className="error">
          {e}
        </p>
      ))}
      {msg && <p className="note">{msg}</p>}
      <div className="row gap sticky-actions">
        <button onClick={() => (id ? go(`/r/${encodeURIComponent(id)}`) : go('/'))}>취소</button>
        <span className="spacer" />
        {base && <button onClick={toggleArchive}>{base.archivedAt ? '보관 해제' : '보관하기'}</button>}
        <button className="primary" disabled={saving} onClick={save}>
          저장
        </button>
      </div>
      {base && <p className="muted small">재료 이름이나 순서만 바꾸면 지난 조리 기록과 계속 연결돼요. 나누거나 지우고 새로 넣은 재료는 ‘지난 기록 없음’으로 보여요.</p>}
    </div>
  );
}
