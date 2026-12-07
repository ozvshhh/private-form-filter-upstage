// 키 추천과 칸 상태 결정 (ADR 003 3장). 순수 함수만 둔다.
import { normalizeKey } from '../fields/extract';
import type { Candidate, FormField, ProfileItem } from '../types';

/**
 * 기준값 (ADR 003 3장). solar-embedding-2-passage로 짧은 칸 이름끼리 비교하면
 * 서로 다른 정보도 0.85~0.91까지 나온다 (예: 학년↔학번 0.91). 자동 채움 오답 0건이 우선이라
 * 자동 채움은 이름·표준 이름이 같을 때(1.0)와 아주 높을 때만 한다.
 */
export const THRESHOLD = { AUTO: 0.95, MID: 0.8, GAP: 0.03, MAX_CANDIDATES: 5 };

/** 칸 하나에 대한 프로필 키별 유사도 */
export type SimRow = Record<string, number>;

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** 값 종류가 맞는 프로필 키만 (이미지 ↔ 이미지, 텍스트·날짜 ↔ 텍스트, 체크는 없음) */
export function eligibleKeys(field: Pick<FormField, 'valueType'>, profile: ProfileItem[]): ProfileItem[] {
  if (field.valueType === 'check') return [];
  const want = field.valueType === 'image' ? 'image' : 'text';
  return profile.filter((p) => p.type === want && p.values.length > 0);
}

/** 칸 이름과 표준 이름 중 하나가 키와 정확히 같은가 (API 없이 유사도 1.0) */
export function exactMatch(field: Pick<FormField, 'name' | 'concept'>, key: string): boolean {
  const k = normalizeKey(key);
  if (!k) return false;
  return normalizeKey(field.name) === k || (!!field.concept && normalizeKey(field.concept) === k);
}

/** AI 없이 (D-19): 이름이 같으면 1.0, 서로 포함되면 확인 필요 수준 */
export function nameSimilarity(field: Pick<FormField, 'name' | 'concept'>, key: string): number {
  if (exactMatch(field, key)) return 1;
  const b = normalizeKey(key);
  for (const n of [field.name, field.concept]) {
    const a = normalizeKey(n || '');
    if (a.length >= 2 && b.length >= 2 && (a.includes(b) || b.includes(a))) return THRESHOLD.MID;
  }
  return 0;
}

type Decision = Pick<FormField, 'status' | 'candidates' | 'reason' | 'suggestKey' | 'value' | 'source'>;

export function decide(field: Pick<FormField, 'name' | 'concept' | 'valueType'>, profile: ProfileItem[], sims: SimRow): Decision {
  const keys = eligibleKeys(field, profile);
  if (!keys.length) return { status: 'manual', candidates: [], reason: undefined, suggestKey: undefined, value: undefined, source: undefined };

  const ranked = keys
    .map((item) => ({ item, sim: sims[item.key] ?? 0 }))
    .sort((a, b) => b.sim - a.sim);
  const top = ranked[0];
  const second = ranked[1]?.sim ?? 0;

  const toCandidates = (list: typeof ranked): Candidate[] => {
    const out: Candidate[] = [];
    const seen = new Set<string>();
    for (const { item, sim } of list) {
      for (const v of item.values) {
        // 같은 값은 하나로 합친다 (D-25)
        const sig = v.text !== undefined ? `t:${v.text.trim()}` : `i:${v.imageId}`;
        if (seen.has(sig)) continue;
        seen.add(sig);
        out.push({ key: item.key, similarity: sim, valueId: v.id, text: v.text, imageId: v.imageId });
      }
    }
    return out.slice(0, THRESHOLD.MAX_CANDIDATES);
  };

  if (top.sim < THRESHOLD.MID) {
    return { status: 'manual', candidates: [], reason: undefined, suggestKey: undefined, value: undefined, source: undefined };
  }

  const clearWinner = top.sim >= THRESHOLD.AUTO && top.sim - second >= THRESHOLD.GAP;
  const pool = clearWinner ? [top] : ranked.filter((r) => r.sim >= THRESHOLD.MID);
  const candidates = toCandidates(pool);

  // 후보 값이 하나뿐이고 확신이 높으면 자동 채움 (여러 키가 같은 값이면 합쳐져 하나가 된다)
  if (top.sim >= THRESHOLD.AUTO && candidates.length === 1) {
    const c = candidates[0];
    return {
      status: 'auto',
      candidates,
      reason: undefined,
      suggestKey: top.item.key,
      value: c.imageId ? { imageId: c.imageId } : { text: c.text },
      source: { key: c.key, valueId: c.valueId },
    };
  }

  const keyNames = [...new Set(candidates.map((c) => c.key))];
  let reason: string;
  if (keyNames.length > 1) {
    const names = keyNames.slice(0, 2).map((k) => `'${k}'`);
    reason = `내 정보에 ${names.join('와 ')}${keyNames.length > 2 ? ' 등' : ''}이 모두 있어요. 이 양식에 맞는 쪽을 골라 주세요.`;
  } else if (candidates.length > 1) {
    reason = `저장된 '${keyNames[0]}'이 ${candidates.length}개예요. 이 양식에 맞는 쪽을 골라 주세요.`;
  } else {
    reason = `'${keyNames[0]}' 값이 이 칸에 맞는지 확인해 주세요.`;
  }
  // 직접 입력한 값은 같은 정보라고 확신할 때만 추천 키에 더한다. 아니면 새 키를 만든다
  const suggestKey = top.sim >= THRESHOLD.AUTO ? top.item.key : undefined;
  return { status: 'needs', candidates, reason, suggestKey, value: undefined, source: undefined };
}
