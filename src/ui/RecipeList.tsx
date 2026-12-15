import { useMemo, useState } from 'react';
import { listRecipes, listSessions } from '../db/store';
import { latestCompleted } from '../lib/session';
import { CATEGORIES, UNCATEGORIZED } from '../lib/types';
import { searchKey } from '../lib/steps';
import { useSync } from '../sync/service';
import { fmtDate, mainSummary } from './format';
import { go, useLive } from './hooks';

export function RecipeList() {
  const sync = useSync();
  const canCreate = !sync.enabled;
  const [q, setQ] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [cat, setCat] = useState<string>('전체');
  const { data } = useLive(async () => {
    const [recipes, sessions] = await Promise.all([listRecipes(), listSessions()]);
    return recipes.map((r) => {
      const mine = sessions.filter((s) => s.recipeId === r.id);
      return { recipe: r, last: latestCompleted(mine), active: mine.some((s) => s.status === 'active') };
    });
  }, []);

  const catOf = (c: string | null | undefined) => (c && c.trim() ? c.trim() : UNCATEGORIZED);
  // 기본 분류 순서대로, 실제로 쓰인 분류만 보여 준다.
  const cats = useMemo(() => {
    const used = new Set((data ?? []).filter((x) => !x.recipe.archivedAt === !showArchived).map((x) => catOf(x.recipe.category)));
    const order = [...CATEGORIES, ...[...used].filter((c) => !(CATEGORIES as readonly string[]).includes(c) && c !== UNCATEGORIZED).sort(), UNCATEGORIZED];
    return order.filter((c) => used.has(c));
  }, [data, showArchived]);

  const items = useMemo(() => {
    if (!data) return [];
    const term = searchKey(q);
    return data
      .filter((x) => (showArchived ? x.recipe.archivedAt : !x.recipe.archivedAt))
      .filter((x) => cat === '전체' || catOf(x.recipe.category) === cat)
      .filter(
        (x) =>
          !term ||
          searchKey(x.recipe.title).includes(term) ||
          x.recipe.ingredients.some((i) => searchKey(i.name).includes(term)),
      )
      .sort((a, b) => {
        const ka = a.last?.completedAt ?? '';
        const kb = b.last?.completedAt ?? '';
        if (ka !== kb) return kb.localeCompare(ka);
        return b.recipe.updatedAt.localeCompare(a.recipe.updatedAt);
      });
  }, [data, q, showArchived, cat]);

  return (
    <div className="page">
      <div className="row gap">
        <input
          className="search"
          type="search"
          placeholder="요리명·재료명 검색"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="검색"
        />
        {canCreate ? (
          <button className="primary" onClick={() => go('/new')}>
            + 새 레시피
          </button>
        ) : (
          <></>
        )}
      </div>
      {cats.some((c) => c !== UNCATEGORIZED) && (
        <div className="chips" role="tablist" aria-label="분류">
          {['전체', ...cats].map((c) => (
            <button key={c} role="tab" aria-selected={cat === c} className={cat === c ? 'chip on' : 'chip'} onClick={() => setCat(c)}>
              {c}
            </button>
          ))}
        </div>
      )}
      <label className="check small">
        <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> 보관한 레시피 보기
      </label>

      {data && items.length === 0 && (
        <div className="empty">
          {data.length === 0 ? (
            <>
              <p>{sync.phase === 'error'
                  ? '레시피를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'
                  : sync.phase === 'loading' && !sync.lastSyncedAt
                    ? '레시피를 불러오는 중…'
                    : '아직 등록된 레시피가 없어요.'}</p>
              <p className="muted">레시피를 열고 오늘 주재료 무게만 넣으면 양념 양이 바로 계산돼요.</p>
            </>
          ) : (
            <p className="muted">조건에 맞는 레시피가 없어요.</p>
          )}
        </div>
      )}

      <ul className="cards">
        {items.map(({ recipe, last, active }) => (
          <li key={recipe.id}>
            <a className="card" href={`#/r/${encodeURIComponent(recipe.id)}`}>
              <div className="card-title">
                {recipe.title}
                {recipe.category && <span className="badge">{recipe.category}</span>}
                {active && <span className="badge hot">조리 중</span>}
                {recipe.archivedAt && <span className="badge">보관됨</span>}
              </div>
              <div className="muted small">
                주재료 {mainSummary(recipe)}
                {recipe.weightBasis ? ` · ${recipe.weightBasis}` : ''}
              </div>
              <div className="muted small">{last ? `마지막 조리 ${fmtDate(last.completedAt)}` : '아직 조리 기록 없음'}</div>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
