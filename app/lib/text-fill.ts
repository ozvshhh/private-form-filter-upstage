// 글자 단위 채우기 규칙. 문서 보기(미리보기)와 HWPX 채우기가 같이 쓴다.
import type { FieldValue, FieldValueType } from './types';

export const CHECK_MARK = '✓';

export function todayIso(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function splitIso(iso: string): [string, string, string] | null {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(iso);
  if (!m) return null;
  return [m[1], String(parseInt(m[2], 10)), String(parseInt(m[3], 10))];
}

/** 형식을 알 수 없을 때의 날짜 (D-26) */
export function formatDateDefault(iso: string): string {
  const s = splitIso(iso);
  return s ? `${s[0]}. ${s[1]}. ${s[2]}.` : iso;
}

const SP = '[ \\t\u3000]';
// 빈칸 날짜 자리: "      년    월    일", "2026년   월   일". "생년월일"처럼 붙은 글자는 아니다.
const YMD_RE = new RegExp(`(^|[^가-힣])(${SP}*)(\\d{0,4})(${SP}*)년(${SP}*)(\\d{0,2})(${SP}*)월(${SP}*)(\\d{0,2})(${SP}*)일`, 'g');
// "2026.  .  ." / "    .    .    ."
const DOTS_RE = new RegExp(`(^|[^0-9.])(${SP}*)(\\d{4})?${SP}*\\.(${SP}+)\\.(${SP}+)\\.`, 'g');

interface DateHit {
  start: number;
  end: number;
  lead: string;
}

function findDate(text: string): DateHit | null {
  YMD_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = YMD_RE.exec(text))) {
    const [, pre, lead, y, sy, s1, mo, s2, s3, d] = m;
    const ok = (lead + y + sy).length > 0 && (s1 + mo + s2).length > 0 && (s3 + d).length > 0;
    if (ok) return { start: m.index + pre.length, end: m.index + m[0].length, lead };
    YMD_RE.lastIndex = m.index + 1;
  }
  DOTS_RE.lastIndex = 0;
  const dm = DOTS_RE.exec(text);
  if (dm) return { start: dm.index + dm[1].length, end: dm.index + dm[0].length, lead: dm[2] };
  return null;
}

/** 날짜 자리의 [시작, 끝] (문서 보기용) */
export function locateDate(text: string): [number, number] | null {
  const h = findDate(text);
  return h ? [h.start, h.end] : null;
}

/** 라벨 뒤 값이 들어갈 자리: [넣을 위치, 라벨 뒤 공백 끝] (문서 보기용) */
export function locateAfterLabel(text: string, label: string): [number, number] | null {
  const found = findLabel(text, label);
  if (!found) return null;
  let end = found[1];
  const colon = /^[ \t]*[:：]/.exec(text.slice(end));
  if (colon) end += colon[0].length;
  const spaces = /^[ \t\u3000]*/.exec(text.slice(end))![0];
  return [end, end + spaces.length];
}

export function hasDatePattern(text: string): boolean {
  return findDate(text) !== null;
}

function replaceDate(text: string, make: (lead: string) => string): string | null {
  const hit = findDate(text);
  if (!hit) return null;
  return text.slice(0, hit.start) + make(hit.lead) + text.slice(hit.end);
}

/** "     년    월    일" / "2026.  .  ." 자리에 날짜를 넣는다. 패턴이 없으면 null */
export function fillDatePattern(text: string, iso: string): string | null {
  const s = splitIso(iso);
  if (!s) return null;
  const [y, m, d] = s;
  const ymd = (() => {
    const h = findDate(text);
    return h ? /년/.test(text.slice(h.start, h.end)) : true;
  })();
  // 빈칸 자리의 앞 공백은 연도 글자 수만큼 줄여 전체 위치를 비슷하게 유지한다
  const lead = (l: string) => ' '.repeat(Math.max(l ? 1 : 0, l.length - y.length));
  return replaceDate(text, (l) => (ymd ? `${lead(l)}${y}년 ${m}월 ${d}일` : `${lead(l)}${y}. ${m}. ${d}.`));
}

/** 날짜 자리를 글자 그대로 바꾼다 (프로필의 날짜 글자를 넣을 때) */
export function replaceDatePattern(text: string, value: string): string | null {
  return replaceDate(text, (l) => `${l ? ' ' : ''}${value}`);
}

/** 라벨을 찾는다. 정확히 없으면 공백을 무시하고 찾는다. [시작, 끝] */
export function findLabel(text: string, label: string): [number, number] | null {
  if (!label) return null;
  const i = text.indexOf(label);
  if (i >= 0) return [i, i + label.length];
  const trimmed = label.trim();
  if (trimmed && trimmed !== label) {
    const j = text.indexOf(trimmed);
    if (j >= 0) return [j, j + trimmed.length];
  }
  // 공백을 무시한 비교 ("성 명 :" ↔ "성명:")
  const core = label.replace(/\s+/g, '');
  if (!core) return null;
  for (let start = 0; start < text.length; start++) {
    if (/\s/.test(text[start])) continue;
    let k = 0;
    let pos = start;
    while (pos < text.length && k < core.length) {
      if (/\s/.test(text[pos])) {
        pos++;
        continue;
      }
      if (text[pos] !== core[k]) break;
      pos++;
      k++;
    }
    if (k === core.length) return [start, pos];
  }
  return null;
}

/**
 * 라벨 바로 뒤에 값을 넣는다. 라벨 뒤 공백은 값 길이만큼 줄여 다음 글자 위치를 최대한 유지한다.
 * 라벨을 못 찾으면 null
 */
export function insertAfterLabel(text: string, label: string, value: string): string | null {
  const found = findLabel(text, label);
  if (!found) return null;
  let end = found[1];
  // 라벨에 콜론이 빠져 있으면 콜론까지 라벨로 본다
  const colon = /^[ \t]*[:：]/.exec(text.slice(end));
  if (colon) end += colon[0].length;
  const rest = text.slice(end);
  const spaces = /^[ \t\u3000]*/.exec(rest)![0];
  const after = rest.slice(spaces.length);
  // 줄 끝이거나 다음 줄이면 공백을 하나만 두고 값
  const lineEnds = after === '' || after.startsWith('\n');
  const keep = lineEnds ? '' : ' '.repeat(Math.max(1, spaces.length - value.length - 1));
  return `${text.slice(0, end)} ${value}${keep}${after}`;
}

/** 체크 칸: □를 ■로. 라벨이 있으면 라벨 뒤 첫 □ */
export function fillCheckBox(text: string, label?: string): string | null {
  let from = 0;
  if (label) {
    const f = findLabel(text, label);
    if (f) from = f[1];
  }
  let i = text.indexOf('□', from);
  if (i < 0) i = text.indexOf('□');
  if (i < 0) return null;
  return text.slice(0, i) + '■' + text.slice(i + 1);
}

/** 칸의 값을 양식에 쓸 글자로 바꾼다 (이미지 제외) */
export function valueToText(valueType: FieldValueType, value: FieldValue | undefined): string {
  if (!value) return '';
  if (valueType === 'check') return value.checked ? CHECK_MARK : '';
  if (valueType === 'date') return value.date ? formatDateDefault(value.date) : value.text || '';
  return value.text || '';
}

// ── 글자 폭 어림 (칸에 맞추기, D-32) ─────────────────────
/** 글자 폭을 em 단위로 어림한다 */
export function textEm(text: string): number {
  let w = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (ch === ' ') w += 0.3;
    else if (c >= 0x1100 && (c <= 0x11ff || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xffef)))
      w += 1;
    else if (c >= 0x2000 && c < 0x3000) w += 1;
    else if (/[A-Z@W]/.test(ch)) w += 0.68;
    else if (/[a-z0-9]/.test(ch)) w += 0.55;
    else w += 0.38;
  }
  return w;
}

/**
 * 칸 너비(HWPUNIT)에 들어가는 글자 크기(1/100pt)를 고른다.
 * 원래 크기에서 0.5pt씩 줄이고 최소 7pt. 7pt로도 넘치면 7pt (줄바꿈은 한글이 한다)
 */
export function fitFontHeight(text: string, availWidth: number, baseHeight: number, ratio = 100): number {
  const longest = Math.max(...text.split('\n').map((l) => textEm(l)), 0);
  const MIN = 700;
  let h = baseHeight;
  while (h > MIN && longest * h * (ratio / 100) > availWidth) h -= 50;
  return Math.max(MIN, Math.min(h, baseHeight));
}
