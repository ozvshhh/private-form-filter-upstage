// AI 칸 추출 결과 검증과 기본 방식(AI 없이) 추출 (ADR 003 2장, 5장)
import { flattenForAi, leftNeighbor, rightNeighbor } from '../hwpx/model';
import { fillCheckBox, findLabel, hasDatePattern } from '../text-fill';
import type { DocCell, FieldTarget, FieldValueType, FormField, ParsedDoc, TargetKind } from '../types';

export interface RawField {
  name?: string;
  concept?: string;
  valueType?: string;
  targetId?: string;
  targetKind?: string;
  labelText?: string;
  labelCellId?: string | null;
}

const VALUE_TYPES: FieldValueType[] = ['text', 'image', 'check', 'date'];
const KINDS: TargetKind[] = ['cell', 'cell-after-label', 'paragraph-after-label', 'date-pattern'];

/** "성 명" → "성명", "소 속(학과)" → "소속(학과)", 앞뒤 기호와 콜론 제거 */
export function cleanName(s: string): string {
  const base = s
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[-*※○●□■•·▶▷◦✓\s]+/, '')
    .replace(/[\s:：]+$/, '')
    .trim();
  const toks = base.split(' ');
  const out: string[] = [];
  let run: string[] = [];
  const single = (t: string) => /^[가-힣](\(.*\))?$/.test(t);
  const flush = () => {
    if (run.length >= 2) out.push(run.join(''));
    else out.push(...run);
    run = [];
  };
  for (const t of toks) {
    if (single(t)) run.push(t);
    else {
      flush();
      out.push(t);
    }
  }
  flush();
  return out.join(' ').trim();
}

export function normalizeKey(s: string): string {
  return s.replace(/[^가-힣a-zA-Z0-9]/g, '').toLowerCase();
}

export function inferValueType(name: string): FieldValueType {
  if (/서명|사진|사본|첨부|증빙|날인|도장|인감/.test(name)) return 'image';
  if (/동의/.test(name) && !/동의서/.test(name)) return 'check';
  if (/작성일|신청일|제출일|날짜|년월일/.test(name)) return 'date';
  return 'text';
}

let seq = 0;
export function newFieldId(): string {
  seq += 1;
  return `f${Date.now().toString(36)}${seq}`;
}

function containerText(doc: ParsedDoc, id: string): string | null {
  if (doc.cells[id]) return doc.cells[id].text;
  if (doc.paragraphs[id]) return doc.paragraphs[id].text;
  return null;
}

/** 비어 있거나 "( )" 같은 괄호·기호만 있는 셀 */
export function isBlank(s: string) {
  return !/[가-힣A-Za-z0-9]/.test(s);
}

function belowNeighbor(doc: ParsedDoc, cell: DocCell): DocCell | undefined {
  const table = doc.tables[cell.id.split('-')[0]];
  const row = cell.row + cell.rowSpan;
  return table?.cells.find((c) => c.row === row && c.col <= cell.col && cell.col < c.col + c.colSpan);
}

/**
 * AI가 놓치기 쉬운 칸을 보탠다: "첨부·사본·증빙·사진" 라벨 셀 오른쪽(또는 아래)의 빈 셀 → 이미지 칸
 */
export function supplementFields(doc: ParsedDoc, fields: FormField[]): FormField[] {
  const used = new Set(fields.map((f) => f.target.id));
  const usedLabel = new Set(fields.map((f) => `${f.target.id}|${normalizeKey(f.target.labelText || '')}`));
  const hasDate = new Set(fields.filter((f) => f.target.kind === 'date-pattern').map((f) => f.target.id));
  const extra: RawField[] = [];
  // 셀·문단 안 "라벨 : " 줄 (뒤가 비어 있는 것만)
  const colonLines = (id: string, text: string, kind: 'cell-after-label' | 'paragraph-after-label') => {
    for (const l of text.split('\n')) {
      const m = /^\s*[-*○·•]?\s*([가-힣A-Za-z ()/]{1,15}?)\s*[:：]\s*$/.exec(l);
      if (!m) continue;
      const label = l.replace(/[:：]\s*$/, '').trim();
      const sig = `${id}|${normalizeKey(label)}`;
      if (usedLabel.has(sig) || [...usedLabel].some((u) => u.startsWith(`${id}|`) && u.endsWith(normalizeKey(m[1])))) continue;
      usedLabel.add(sig);
      extra.push({ name: m[1], valueType: inferValueType(m[1]), targetId: id, targetKind: kind, labelText: label });
    }
  };
  for (const cell of Object.values(doc.cells)) colonLines(cell.id, cell.text, 'cell-after-label');
  for (const p of Object.values(doc.paragraphs)) if (!p.inCell) colonLines(p.id, p.text, 'paragraph-after-label');
  // 날짜 자리
  for (const [id, text] of [
    ...Object.values(doc.cells).map((c) => [c.id, c.text] as const),
    ...Object.values(doc.paragraphs).filter((p) => !p.inCell).map((p) => [p.id, p.text] as const),
  ]) {
    if (!hasDate.has(id) && hasDatePattern(text)) {
      hasDate.add(id);
      extra.push({ name: /신청/.test(text) ? '신청일' : '작성일', valueType: 'date', targetId: id, targetKind: 'date-pattern' });
    }
  }
  for (const cell of Object.values(doc.cells)) {
    const text = cell.text.trim();
    if (!text || text.length > 30 || inferValueType(text) !== 'image') continue;
    const right = rightNeighbor(doc, cell);
    const below = belowNeighbor(doc, cell);
    const target = right && isBlank(right.text) ? right : below && isBlank(below.text) ? below : undefined;
    if (target && !used.has(target.id)) {
      used.add(target.id);
      extra.push({ name: text, valueType: 'image', targetId: target.id, targetKind: 'cell' });
    }
  }
  let out = extra.length ? [...fields, ...normalizeFields(doc, extra)] : fields;
  // AI 결과는 실행마다 달라 칸을 통째로 빠뜨릴 때가 있다. 규칙으로 찾은 칸 중 빈 자리를 더한다
  const taken = new Set(out.map((f) => f.target.id));
  const more = normalizeFields(doc, fallbackExtract(doc)).filter((f) => f.target.kind === 'cell' && !taken.has(f.target.id));
  if (more.length) out = [...out, ...more];
  return out;
}

/** AI 응답(또는 기본 방식 결과)을 실제 양식과 맞춰 본다. 맞지 않으면 버린다 */
export function normalizeFields(doc: ParsedDoc, raw: RawField[]): FormField[] {
  const out: FormField[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    let name = cleanName(String(r.name || ''));
    let id = String(r.targetId || '');
    if (!name || name.length > 40) continue;
    let valueType: FieldValueType = VALUE_TYPES.includes(r.valueType as FieldValueType)
      ? (r.valueType as FieldValueType)
      : inferValueType(name);
    let kind: TargetKind | undefined = KINDS.includes(r.targetKind as TargetKind) ? (r.targetKind as TargetKind) : undefined;
    let label = r.labelText ? String(r.labelText) : undefined;

    // 문단 id인데 셀 안 문단이면 쓸 수 없다
    const para = doc.paragraphs[id];
    if (para?.inCell) continue;
    let cell: DocCell | undefined = doc.cells[id];
    if (!cell && !para) continue;

    let text = containerText(doc, id) || '';

    // AI가 라벨 셀 자체를 고른 경우: 오른쪽 빈 셀로 옮긴다
    if (cell && !isBlank(text) && kind !== 'date-pattern' && !label) {
      const right = rightNeighbor(doc, cell);
      const looksLabel = normalizeKey(text).length <= 20 && !text.includes('□') && !/[:：]\s*$/.test(text);
      if (right && isBlank(right.text) && looksLabel) {
        cell = right;
        id = right.id;
        text = '';
      }
    }

    let target: FieldTarget | null = null;
    if (valueType === 'date' && hasDatePattern(text)) {
      target = { kind: 'date-pattern', id };
    } else if (cell) {
      if (isBlank(text)) target = { kind: 'cell', id };
      else if (valueType === 'check' && text.includes('□')) target = { kind: 'cell', id, labelText: label };
      // 글자가 있는 셀에는 이미지를 넣지 않는다 (셀 내용을 지우게 된다)
      else if (valueType === 'image') target = null;
      else if (label && findLabel(text, label)) target = { kind: 'cell-after-label', id, labelText: label };
      else if (kind === 'date-pattern' && hasDatePattern(text)) target = { kind: 'date-pattern', id };
      else {
        // "-주최: " 같은 셀 안 라벨: 콜론으로 끝나는 줄을 찾는다
        const line = text.split('\n').find((l) => /[:：]\s*$/.test(l) && normalizeKey(l).includes(normalizeKey(name).slice(0, 2)));
        if (line) target = { kind: 'cell-after-label', id, labelText: line.replace(/[:：]\s*$/, '').replace(/^\s+/, '') };
      }
    } else if (para) {
      if (valueType === 'check' && fillCheckBox(text, label) !== null) target = { kind: 'paragraph-after-label', id, labelText: label };
      else if (label && findLabel(text, label) && valueType !== 'image') target = { kind: 'paragraph-after-label', id, labelText: label };
      else if (hasDatePattern(text)) {
        target = { kind: 'date-pattern', id };
        valueType = 'date';
      }
    }
    if (!target) continue;
    if (target.kind === 'date-pattern') valueType = 'date';

    const sig = `${target.kind}|${target.id}|${normalizeKey(target.labelText || '')}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    if (!name) name = '칸';
    const concept = r.concept ? cleanName(String(r.concept)).slice(0, 40) : undefined;
    out.push({
      id: newFieldId(),
      name,
      concept: concept && concept !== name ? concept : undefined,
      valueType,
      target,
      status: 'manual',
      candidates: [],
      labelCellId: r.labelCellId ?? null,
    });
  }
  return out;
}

/** AI 없이 칸을 찾는다: 표의 "글자 셀 + 오른쪽 빈 셀", 콜론 라벨, 날짜 자리 */
export function fallbackExtract(doc: ParsedDoc): RawField[] {
  const raw: RawField[] = [];
  for (const cell of Object.values(doc.cells)) {
    const text = cell.text.trim();
    if (!text) continue;
    const lines = cell.text.split('\n');
    const name = cleanName(text.replace(/\n\(/g, '(').replace(/\n/g, ' '));
    const right = rightNeighbor(doc, cell);
    const below = belowNeighbor(doc, cell);
    const labelLike =
      normalizeKey(text).length > 0 &&
      text.length <= 30 &&
      name.length <= 20 &&
      !/^[✓※○●□■▶◦*]/.test(text) &&
      !/^\d+$/.test(text) &&
      !text.includes('□') &&
      !/[:：]\s*$/m.test(text);
    if (labelLike && right && right.text.includes('□') && right.text.length <= 40) {
      // "동의 여부 | 동의함 □ 동의하지 않음 □"
      raw.push({ name, valueType: 'check', targetId: right.id, targetKind: 'cell' });
    } else if (labelLike && right && isBlank(right.text)) {
      raw.push({ name, valueType: inferValueType(name), targetId: right.id, targetKind: 'cell' });
    } else if (labelLike && below && isBlank(below.text) && below.colSpan <= cell.colSpan) {
      // 표 머리줄: 라벨이 위, 빈칸이 아래
      raw.push({ name, valueType: inferValueType(name), targetId: below.id, targetKind: 'cell' });
    }
    for (const l of lines) {
      const m = /^\s*[-*·]?\s*([가-힣A-Za-z ()/]{1,15}?)\s*[:：]\s*$/.exec(l);
      if (m) raw.push({ name: m[1], valueType: 'text', targetId: cell.id, targetKind: 'cell-after-label', labelText: l.replace(/[:：]\s*$/, '').trim() });
    }
    if (hasDatePattern(cell.text)) {
      raw.push({ name: /신청/.test(cell.text) ? '신청일' : '작성일', valueType: 'date', targetId: cell.id, targetKind: 'date-pattern' });
    }
  }
  for (const p of Object.values(doc.paragraphs)) {
    if (p.inCell || !p.text.trim()) continue;
    const m = /([가-힣]{1,10})\s*[:：]\s*$/.exec(p.text);
    if (m) raw.push({ name: m[1], valueType: inferValueType(m[1]), targetId: p.id, targetKind: 'paragraph-after-label', labelText: m[1] });
    if (hasDatePattern(p.text)) raw.push({ name: '작성일', valueType: 'date', targetId: p.id, targetKind: 'date-pattern' });
  }
  return raw;
}

/** 사용자가 문서 보기에서 셀을 칸으로 추가할 때 이름 제안: 왼쪽 셀 글자 */
export function suggestNameForCell(doc: ParsedDoc, cellId: string): string {
  const cell = doc.cells[cellId];
  if (!cell) return '';
  const left = leftNeighbor(doc, cell);
  if (left && left.text.trim()) return cleanName(left.text.split('\n')[0]);
  if (cell.text.trim()) return cleanName(cell.text.split('\n')[0]);
  return '';
}

/** AI에 보낼 구조 텍스트 (D-29: 2,000개까지) */
export function aiInput(doc: ParsedDoc): { id: string; text: string }[] {
  return flattenForAi(doc)
    .slice(0, 2000)
    .map((c) => ({ id: c.id, text: c.text.length > 300 ? c.text.slice(0, 300) + '…' : c.text }));
}
