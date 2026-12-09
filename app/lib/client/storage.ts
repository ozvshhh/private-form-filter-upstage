// 클라이언트 측 IndexedDB 저장소 — 파일·필드 지속성
// 서버 저장 없이 브라우저 내에서만 작업 보존 (프라이버시 정책 준수)
// 필드 데이터 직렬화는 호출자가 담당 (FormField 구조 복잡)

import type { FileFormat } from '../types';

const DB_NAME = 'formfills';
const DB_VERSION = 1;
const STORE_FILES = 'files';
const STORE_FIELDS = 'fields';

let dbPromise: Promise<IDBDatabase> | null = null;
let dbInstance: IDBDatabase | null = null;

function isDBClosed(db: IDBDatabase): boolean {
  // connected 상태를 직접 확인할 수 없으므로, 트랜잭션 시도 후 실패 여부로 판단
  // 여기서는 db가 null이거나, 버전이 업그레이드되어 재열림이 필요한 경우를 대비
  return false;
}

function openDB(): Promise<IDBDatabase> {
  // 이미 유효한 연결이 있으면 재사용
  if (dbInstance) {
    return Promise.resolve(dbInstance);
  }
  if (dbPromise) {
    return dbPromise.then((db) => {
      dbInstance = db;
      return db;
    }).catch(() => {
      // 이전 열기가 실패했으면 재시도
      dbPromise = null;
      dbInstance = null;
      return openDB();
    });
  }
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      dbInstance = request.result;
      // DB가 닫히면 캐시 초기화
      dbInstance.onclose = () => {
        dbInstance = null;
        dbPromise = null;
      };
      resolve(dbInstance);
    };
    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        const store = db.createObjectStore(STORE_FILES, { keyPath: 'id' });
        store.createIndex('uploadedAt', 'uploadedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_FIELDS)) {
        const store = db.createObjectStore(STORE_FIELDS, { keyPath: 'id' });
        store.createIndex('fileId', 'fileId', { unique: false });
      }
    };
  });
  return dbPromise;
}

// 저장할 파일 레코드
export interface StoredFile {
  id: string;
  name: string;
  format: FileFormat;
  data: Blob;
  uploadedAt: number;
  updatedAt: number;
  stage: string;
  error?: string;
}

// ── 파일 ─────────────────────────────────────────────────────

async function withDBRetry<T>(fn: (db: IDBDatabase) => Promise<T>, retries = 2): Promise<T> {
  for (let i = 0; i <= retries; i++) {
    try {
      const db = await openDB();
      return await fn(db);
    } catch (e) {
      if (i === retries) throw e;
      // InvalidStateError: DB 연결 종료 → 재연결
      if (e instanceof DOMException && e.name === 'InvalidStateError') {
        dbInstance = null;
        dbPromise = null;
        await new Promise(r => setTimeout(r, 50));
        continue;
      }
      throw e;
    }
  }
  throw new Error('Unexpected: retries exhausted');
}

export async function saveFile(file: StoredFile): Promise<void> {
  await withDBRetry(async (db) => {
    const tx = db.transaction(STORE_FILES, 'readwrite');
    tx.objectStore(STORE_FILES).put(file);
    await txComplete(tx);
  });
}

export async function loadFile(id: string): Promise<StoredFile | null> {
  return withDBRetry(async (db) => {
    const tx = db.transaction(STORE_FILES, 'readonly');
    const result = await txResult<StoredFile | undefined>(tx.objectStore(STORE_FILES).get(id));
    return result ?? null;
  });
}

export async function loadAllFiles(): Promise<StoredFile[]> {
  return withDBRetry(async (db) => {
    const tx = db.transaction(STORE_FILES, 'readonly');
    const all = await txResult<StoredFile[]>(tx.objectStore(STORE_FILES).getAll());
    return all.sort((a, b) => b.uploadedAt - a.uploadedAt);
  });
}

export async function deleteFile(id: string): Promise<void> {
  await withDBRetry(async (db) => {
    const tx1 = db.transaction(STORE_FILES, 'readwrite');
    tx1.objectStore(STORE_FILES).delete(id);
    await txComplete(tx1);

    const tx2 = db.transaction(STORE_FIELDS, 'readwrite');
    const store = tx2.objectStore(STORE_FIELDS);
    const allFields = await txResult<{ id: string }[]>(store.index('fileId').getAll(id));
    for (const f of allFields) {
      store.delete(f.id);
    }
    await txComplete(tx2);
  });
}

// ── 필드 (직렬화 데이터 저장) ────────────────────────────────
// 호출자가 FormField → JSON 문자열 직렬화/역직렬화 담당

export async function saveFields(fileId: string, data: string): Promise<void> {
  await withDBRetry(async (db) => {
    const tx = db.transaction(STORE_FIELDS, 'readwrite');
    const store = tx.objectStore(STORE_FIELDS);

    // 기존 동일 파일 필드 모두 삭제
    const oldFields = await txResult<{ id: string }[]>(store.index('fileId').getAll(fileId));
    for (const f of oldFields) {
      store.delete(f.id);
    }

    // 새 레코드 저장 (fileId 기준으로 조회 가능하게 fileId도 저장)
    store.put({ id: fileId, fileId, data });
    await txComplete(tx);
  });
}

export async function loadFields(fileId: string): Promise<string | null> {
  return withDBRetry(async (db) => {
    const tx = db.transaction(STORE_FIELDS, 'readonly');
    const result = await txResult<{ id: string; fileId: string; data: string } | undefined>(
      tx.objectStore(STORE_FIELDS).get(fileId)
    );
    return result?.data ?? null;
  });
}

// ── 유틸리티 ─────────────────────────────────────────────────

function txComplete(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function txResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function clearAll(): Promise<void> {
  await withDBRetry(async (db) => {
    const tx1 = db.transaction(STORE_FILES, 'readwrite');
    tx1.objectStore(STORE_FILES).clear();
    const tx2 = db.transaction(STORE_FIELDS, 'readwrite');
    tx2.objectStore(STORE_FIELDS).clear();
    await Promise.all([txComplete(tx1), txComplete(tx2)]);
  });
}
