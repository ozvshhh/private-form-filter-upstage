// 클라이언트 측 IndexedDB 저장소 — 파일·필드 지속성
// 서버 저장 없이 브라우저 내에서만 작업 보존 (프라이버시 정책 준수)
// 필드 데이터 직렬화는 호출자가 담당 (FormField 구조 복잡)

import type { FileFormat } from '../types';

const DB_NAME = 'formfills';
const DB_VERSION = 1;
const STORE_FILES = 'files';
const STORE_FIELDS = 'fields';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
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

export async function saveFile(file: StoredFile): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_FILES, 'readwrite');
  tx.objectStore(STORE_FILES).put(file);
  await txComplete(tx);
}

export async function loadFile(id: string): Promise<StoredFile | null> {
  const db = await openDB();
  const tx = db.transaction(STORE_FILES, 'readonly');
  const result = await txResult<StoredFile | undefined>(tx.objectStore(STORE_FILES).get(id));
  return result ?? null;
}

export async function loadAllFiles(): Promise<StoredFile[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_FILES, 'readonly');
  const all = await txResult<StoredFile[]>(tx.objectStore(STORE_FILES).getAll());
  return all.sort((a, b) => b.uploadedAt - a.uploadedAt);
}

export async function deleteFile(id: string): Promise<void> {
  const db = await openDB();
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
}

// ── 필드 (직렬화 데이터 저장) ────────────────────────────────
// 호출자가 FormField → JSON 문자열 직렬화/역직렬화 담당

export async function saveFields(fileId: string, data: string): Promise<void> {
  const db = await openDB();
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
}

export async function loadFields(fileId: string): Promise<string | null> {
  const db = await openDB();
  const tx = db.transaction(STORE_FIELDS, 'readonly');
  const result = await txResult<{ id: string; fileId: string; data: string } | undefined>(
    tx.objectStore(STORE_FIELDS).get(fileId)
  );
  return result?.data ?? null;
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
  const db = await openDB();
  const tx1 = db.transaction(STORE_FILES, 'readwrite');
  tx1.objectStore(STORE_FILES).clear();
  const tx2 = db.transaction(STORE_FIELDS, 'readwrite');
  tx2.objectStore(STORE_FIELDS).clear();
  await Promise.all([txComplete(tx1), txComplete(tx2)]);
}
