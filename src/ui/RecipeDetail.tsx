import { useEffect, useReducer, useRef, useState } from 'react';
import {
  canEdit,
  discardSession,
  ensureActiveSession,
  finishSession,
  getRecipe,
  listSessions,
  updateActiveSession,
} from '../db/store';
import { compute, type Computation } from '../lib/calc';
import {
  applyRowAction,
  createSession,
  latestCompleted,
  previousRow,
  RowActionError,
  setTarget,
  type PrevInfo,
  type RowAction,
} from '../lib/session';
import type { CookRow, CookSession, Ingredient, Recipe, WeightUnit } from '../lib/types';
import { initWeight, inUnit, weightReducer } from '../lib/weightInput';
import { kgToG } from '../lib/parse';
import { baseUnit, isWeightUnit } from '../lib/calc';
import { ingredientsInStep } from '../lib/steps';
import { fmtDate, fmtDateTime, originalText, qtyText, weightText } from './format';
import { go, useLive } from './hooks';

export function RecipeDetail({ id }: { id: string }) {
  const { data, error } = useLive(async () => {
    const [recipe, sessions] = await Promise.all([getRecipe(id), listSessions(id)]);
    return { recipe, sessions };
  }, [id]);

  if (error) return <div className="page error">불러오지 못했어요: {String(error)}</div>;
  if (!data) return <div className="page">불러오는 중…</div>;
  if (!data.recipe) return <div className="page">레시피를 찾을 수 없어요. <a href="#/">목록으로</a></div>;
  return <Cook key={data.recipe.id} recipe={data.recipe} sessions={data.sessions} />;
}

function mainOf(r: Recipe) {
  return r.ingredients.find((i) => i.id === r.mainIngredientId)!;
}

function Cook({ recipe, sessions }: { recipe: Recipe; sessions: CookSession[] }) {
  const active = sessions.find((s) => s.status === 'active') ?? null;
  const completed = sessions.filter((s) => s.status === 'completed').sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
  const prev = latestCompleted(sessions);
  // 진행 중이면 시작 시점 사본으로 계산한다.
  const source = active?.recipeSnapshot ?? recipe;
  const main = mainOf(source);

  const [w, dispatch] = useReducer(weightReducer, undefined, () =>
    active ? initWeight(active.targetG, active.inputUnit ?? 'g') : initWeight(...baseWeight(recipe)),
  );

  const [msg, setMsg] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | 'discard' | 'complete'>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [note, setNote] = useState(active?.note ?? '');
  const noteDirty = useRef(false);
  const activeId = active?.id ?? null;

  // 다른 탭에서 진행 기록이 생기거나 바뀌면 메모를 맞춘다(입력 중이 아닐 때).
  useEffect(() => {
    if (!noteDirty.current) setNote(active?.note ?? '');
  }, [active?.note, activeId]);

  // 유효한 무게가 바뀔 때마다 진행 중 기록을 갱신한다.
  const lastSavedTarget = useRef(active ? `${active.targetG}|${active.inputUnit ?? 'g'}` : '');
  useEffect(() => {
    if (!activeId || !w.valid) return;
    const key = `${w.validG}|${w.unit}`;
    if (key === lastSavedTarget.current) return;
    lastSavedTarget.current = key;
    updateActiveSession(activeId, (s) => setTarget(s, w.validG, w.unit))
      .then(() => setSaveError(null))
      .catch((e) => setSaveError(`기기에 저장하지 못했어요: ${String(e)}`));
  }, [activeId, w.valid, w.validG, w.unit]);

  let comp: Computation | null = null;
  try {
    comp = w.valid ? compute(source, w.validG) : null;
  } catch {
    comp = null;
  }

  const rowsById = new Map((active?.rows ?? []).map((r) => [r.ingredientId, r]));
  const locked = !w.valid;

  async function withSession(fn: (s: CookSession) => CookSession): Promise<CookSession | null> {
    setMsg(null);
    try {
      let sid = activeId;
      if (!sid) {
        const { session } = await ensureActiveSession(recipe.id, () => createSession(recipe, w.validG, w.unit));
        sid = session.id;
        lastSavedTarget.current = `${w.validG}|${w.unit}`;
      }
      const res = await updateActiveSession(sid, (s) => fn(setTarget(s, w.validG, w.unit)));
      setSaveError(null);
      return res;
    } catch (e) {
      if (e instanceof RowActionError) setMsg(e.message);
      else setSaveError(`기기에 저장하지 못했어요. 다시 눌러 주세요. (${String(e)})`);
      return null;
    }
  }
  const act = (ingredientId: string, action: RowAction) => withSession((s) => applyRowAction(s, ingredientId, action));

  async function start() {
    await withSession((s) => s);
  }
  async function saveNote() {
    if (!activeId && !note.trim()) return;
    const res = await withSession((s) => ({ ...s, note, updatedAt: new Date().toISOString() }));
    if (res) noteDirty.current = false;
  }
  async function complete() {
    if (!activeId || locked) return;
    if (noteDirty.current) await saveNote();
    await updateActiveSession(activeId, (s) => setTarget(s, w.validG, w.unit));
    const done = await finishSession(activeId);
    setConfirm(null);
    dispatch({ type: 'reset', g: w.validG, unit: w.unit });
    if (done) go(`/history/${encodeURIComponent(done.id)}`);
  }
  async function discard() {
    if (!activeId) return;
    await discardSession(activeId);
    setConfirm(null);
    noteDirty.current = false;
    setNote('');
    const [g, u] = baseWeight(recipe);
    dispatch({ type: 'reset', g, unit: u });
    lastSavedTarget.current = '';
  }

  const undoTarget = w.undo ?? (!w.valid ? { g: w.validG, unit: w.unit } : null);

  return (
    <div className="page cook">
      <div className="row gap">
        <h1 className="grow">
          {recipe.title}
          {recipe.category && <span className="badge">{recipe.category}</span>}
        </h1>
        {canEdit(recipe) && (
          <button className="ghost" onClick={() => go(`/r/${encodeURIComponent(recipe.id)}/edit`)}>
            편집
          </button>
        )}
      </div>
      {recipe.archivedAt && <p className="note">보관한 레시피예요. 편집 화면에서 보관을 해제할 수 있어요.</p>}
      {active && active.recipeSnapshot.version !== recipe.version && (
        <p className="note small">조리를 시작한 뒤 원본이 바뀌었어요. 이번 조리는 시작할 때의 원본으로 계산해요.</p>
      )}

      {/* 오늘 무게 */}
      <section className="weight-panel">
        <div className="weight-row">
          <label className="weight-label" htmlFor="today-weight">
            오늘 {main.name}
          </label>
          <input
            id="today-weight"
            className={`weight-input${w.valid ? '' : ' invalid'}`}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={w.raw}
            onFocus={() => dispatch({ type: 'focus' })}
            onBlur={() => dispatch({ type: 'blur' })}
            onChange={(e) => dispatch({ type: 'change', raw: e.target.value })}
          />
          {isWeightUnit(w.unit) ? (
          <div className="seg" role="group" aria-label="단위">
            {(['g', 'kg'] as const).map((u) => (
              <button key={u} className={w.unit === u ? 'on' : ''} disabled={locked} onClick={() => dispatch({ type: 'toggleUnit', unit: u })}>
                {u}
              </button>
            ))}
          </div>
          ) : (
            <span className="unit-label">{w.unit}</span>
          )}
          <span className="scale" aria-live="polite">
            {comp ? (
              <b>
                ×{comp.scale.rounded ? '약 ' : ''}
                {comp.scale.text}
              </b>
            ) : null}
          </span>
        </div>
        <div className="weight-meta small">
          <span className="muted">
            원본 {qtyText(main.qty, main.unit)}
            {source.weightBasis ? ` · ${source.weightBasis}` : ''}
          </span>
          {!comp && <span className="error">{w.error}</span>}
          <span className="spacer" />
          {undoTarget && (
            <button className="link" onClick={() => dispatch({ type: 'undo' })}>
              {w.valid ? `${weightText(undoTarget.g, undoTarget.unit)}${ro(undoTarget.unit)} 되돌리기` : `이전 무게(${weightText(undoTarget.g, undoTarget.unit)}) 복원`}
            </button>
          )}
        </div>
      </section>

      <nav className="quick-nav" aria-label="바로가기">
        <button className="link" onClick={() => document.getElementById('sec-ings')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
          재료
        </button>
        <button className="link" onClick={() => document.getElementById('sec-steps')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
          조리 순서
        </button>
        <button className="link" onClick={() => document.getElementById('sec-record')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
          기록
        </button>
      </nav>

      {confirm === 'discard' && (
        <div className="confirm">
          <p>
            지금 진행 중인 <b>{recipe.title}</b> 기록(체크한 재료와 메모)만 삭제해요. 원본 레시피와 지난 완료 기록은 그대로 남아요.
          </p>
          <div className="row gap">
            <button onClick={() => setConfirm(null)}>취소</button>
            <button className="danger-fill" onClick={discard}>
              버리기
            </button>
          </div>
        </div>
      )}
      {confirm === 'complete' && (
        <div className="confirm">
          <p>
            오늘 {main.name} {weightText(w.validG, w.unit)} 기준으로 완료할까요?
            {active && active.rows.some((r) => r.status === 'unrecorded') && ' 아직 확인하지 않은 재료는 ‘미기록’으로 남아요.'}
          </p>
          <div className="row gap">
            <button onClick={() => setConfirm(null)}>계속 조리</button>
            <button className="primary" disabled={locked} onClick={complete}>
              완료
            </button>
          </div>
        </div>
      )}
      {msg && <p className="note">{msg}</p>}
      {saveError && <p className="error">{saveError}</p>}

      <div className="cook-grid">
      {/* 재료표 */}
      <section className="cook-main" id="sec-ings">
        <div className="ing-header">
          <h2>재료</h2>
          {active ? (
            <span className="badge hot" title={`${fmtDateTime(active.startedAt)} 시작`}>
              조리 중
            </span>
          ) : null}
          <span className="spacer" />
          <label className="check small">
            <input type="checkbox" checked={showOriginal} onChange={(e) => setShowOriginal(e.target.checked)} /> 원본량
          </label>
          {active ? (
            <>
              <button className="ghost danger small-btn" onClick={() => setConfirm('discard')}>
                버리기
              </button>
              <button className="primary small-btn" disabled={locked} onClick={() => setConfirm('complete')}>
                완료
              </button>
            </>
          ) : (
            <button className="primary small-btn" disabled={locked} onClick={start} title="무게만 바꿔 보는 동안에는 기록이 남지 않아요">
              조리 시작
            </button>
          )}
        </div>
        {!active && <p className="muted small hint">재료 왼쪽 ○를 누르면 넣은 것으로 체크하며 조리 기록이 시작돼요.</p>}
        {groupIngredients(source).map((g) => (
          <div key={g.name} className="ing-group">
            {g.name && <div className="ing-group-title">{g.name}</div>}
            <ul className="ing-list">
              {g.items.map((ing) => {
                const c = comp?.rows.find((r) => r.ingredient.id === ing.id);
                const isMain = ing.id === source.mainIngredientId;
                return (
                  <IngredientRow
                    key={ing.id}
                    ing={ing}
                    isMain={isMain}
                    today={isMain ? (w.valid ? inUnit(w.validG, w.unit) : null) : (c?.displayed ?? null)}
                    todayUnit={isMain ? w.unit : ing.unit}
                    ratio={c?.ratio ?? null}
                    row={rowsById.get(ing.id) ?? null}
                    prev={isMain ? null : previousRow(prev, ing.id, ing.unit)}
                    showOriginal={showOriginal}
                    locked={locked}
                    hasPrev={!!prev}
                    baseUnit={baseUnit(source)}
                    onAction={(a) => act(ing.id, a)}
                  />
                );
              })}
            </ul>
          </div>
        ))}
      </section>

      <div className="cook-side">
      {/* 조리 순서 */}
      <section id="sec-steps">
        <h2>조리 순서</h2>
        {source.steps.length > 0 ? (
          <>
            <p className="note small">
              문장 속 수치는 원본 {qtyText(main.qty, main.unit)} 기준이에요. 단계 아래 <b>오늘 넣을 양</b>을 보세요.
            </p>
            <ol className="steps">
              {source.steps.map((st, i) => {
                const ids = ingredientsInStep(source, i);
                const parts = ids
                  .map((id) => {
                    const ing = source.ingredients.find((x) => x.id === id)!;
                    const c = comp?.rows.find((r) => r.ingredient.id === id);
                    const amt = ing.rule === 'text' ? ing.text : c?.displayed != null ? qtyText(c.displayed, ing.unit) : null;
                    return amt ? `${ing.name} ${amt}` : null;
                  })
                  .filter(Boolean);
                return (
                  <li key={i}>
                    {st}
                    {parts.length > 0 && comp && (
                      <div className="step-today">
                        오늘 넣을 양 · <b>{parts.join(' / ')}</b>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          </>
        ) : (
          <p className="muted small">조리 순서 미등록</p>
        )}
      </section>
      {source.memo && (
        <section>
          <h2>레시피 메모</h2>
          <p className="pre">{source.memo}</p>
        </section>
      )}

      {/* 메모 */}
      <section id="sec-record">
        <h2>
          이번 조리 메모 <span className="badge">이 브라우저에 저장</span>
        </h2>
        <textarea
          rows={2}
          value={note}
          placeholder="예: 덜 짜서 좋았음"
          onChange={(e) => {
            noteDirty.current = true;
            setNote(e.target.value);
          }}
          onBlur={() => activeId && noteDirty.current && saveNote()}
        />
        <div className="row">
          <span className="spacer" />
          <button disabled={locked || (!activeId && !note.trim())} onClick={saveNote}>
            메모 저장
          </button>
        </div>
      </section>

      {/* 지난 조리 */}
      <section>
        <h2>
          지난 조리 <span className="badge">이 브라우저에 저장</span>
        </h2>
        {prev ? (
          <div className="prev-summary">
            <div>
              가장 최근: <b>{fmtDate(prev.completedAt)}</b> · {mainOf(prev.recipeSnapshot).name} {weightText(prev.targetG, baseUnit(prev.recipeSnapshot))}
              {prev.recipeSnapshot.weightBasis ? ` (${prev.recipeSnapshot.weightBasis})` : ''}
            </div>
            {prev.note && <div className="pre">메모: {prev.note}</div>}
          </div>
        ) : (
          <p className="muted small">아직 완료한 조리가 없어요.</p>
        )}
        {completed.length > 0 && (
          <ul className="plain history">
            {completed.map((x) => (
              <li key={x.id}>
                <a href={`#/history/${encodeURIComponent(x.id)}`}>
                  {fmtDateTime(x.completedAt)} · {weightText(x.targetG, baseUnit(x.recipeSnapshot))}
                  {x.note ? ` · ${x.note.slice(0, 20)}` : ''}
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
      </div>
      </div>
    </div>
  );
}

/** 원본 주재료 양을 [계산 값, 입력 단위]로. 무게형은 g 값, 수량형은 개수 */
function baseWeight(r: Recipe): [string, WeightUnit] {
  const m = mainOf(r);
  if (m.unit === 'kg') return [kgToG(m.qty!), 'kg'];
  return [m.qty!, m.unit ?? 'g'];
}

/** 단위 뒤 조사: 받침이 있으면 ‘으로’ */
const ro = (unit: string) => (/[개대]$/.test(unit) ? '로' : '으로');


function prevText(p: PrevInfo | null, hasPrev: boolean, bu = 'g'): string | null {
  if (!p || !hasPrev) return null;
  switch (p.kind) {
    case 'none':
      return '지난 기록 없음';
    case 'unrecorded':
      return '지난번: 미기록';
    case 'omitted':
      return '지난번: 넣지 않음';
    case 'textAdded':
      return '지난번: 넣음(수치 없음)';
    case 'added':
      return `지난번: ${p.qty}${p.unit ?? ''}${p.unitChanged ? ` (당시 단위 ${p.unit})` : ''}${
        p.targetGAtEntry ? ` · 당시 ${p.targetGAtEntry}${bu}` : ''
      }`;
  }
}

/** 용도(purpose)별로 묶는다. 용도가 없는 재료는 ‘재료’ 묶음. 묶음이 하나면 제목을 숨긴다. */
function groupIngredients(r: Recipe): { name: string; items: Ingredient[] }[] {
  const groups: { name: string; items: Ingredient[] }[] = [];
  for (const ing of r.ingredients) {
    const name = ing.id === r.mainIngredientId ? '재료' : ing.purpose?.trim() || '재료';
    let g = groups.find((x) => x.name === name);
    if (!g) groups.push((g = { name, items: [] }));
    g.items.push(ing);
  }
  return groups.length === 1 ? [{ name: '', items: groups[0]!.items }] : groups;
}

function IngredientRow(props: {
  ing: Ingredient;
  isMain: boolean;
  today: string | null;
  todayUnit: string | null;
  ratio: string | null;
  row: CookRow | null;
  prev: PrevInfo | null;
  hasPrev: boolean;
  baseUnit: string;
  showOriginal: boolean;
  locked: boolean;
  onAction: (a: RowAction) => Promise<unknown>;
}) {
  const { ing, isMain, today, todayUnit, ratio, row, prev, showOriginal, locked, onAction } = props;
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState<string | null>(null);
  const status = row?.status ?? 'unrecorded';
  const isText = ing.rule === 'text';
  const ratioText = isMain ? '기준' : ing.rule === 'fixed' ? '고정' : isText ? '' : ratio;

  async function toggle() {
    if (status === 'unrecorded') await onAction(isText ? { type: 'textAdded' } : { type: 'asShown' });
    else await onAction({ type: 'uncheck' });
  }
  async function submitCustom() {
    if (custom === null) return;
    const res = await onAction({ type: 'custom', raw: custom });
    if (res) {
      setCustom(null);
      setOpen(false);
    }
  }

  const recordedNote =
    row && status === 'omitted'
      ? '넣지 않음'
      : row && status === 'added' && row.actualQty !== null && row.actualQty !== row.displayedQty
        ? `실제 ${qtyText(row.actualQty, row.unit)}${row.targetGAtEntry ? ` (당시 ${row.targetGAtEntry}${props.baseUnit} 기준 ${qtyText(row.displayedQtyAtEntry, row.unit)})` : ''}`
        : null;
  const prevNote = props.hasPrev ? prevText(prev, true, props.baseUnit) : null;

  return (
    <li className={`ing${isMain ? ' main' : ''} st-${status}`}>
      <div className="ing-line">
        {isMain ? (
          <span className="chk-space" />
        ) : (
          <button
            className={`chk ${status}`}
            disabled={locked || (!isText && today === null)}
            onClick={toggle}
            aria-label={status === 'unrecorded' ? `${ing.name} 넣었어요` : `${ing.name} 체크 취소`}
            title={status === 'unrecorded' ? '넣었어요' : '체크 취소'}
          >
            <span className="chk-dot">{status === 'added' ? '✓' : status === 'omitted' ? '–' : ''}</span>
          </button>
        )}
        <span className="ing-name">
          {ing.name}
          {ing.optional && <span className="opt-tag">선택</span>}
          {ing.prep && <span className="ing-prep">{ing.prep}</span>}
        </span>
        {ratioText && <span className="ing-ratio">{ratioText}</span>}
        <span className="ing-amt">
          {isText ? ing.text : today !== null ? qtyText(today, todayUnit) : '—'}
          {showOriginal && <span className="ing-orig">원본 {originalText(ing)}</span>}
        </span>
        {isMain ? (
          <span className="more-space" />
        ) : (
          <button className="more" onClick={() => setOpen(!open)} aria-label={`${ing.name} 기록 옵션`} aria-expanded={open}>
            ⋯
          </button>
        )}
      </div>
      {(recordedNote || prevNote) && (
        <div className="ing-sub small">
          {recordedNote && <span className="recorded">{recordedNote}</span>}
          {prevNote && <span className="muted">{prevNote}</span>}
        </div>
      )}
      {open && !isMain && (
        <div className="ing-opts">
          {custom !== null ? (
            <>
              <input
                className="qty"
                inputMode="decimal"
                autoFocus
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submitCustom()}
                aria-label="실제로 넣은 양"
                placeholder="실제 양"
              />
              <span>{ing.unit}</span>
              <button className="primary" disabled={locked} onClick={submitCustom}>
                기록
              </button>
              <button onClick={() => setCustom(null)}>취소</button>
            </>
          ) : (
            <>
              {!isText && (
                <button disabled={locked} onClick={() => setCustom(status === 'added' ? (row?.actualQty ?? '') : '')}>
                  {status === 'added' ? '기록 수정' : '다르게 넣음'}
                </button>
              )}
              {status !== 'omitted' && (
                <button disabled={locked} onClick={() => onAction({ type: 'omit' }).then(() => setOpen(false))}>
                  넣지 않음
                </button>
              )}
              {status !== 'unrecorded' && (
                <button className="ghost" disabled={locked} onClick={() => onAction({ type: 'uncheck' }).then(() => setOpen(false))}>
                  체크 취소
                </button>
              )}
            </>
          )}
        </div>
      )}
    </li>
  );
}
