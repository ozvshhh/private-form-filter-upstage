// 임베딩과 유사도 (ADR 003 3장). 서버로는 칸 이름·프로필 키 문자열만 보낸다 (D-05).
import { postJson } from './api';
import { cosine, eligibleKeys, exactMatch, nameSimilarity, type SimRow } from '../match/recommend';
import type { FormField, ProfileItem } from '../types';

const CACHE_KEY = 'pff.keyEmbeddings.v1';
const memory = new Map<string, number[]>();
let loaded = false;

/** 실제 프로필일 때만 키 임베딩을 localStorage에 캐시한다 (키 이름의 벡터뿐, 값 없음) */
let persist = true;
export function setEmbeddingPersistence(on: boolean) {
  persist = on;
}

function loadCache() {
  if (loaded || typeof localStorage === 'undefined') return;
  loaded = true;
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') as Record<string, { vector: number[] }>;
    for (const [k, v] of Object.entries(raw)) if (Array.isArray(v?.vector)) memory.set(k, v.vector);
  } catch {
    /* 캐시가 깨졌으면 버린다 */
  }
}

function saveCache(keys: string[]) {
  if (!persist || typeof localStorage === 'undefined') return;
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
    for (const k of keys) {
      const v = memory.get(k);
      if (v) raw[k] = { model: 'passage', vector: v.map((x) => Math.round(x * 1e5) / 1e5) };
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(raw));
  } catch {
    /* 용량 초과 등은 무시: 다음에 다시 계산 */
  }
}

/** 요청 중인 문자열 (같은 문자열을 겹쳐 요청하지 않는다: 분당 호출 제한, D-29) */
const inflight = new Map<string, Promise<void>>();

/** 문자열들의 벡터를 준비한다. 없는 것만 한 번에 요청 */
async function ensure(texts: string[]): Promise<void> {
  loadCache();
  const unique = [...new Set(texts.filter((t) => t && !memory.has(t)))];
  const waiting = unique.filter((t) => inflight.has(t)).map((t) => inflight.get(t)!);
  const missing = unique.filter((t) => !inflight.has(t));
  for (let i = 0; i < missing.length; i += 200) {
    const chunk = missing.slice(i, i + 200);
    const req = postJson<{ passages: number[][] }>('/api/ai/embed', { passages: chunk }, 10_000).then((res) => {
      chunk.forEach((t, j) => res.passages[j] && memory.set(t, res.passages[j]));
    });
    const done = req.finally(() => chunk.forEach((t) => inflight.delete(t)));
    chunk.forEach((t) => inflight.set(t, done));
    waiting.push(done);
  }
  await Promise.all(waiting);
}

function fieldTexts(f: Pick<FormField, 'name' | 'concept'>): string[] {
  return f.concept ? [f.name, f.concept] : [f.name];
}

/** 칸마다 프로필 키별 유사도. 실패하면 예외 */
export async function embeddingSims(fields: FormField[], profile: ProfileItem[]): Promise<Record<string, SimRow>> {
  const keys = profile.map((p) => p.key);
  const out: Record<string, SimRow> = {};
  const need: string[] = [];
  const needKeys = new Set<string>();
  for (const f of fields) {
    for (const k of eligibleKeys(f, profile).map((p) => p.key)) {
      if (!exactMatch(f, k)) {
        need.push(...fieldTexts(f));
        needKeys.add(k);
      }
    }
  }
  if (need.length) {
    const before = new Set(memory.keys());
    await ensure([...need, ...needKeys]);
    saveCache([...needKeys].filter((k) => !before.has(k)));
  }
  for (const f of fields) {
    const row: SimRow = {};
    for (const k of keys) {
      if (exactMatch(f, k)) row[k] = 1;
      else {
        const kv = memory.get(k);
        row[k] = kv ? Math.max(...fieldTexts(f).map((t) => (memory.get(t) ? cosine(memory.get(t)!, kv) : 0))) : 0;
      }
    }
    out[f.id] = row;
  }
  return out;
}

export function nameSims(fields: FormField[], profile: ProfileItem[]): Record<string, SimRow> {
  const out: Record<string, SimRow> = {};
  for (const f of fields) {
    const row: SimRow = {};
    for (const p of profile) row[p.key] = nameSimilarity(f, p.key);
    out[f.id] = row;
  }
  return out;
}
