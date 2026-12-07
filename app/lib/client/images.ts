// 이미지 저장소 (D-16). 실제 프로필 이미지는 IndexedDB, 체험·임시 이미지는 메모리.
// 이미지는 서버·AI로 보내지 않는다.

export interface StoredImage {
  id: string;
  blob: Blob;
  width: number;
  height: number;
}

const DB = 'pff-images';
const STORE = 'images';
const memory = new Map<string, StoredImage>();
const urls = new Map<string, string>();

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(img: StoredImage) {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(img);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function idbGet(id: string): Promise<StoredImage | null> {
  const db = await openDb();
  const out = await new Promise<StoredImage | null>((resolve, reject) => {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(id);
    req.onsuccess = () => resolve((req.result as StoredImage) || null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return out;
}

let seq = 0;
function newImageId() {
  seq += 1;
  return `img${Date.now().toString(36)}${seq}`;
}

/**
 * 올린 이미지를 PNG/JPEG로 다시 그린다 (HWPX에 넣을 수 있는 형식, 사진 정보(EXIF) 제거).
 * 너무 큰 이미지는 긴 변 2000px로 줄인다.
 */
export async function normalizeImage(file: Blob): Promise<{ blob: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const png = file.type === 'image/png';
  if (!png) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('이미지 변환 실패'))), png ? 'image/png' : 'image/jpeg', 0.92),
  );
  return { blob, width: w, height: h };
}

/** persist=true면 IndexedDB에, 아니면 메모리에만 */
export async function putImage(blob: Blob, persist: boolean, id = newImageId()): Promise<StoredImage> {
  const norm = await normalizeImage(blob);
  const img: StoredImage = { id, ...norm };
  memory.set(id, img);
  if (persist) {
    try {
      await idbPut(img);
    } catch {
      /* 저장 실패 시 이번 세션 메모리로만 */
    }
  }
  return img;
}

/** 메모리에만 있던 이미지를 IndexedDB에 저장 ("내 정보에 저장") */
export async function persistImage(id: string) {
  const img = memory.get(id);
  if (img) await idbPut(img).catch(() => undefined);
}

export async function getImage(id: string): Promise<StoredImage | null> {
  const m = memory.get(id);
  if (m) return m;
  try {
    const img = await idbGet(id);
    if (img) memory.set(id, img);
    return img;
  } catch {
    return null;
  }
}

export async function imageUrl(id: string): Promise<string | null> {
  const hit = urls.get(id);
  if (hit) return hit;
  const img = await getImage(id);
  if (!img) return null;
  const url = URL.createObjectURL(img.blob);
  urls.set(id, url);
  return url;
}

/** 채우기용 이미지 (HWPX·DOCX·PDF) */
export async function fillImage(id: string): Promise<{ bytes: Uint8Array; ext: 'png' | 'jpg'; width: number; height: number } | null> {
  const img = await getImage(id);
  if (!img) return null;
  return {
    bytes: new Uint8Array(await img.blob.arrayBuffer()),
    ext: img.blob.type === 'image/png' ? 'png' : 'jpg',
    width: img.width,
    height: img.height,
  };
}
