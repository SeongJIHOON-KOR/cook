import { useState } from 'react';
import { applyImport, buildBackup, planImport, type ImportPlan } from '../db/backup';
import { refreshRecipes, useSync } from '../sync/service';
import { fmtDateTime } from './format';

export function Settings() {
  return (
    <div className="page">
      <h1>설정</h1>
      <ServerStatus />
      <Backup />
    </div>
  );
}

function ServerStatus() {
  const s = useSync();
  if (!s.enabled) return null;
  return (
    <section className="box">
      <h2>레시피 불러오기</h2>
      <p className="muted small">레시피는 서버에서 등록·수정되고, 이 사이트는 누구나 로그인 없이 볼 수 있어요. 조리 기록과 메모는 이 기기에만 저장돼요.</p>
      <p className="small">
        상태: <SyncBadge />
        {s.lastSyncedAt && <span className="muted"> · 마지막 확인 {fmtDateTime(s.lastSyncedAt)}</span>}
      </p>
      {s.message && <p className="error small">불러오지 못했어요: {s.message}. 이 기기에 받아 둔 레시피는 계속 볼 수 있어요.</p>}
      {s.invalid.length > 0 && <p className="note small">형식이 맞지 않아 건너뛴 레시피: {s.invalid.join(', ')}</p>}
      <button onClick={() => void refreshRecipes()}>지금 새로 불러오기</button>
    </section>
  );
}

export function SyncBadge() {
  const s = useSync();
  if (!s.enabled) return null;
  const map = {
    off: ['', ''],
    loading: ['불러오는 중…', 'wait'],
    ok: ['레시피 최신', 'ok'],
    error: ['연결 안 됨', 'warn'],
  } as const;
  const [text, cls] = map[s.phase];
  return text ? <span className={`badge ${cls}`}>{text}</span> : null;
}

function Backup() {
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [exportInfo, setExportInfo] = useState<{ excluded: number; run: () => void } | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);

  async function prepareExport() {
    setMsg(null);
    setErr(null);
    const { file, excludedActive } = await buildBackup();
    const run = () => {
      const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `레시피노트-백업-${file.exportedAt.slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      setExportInfo(null);
      setMsg(`레시피 ${file.recipes.length}개, 완료 기록 ${file.completedSessions.length}개를 내보냈어요.`);
    };
    if (excludedActive > 0) setExportInfo({ excluded: excludedActive, run });
    else run();
  }

  async function onFile(f: File | undefined) {
    setMsg(null);
    setErr(null);
    setPlan(null);
    if (!f) return;
    try {
      setPlan(await planImport(await f.text()));
    } catch (e) {
      setErr(`복원할 수 없어요: ${e instanceof Error ? e.message : String(e)}. 기존 자료는 그대로예요.`);
    }
  }

  async function doImport() {
    if (!plan) return;
    try {
      await applyImport(plan);
      setMsg(`복원했어요. 새 레시피 ${plan.newRecipes.length}개, 새 조리 기록 ${plan.newSessions.length}개.`);
      setPlan(null);
    } catch (e) {
      setErr(`복원하지 못했어요: ${e instanceof Error ? e.message : String(e)}. 기존 자료는 그대로예요.`);
    }
  }

  return (
    <section className="box">
      <h2>백업과 복원</h2>
      <p className="muted small">
        레시피는 서버에 있어 어느 기기에서나 보여요. <b>조리 기록·메모는 이 브라우저에만</b> 저장돼서, 브라우저 데이터를 지우면 사라질 수 있어요.
        다른 기기로 옮길 때는 파일로 내보낸 뒤 그 기기에서 복원하세요. 파일에는 완료한 조리 기록(당시 레시피 사본 포함)과 이 기기의 레시피가 들어가고, 진행 중인
        조리는 빠져요.
      </p>
      <div className="row gap wrap">
        <button className="primary" onClick={prepareExport}>
          파일로 내보내기
        </button>
        <label className="button">
          파일에서 복원
          <input type="file" accept="application/json,.json" hidden onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
      </div>
      {exportInfo && (
        <div className="confirm">
          <p>진행 중인 조리 {exportInfo.excluded}건은 백업에 들어가지 않아요. 완료한 기록과 레시피만 내보낼게요.</p>
          <div className="row gap">
            <button onClick={() => setExportInfo(null)}>취소</button>
            <button className="primary" onClick={exportInfo.run}>
              내보내기
            </button>
          </div>
        </div>
      )}
      {plan && (
        <div className="confirm">
          <p>
            새 레시피 <b>{plan.newRecipes.length}</b>개 · 새 조리 기록 <b>{plan.newSessions.length}</b>개 · 이미 있는 같은 자료 <b>{plan.duplicates}</b>개(건너뜀) · 충돌{' '}
            <b>{plan.conflicts.length}</b>개
          </p>
          {plan.conflicts.length > 0 ? (
            <>
              <ul className="plain error small">
                {plan.conflicts.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
              <p className="small">충돌이 있어 복원을 보류했어요. 기존 자료는 그대로예요.</p>
              <button onClick={() => setPlan(null)}>닫기</button>
            </>
          ) : (
            <div className="row gap">
              <button onClick={() => setPlan(null)}>취소</button>
              <button className="primary" disabled={!plan.newRecipes.length && !plan.newSessions.length} onClick={doImport}>
                복원하기
              </button>
            </div>
          )}
        </div>
      )}
      {msg && <p className="note">{msg}</p>}
      {err && <p className="error">{err}</p>}
    </section>
  );
}
