// 아주 작은 IndexedDB 도우미
export const DB_NAME = 'recipe-note';
export const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('recipes')) db.createObjectStore('recipes', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('sessions')) {
        const s = db.createObjectStore('sessions', { keyPath: 'id' });
        s.createIndex('recipeId', 'recipeId');
      }
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
    };
    req.onsuccess = () => {
      const db = req.result;
      // 다른 탭이 새 버전을 열면 연결을 닫아 막지 않는다.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('다른 탭에서 저장소를 사용 중입니다'));
  });
  return dbPromise;
}

/** 테스트용: 연결 캐시를 비운다 */
export async function resetDBForTests() {
  const p = dbPromise;
  dbPromise = null;
  if (p) (await p.catch(() => null))?.close();
}

export const req = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

export type StoreName = 'recipes' | 'sessions' | 'meta';

/**
 * 하나의 트랜잭션 안에서 fn을 실행한다. 트랜잭션이 커밋되어야 결과를 돌려준다.
 * fn 안에서는 IDB 요청 외의 비동기 작업(fetch 등)을 하면 안 된다.
 */
export async function tx<T>(stores: StoreName[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => Promise<T>): Promise<T> {
  const db = await openDB();
  const t = db.transaction(stores, mode);
  const done = new Promise<void>((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error ?? new Error('저장이 취소되었습니다'));
  });
  let result: T;
  try {
    result = await fn(t);
  } catch (e) {
    try {
      t.abort();
    } catch {
      /* 이미 끝남 */
    }
    await done.catch(() => undefined);
    throw e;
  }
  await done;
  return result;
}
