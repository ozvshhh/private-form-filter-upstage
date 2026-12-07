// 프로필 조작 (순수 함수). D-25 키 중복 방지 규칙을 여기서 지킨다.
import { normalizeKey } from '../fields/extract';
import type { ProfileItem, ProfileType } from '../types';

let seq = 0;
export function newValueId(): string {
  seq += 1;
  return `v${Date.now().toString(36)}${seq}`;
}

/** 이미 저장된 같은 글자 값 */
export function findSameText(profile: ProfileItem[], text: string): { key: string; valueId: string } | null {
  const t = text.trim();
  for (const p of profile) {
    if (p.type !== 'text') continue;
    const v = p.values.find((x) => (x.text || '').trim() === t);
    if (v) return { key: p.key, valueId: v.id };
  }
  return null;
}

/**
 * 직접 입력한 값을 프로필에 넣는다 (SRS 6-5, D-25)
 * - 같은 글자 값이 이미 있으면 그 키를 쓴다 (새 키 없음)
 * - 추천 키가 있으면 그 키에 값을 더한다
 * - 같은 이름의 키가 있으면 그 키에 더한다
 * - 없으면 칸 이름으로 새 키를 만든다
 */
export function addToProfile(
  profile: ProfileItem[],
  input: { fieldName: string; suggestKey?: string; type: ProfileType; text?: string; imageId?: string },
): { profile: ProfileItem[]; key: string; valueId: string } {
  if (input.type === 'text' && input.text !== undefined) {
    const same = findSameText(profile, input.text);
    if (same) return { profile, ...same };
  }
  const now = new Date().toISOString();
  const nk = normalizeKey(input.fieldName);
  const target =
    (input.suggestKey && profile.find((p) => p.key === input.suggestKey && p.type === input.type)) ||
    profile.find((p) => p.type === input.type && normalizeKey(p.key) === nk);
  const valueId = newValueId();
  const value = input.type === 'text' ? { id: valueId, text: input.text!.trim() } : { id: valueId, imageId: input.imageId };
  if (target) {
    return {
      profile: profile.map((p) => (p === target ? { ...p, values: [...p.values, value], updatedAt: now } : p)),
      key: target.key,
      valueId,
    };
  }
  let key = input.fieldName.trim() || '항목';
  // 이름은 같은데 종류가 다른 키가 있으면 구분한다
  if (profile.some((p) => p.key === key)) key = `${key} (${input.type === 'image' ? '이미지' : '글자'})`;
  return { profile: [...profile, { key, type: input.type, values: [value], updatedAt: now }], key, valueId };
}

const STORAGE_KEY = 'pff.profile.v1';

export function loadProfile(): ProfileItem[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((p) => p && typeof p.key === 'string' && Array.isArray(p.values) && (p.type === 'text' || p.type === 'image'));
  } catch {
    return [];
  }
}

export function saveProfile(profile: ProfileItem[]) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    /* 용량 초과: 이번 세션에서만 유지 */
  }
}
