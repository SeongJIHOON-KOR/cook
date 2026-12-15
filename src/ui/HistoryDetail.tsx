import { getSession } from '../db/store';
import type { CookRow } from '../lib/types';
import { fmtDateTime, ingLabel, originalText, qtyText, weightText } from './format';
import { useLive } from './hooks';
import { baseUnit } from '../lib/calc';

const STATUS: Record<CookRow['status'], string> = { unrecorded: '미기록', added: '넣음', omitted: '넣지 않음' };

export function HistoryDetail({ id }: { id: string }) {
  const { data: s } = useLive(() => getSession(id), [id]);
  if (s === undefined) return <div className="page">불러오는 중…</div>;
  if (!s) return <div className="page">기록을 찾을 수 없어요.</div>;
  const snap = s.recipeSnapshot;
  const main = snap.ingredients.find((i) => i.id === snap.mainIngredientId)!;
  const bu = baseUnit(snap);
  return (
    <div className="page">
      <a href={`#/r/${encodeURIComponent(s.recipeId)}`} className="small">
        ← {snap.title}
      </a>
      <h1>{snap.title} 조리 기록</h1>
      <p className="muted">
        {s.status === 'completed' ? `${fmtDateTime(s.completedAt)} 완료` : '진행 중'} · {main.name} {weightText(s.targetG, bu)}
        {snap.weightBasis ? ` (${snap.weightBasis})` : ''} · 원본 {qtyText(main.qty, main.unit)}
      </p>
      {s.syncStatus === 'conflict' && <p className="error">서버에 같은 기록이 다른 내용으로 있어 올리지 않았어요.</p>}
      <div className="table-wrap">
        <table className="hist">
          <thead>
            <tr>
              <th>재료</th>
              <th>원본</th>
              <th>최종 계산</th>
              <th>실제</th>
              <th>기록 당시</th>
            </tr>
          </thead>
          <tbody>
            {snap.ingredients.map((ing) => {
              if (ing.id === snap.mainIngredientId)
                return (
                  <tr key={ing.id} className="main">
                    <td>{ingLabel(ing)}</td>
                    <td>{originalText(ing)}</td>
                    <td colSpan={3}>{weightText(s.targetG, bu)}</td>
                  </tr>
                );
              const r = s.rows.find((x) => x.ingredientId === ing.id);
              return (
                <tr key={ing.id}>
                  <td>
                    {ingLabel(ing)}
                    {ing.optional ? ' (선택)' : ''}
                  </td>
                  <td>{originalText(ing)}</td>
                  <td>{ing.rule === 'text' ? ing.text : qtyText(r?.displayedQty ?? null, r?.unit ?? null)}</td>
                  <td>
                    {r ? STATUS[r.status] : '미기록'}
                    {r?.status === 'added' && r.actualQty !== null && ` ${qtyText(r.actualQty, r.unit)}`}
                    {r?.status === 'omitted' && ' (0)'}
                  </td>
                  <td className="small muted">
                    {r?.targetGAtEntry ? `${r.targetGAtEntry}${bu}` : ''}
                    {r?.displayedQtyAtEntry ? ` · ${qtyText(r.displayedQtyAtEntry, r.unit)}` : ''}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {s.note && (
        <>
          <h2>메모</h2>
          <p className="pre">{s.note}</p>
        </>
      )}
      <p className="muted small">이 기록은 조리할 때의 원본 사본으로 보여요. 나중에 원본을 고쳐도 바뀌지 않아요.</p>
    </div>
  );
}
