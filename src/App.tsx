import { useEffect, useState } from 'react';
import { getMeta, setMeta } from './db/store';
import { HistoryDetail } from './ui/HistoryDetail';
import { useRoute } from './ui/hooks';
import { RecipeDetail } from './ui/RecipeDetail';
import { RecipeEdit } from './ui/RecipeEdit';
import { RecipeList } from './ui/RecipeList';
import { Settings, SyncBadge } from './ui/Settings';

function Page({ route }: { route: string }) {
  const parts = route.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] === 'new') return <RecipeEdit />;
  if (parts[0] === 'r' && parts[1] && parts[2] === 'edit') return <RecipeEdit key={parts[1]} id={parts[1]} />;
  if (parts[0] === 'r' && parts[1]) return <RecipeDetail id={parts[1]} />;
  if (parts[0] === 'history' && parts[1]) return <HistoryDetail id={parts[1]} />;
  if (parts[0] === 'settings') return <Settings />;
  return <RecipeList />;
}

function FirstUseNotice() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    getMeta<boolean>('noticeSeen').then((v) => setShow(!v));
  }, []);
  if (!show) return null;
  return (
    <div className="notice">
      <p>
        레시피는 로그인 없이 볼 수 있어요. 무게를 바꿔 보거나 조리 기록을 남기는 건 이 브라우저에만 저장돼요. 레시피 추가·수정은{' '}
        <a href="#/settings">설정</a>에서 로그인한 뒤에 할 수 있어요.
      </p>
      <button
        onClick={() => {
          setShow(false);
          void setMeta('noticeSeen', true);
        }}
      >
        알겠어요
      </button>
    </div>
  );
}

export function App() {
  const route = useRoute();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route]);
  return (
    <>
      <header className="top">
        <a href="#/" className="brand">
          레시피 노트
        </a>
        <span className="spacer" />
        <SyncBadge />
        <a href="#/settings" className="nav">
          설정
        </a>
      </header>
      <FirstUseNotice />
      <main>
        <Page route={route} />
      </main>
    </>
  );
}
