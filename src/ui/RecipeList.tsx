import { useMemo, useState } from 'react';
import { listRecipes, listSessions } from '../db/store';
import { latestCompleted } from '../lib/session';
import { useSync } from '../sync/service';
import { fmtDate, mainSummary } from './format';
import { go, useLive } from './hooks';

export function RecipeList() {
  const sync = useSync();
  const canCreate = !sync.enabled || !!sync.user;
  const [q, setQ] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const { data } = useLive(async () => {
    const [recipes, sessions] = await Promise.all([listRecipes(), listSessions()]);
    return recipes.map((r) => {
      const mine = sessions.filter((s) => s.recipeId === r.id);
      return { recipe: r, last: latestCompleted(mine), active: mine.some((s) => s.status === 'active') };
    });
  }, []);

  const items = useMemo(() => {
    if (!data) return [];
    const term = q.trim().toLowerCase();
    return data
      .filter((x) => (showArchived ? x.recipe.archivedAt : !x.recipe.archivedAt))
      .filter(
        (x) =>
          !term ||
          x.recipe.title.toLowerCase().includes(term) ||
          x.recipe.ingredients.some((i) => i.name.toLowerCase().includes(term)),
      )
      .sort((a, b) => {
        const ka = a.last?.completedAt ?? '';
        const kb = b.last?.completedAt ?? '';
        if (ka !== kb) return kb.localeCompare(ka);
        return b.recipe.updatedAt.localeCompare(a.recipe.updatedAt);
      });
  }, [data, q, showArchived]);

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
          <a className="small" href="#/settings">
            추가는 로그인 후
          </a>
        )}
      </div>
      <label className="check small">
        <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> 보관한 레시피 보기
      </label>

      {data && items.length === 0 && (
        <div className="empty">
          {data.length === 0 ? (
            <>
              <p>{sync.enabled && !sync.user && sync.message
                  ? '레시피를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'
                  : sync.enabled && !sync.lastSyncedAt && !sync.user
                    ? '레시피를 불러오는 중…'
                    : '아직 레시피가 없어요.'}</p>
              <p className="muted">평소 쓰는 양으로 한 번 등록해 두면, 다음부터는 오늘 고기 무게만 넣으면 돼요.</p>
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
                {active && <span className="badge hot">조리 중</span>}
                {recipe.archivedAt && <span className="badge">보관됨</span>}
                {recipe.syncStatus === 'pending' && <span className="badge wait">전송 대기</span>}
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
