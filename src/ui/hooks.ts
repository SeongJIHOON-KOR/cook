import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { subscribe } from '../db/store';

/** 저장소가 바뀔 때마다 다시 읽는다(다른 탭 변경 포함). */
export function useLive<T>(load: () => Promise<T>, deps: unknown[]): { data: T | undefined; error: unknown; reload: () => void } {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<unknown>(null);
  const seq = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(() => {
    const my = ++seq.current;
    load().then(
      (v) => my === seq.current && (setData(v), setError(null)),
      (e) => my === seq.current && setError(e),
    );
  }, deps);
  useEffect(() => {
    run();
    const off = subscribe(run);
    return () => {
      off();
    };
  }, [run]);
  return { data, error, reload: run };
}

function getHash() {
  return location.hash.replace(/^#/, '') || '/';
}
export function useRoute(): string {
  return useSyncExternalStore(
    (l) => {
      window.addEventListener('hashchange', l);
      return () => window.removeEventListener('hashchange', l);
    },
    getHash,
  );
}
export const go = (path: string) => {
  location.hash = path;
};
