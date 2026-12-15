import { useState } from 'react';
import { applyImport, buildBackup, planImport, type ImportPlan } from '../db/backup';
import { answerLinkPrompt, dismissConflicts, runSync, signIn, signOut, signUp, useSync } from '../sync/service';
import { fmtDateTime } from './format';

export function Settings() {
  return (
    <div className="page">
      <h1>설정</h1>
      <Account />
      <Backup />
    </div>
  );
}

function Account() {
  const s = useSync();
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  if (!s.enabled) return null;

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="box">
      <h2>계정과 동기화</h2>
      {!s.ready ? (
        <p className="muted">확인 중…</p>
      ) : s.user ? (
        <>
          <p>
            <b>{s.user.email}</b> 계정으로 로그인했어요. PC·태블릿에서도 같은 계정으로 로그인하면 레시피와 완료한 조리 기록이 함께 보여요.
          </p>
          {s.linkPrompt && (
            <div className="confirm">
              <p>
                이 기기에 있던 레시피 <b>{s.linkPrompt.recipes}개</b>와 완료한 조리 기록 <b>{s.linkPrompt.sessions}개</b>를 <b>{s.user.email}</b> 계정에
                올릴까요?
              </p>
              <div className="row gap">
                <button onClick={() => answerLinkPrompt(false)}>이 기기에만 두기</button>
                <button className="primary" onClick={() => answerLinkPrompt(true)}>
                  올리기
                </button>
              </div>
            </div>
          )}
          <p className="small">
            상태: <SyncBadge />
            {s.lastSyncedAt && <span className="muted"> · 마지막 확인 {fmtDateTime(s.lastSyncedAt)}</span>}
          </p>
          {s.message && <p className="error small">{s.message} (30초 뒤 자동으로 다시 시도해요)</p>}
          {s.conflicts.length > 0 && (
            <div className="note">
              <ul className="plain">
                {s.conflicts.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
              <button className="ghost" onClick={dismissConflicts}>
                확인
              </button>
            </div>
          )}
          <p className="muted small">진행 중인 조리는 이 기기에만 있어요. 완료하면 다른 기기에서도 보여요.</p>
          <div className="row gap">
            <button disabled={busy} onClick={() => run(runSync)}>
              지금 동기화
            </button>
            <span className="spacer" />
            <button className="ghost" disabled={busy} onClick={() => run(signOut)}>
              로그아웃
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="muted small">레시피는 로그인 없이 어느 기기에서든 볼 수 있어요. 레시피를 추가하거나 고치려면 관리자 계정으로 로그인해 주세요.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(() => signIn(email, pw));
            }}
          >
            <label className="field">
              <span>이메일</span>
              <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </label>
            <label className="field">
              <span>비밀번호 (6자 이상)</span>
              <input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={6} />
            </label>
            <div className="row gap">
              <button type="submit" className="primary" disabled={busy}>
                로그인
              </button>
              <button
                type="button"
                disabled={busy || !email || pw.length < 6}
                onClick={() =>
                  run(async () => {
                    const r = await signUp(email, pw);
                    if (r === 'checkEmail') setMsg('가입 확인 메일을 보냈어요. 메일의 링크를 누른 뒤 로그인해 주세요.');
                  })
                }
              >
                처음이에요 (가입)
              </button>
            </div>
          </form>
        </>
      )}
      {msg && <p className="note">{msg}</p>}
    </section>
  );
}

export function SyncBadge() {
  const s = useSync();
  if (!s.enabled || !s.ready) return null;
  const map = {
    off: ['기기에만 저장', ''],
    signedOut: ['보기 전용', ''],
    idle: ['동기화 완료', 'ok'],
    syncing: ['동기화 중…', 'wait'],
    pending: ['기기에 보관 중 · 전송 대기', 'wait'],
    error: ['전송 대기 · 다시 시도 예정', 'warn'],
  } as const;
  const [text, cls] = map[s.phase];
  return <span className={`badge ${cls}`}>{text}</span>;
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
        레시피는 이 브라우저에 저장돼요. 브라우저 데이터를 지우면 사라질 수 있으니, 가끔 파일로 내보내 두세요. 다른 기기로 옮길 때도 이 파일을 쓰면 돼요.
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
