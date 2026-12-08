// HWPX 구역 XML을 문서 순서대로 걸으며 표·셀·문단에 ID를 붙인다.
// 읽기(문서 보기·칸 추출)와 채우기가 같은 함수를 써서 ID가 항상 같다.
import JSZip from 'jszip';
import type { DocCell, DocInline, DocParagraph, DocTable, ParsedDoc, FormField } from '../types';
import { intAttr, kid, kids, parseXml, tText } from './xml';

export interface XmlIndex {
  cells: Map<string, Element>;
  paragraphs: Map<string, Element>;
}

export function walkSections(roots: Element[]): { doc: ParsedDoc; index: XmlIndex } {
  let pCount = 0;
  let tCount = 0;
  const doc: ParsedDoc = { sections: [], cells: {}, paragraphs: {}, tables: {} };
  const index: XmlIndex = { cells: new Map(), paragraphs: new Map() };

  const readParagraph = (p: Element, inCell: boolean): DocParagraph => {
    const para: DocParagraph = { id: `p${pCount++}`, inCell, items: [], text: '' };
    index.paragraphs.set(para.id, p);
    doc.paragraphs[para.id] = para;
    for (const run of kids(p, 'hp:run')) {
      for (const c of kids(run)) {
        if (c.nodeName === 'hp:t') {
          const s = tText(c);
          if (!s) continue;
          const last = para.items[para.items.length - 1];
          if (last && last.t === 'text') last.text += s;
          else para.items.push({ t: 'text', text: s });
          para.text += s;
        } else if (c.nodeName === 'hp:tbl') {
          para.items.push({ t: 'table', table: readTable(c) });
        } else if (c.nodeName === 'hp:pic') {
          para.items.push({ t: 'pic' });
        }
      }
    }
    return para;
  };

  const readTable = (tbl: Element): DocTable => {
    const table: DocTable = {
      id: `t${tCount++}`,
      rowCnt: intAttr(tbl, 'rowCnt'),
      colCnt: intAttr(tbl, 'colCnt'),
      width: intAttr(kid(tbl, 'hp:sz'), 'width'),
      cells: [],
    };
    doc.tables[table.id] = table;
    for (const tr of kids(tbl, 'hp:tr')) {
      for (const tc of kids(tr, 'hp:tc')) {
        const addr = kid(tc, 'hp:cellAddr');
        const span = kid(tc, 'hp:cellSpan');
        const sz = kid(tc, 'hp:cellSz');
        const row = intAttr(addr, 'rowAddr');
        const col = intAttr(addr, 'colAddr');
        const cell: DocCell = {
          id: `${table.id}-r${row}-c${col}`,
          row,
          col,
          rowSpan: Math.max(1, intAttr(span, 'rowSpan', 1)),
          colSpan: Math.max(1, intAttr(span, 'colSpan', 1)),
          width: intAttr(sz, 'width'),
          height: intAttr(sz, 'height'),
          paragraphs: [],
          text: '',
        };
        index.cells.set(cell.id, tc);
        doc.cells[cell.id] = cell;
        const sub = kid(tc, 'hp:subList');
        if (sub) cell.paragraphs = kids(sub, 'hp:p').map((p) => readParagraph(p, true));
        cell.text = cell.paragraphs.map((p) => p.text).join('\n').replace(/\n+$/, '');
        table.cells.push(cell);
      }
    }

    // 누락 위치 보완: 병합 셀이 점유한 위치는 건너뛰고 빈 위치에만 빈 셀 추가
    const occupied = new Set<string>();
    for (const cell of table.cells) {
      for (let r = cell.row; r < cell.row + cell.rowSpan; r++) {
        for (let c = cell.col; c < cell.col + cell.colSpan; c++) {
          occupied.add(r + '-' + c);
        }
      }
    }
    for (let r = 0; r < table.rowCnt; r++) {
      for (let c = 0; c < table.colCnt; c++) {
        const cellId = table.id + '-r' + r + '-c' + c;
        if (!doc.cells[cellId] && !occupied.has(r + '-' + c)) {
          const emptyCell = {
            id: cellId,
            row: r,
            col: c,
            rowSpan: 1,
            colSpan: 1,
            width: 0,
            height: 0,
            paragraphs: [],
            text: '',
          };
          doc.cells[cellId] = emptyCell;
          table.cells.push(emptyCell);
        }
      }
    }

    return table;
  };

  for (const root of roots) {
    doc.sections.push(kids(root, 'hp:p').map((p) => readParagraph(p, false)));
  }
  return { doc, index };
}

/** content.hpf의 spine 순서로 구역 파일 경로를 찾는다 */
export async function sectionPaths(zip: JSZip): Promise<string[]> {
  const hpf = zip.file('Contents/content.hpf');
  if (hpf) {
    try {
      const x = parseXml(await hpf.async('string'));
      const items = new Map<string, string>();
      const all = x.getElementsByTagName('opf:item');
      for (let i = 0; i < all.length; i++) {
        items.set(all[i].getAttribute('id') || '', all[i].getAttribute('href') || '');
      }
      const refs = x.getElementsByTagName('opf:itemref');
      const out: string[] = [];
      for (let i = 0; i < refs.length; i++) {
        const href = items.get(refs[i].getAttribute('idref') || '');
        if (href && /section\d+\.xml$/i.test(href) && zip.file(href)) out.push(href);
      }
      if (out.length) return out;
    } catch {
      /* 아래 방식으로 */
    }
  }
  return Object.keys(zip.files)
    .filter((p) => /^Contents\/section\d+\.xml$/i.test(p))
    .sort((a, b) => parseInt(a.replace(/\D/g, ''), 10) - parseInt(b.replace(/\D/g, ''), 10));
}

export async function parseHwpx(buf: ArrayBuffer | Uint8Array): Promise<ParsedDoc> {
  const zip = await JSZip.loadAsync(buf);
  const paths = await sectionPaths(zip);
  if (!paths.length) throw new Error('HWPX 구역을 찾지 못했어요.');
  const roots: Element[] = [];
  for (const p of paths) {
    const x = parseXml(await zip.file(p)!.async('string'));
    if (x.getElementsByTagName('parsererror').length) throw new Error('HWPX XML을 읽지 못했어요.');
    roots.push(x.documentElement);
  }
  return walkSections(roots).doc;
}

/** 표 안 셀의 오른쪽 이웃 */
export function rightNeighbor(doc: ParsedDoc, cell: DocCell): DocCell | undefined {
  const tableId = cell.id.split('-')[0];
  const table = doc.tables[tableId];
  const col = cell.col + cell.colSpan;
  return table?.cells.find((c) => c.row <= cell.row && cell.row < c.row + c.rowSpan && c.col === col);
}

export function leftNeighbor(doc: ParsedDoc, cell: DocCell): DocCell | undefined {
  const tableId = cell.id.split('-')[0];
  const table = doc.tables[tableId];
  return table?.cells.find(
    (c) => c.row <= cell.row && cell.row < c.row + c.rowSpan && c.col + c.colSpan === cell.col,
  );
}

/** 문서 순서의 셀·문단 목록 (AI 입력, 기본 방식 추출용). 셀 안 문단은 셀로 묶는다 */
export function flattenForAi(doc: ParsedDoc): { id: string; text: string }[] {
  const out: { id: string; text: string }[] = [];
  const visitPara = (p: DocParagraph) => {
    if (!p.inCell && p.text.trim()) out.push({ id: p.id, text: p.text });
    for (const it of p.items) if (it.t === 'table') visitTable(it.table);
  };
  const visitTable = (t: DocTable) => {
    for (const c of t.cells) {
      out.push({ id: c.id, text: c.text });
      for (const p of c.paragraphs) for (const it of p.items) if (it.t === 'table') visitTable(it.table);
    }
  };
  for (const s of doc.sections) s.forEach(visitPara);
  return out;
}

export function isInline(x: DocInline): x is Extract<DocInline, { t: 'text' }> {
  return x.t === 'text';
}

/**
 * ParsedDoc → HTML 문자열 (편집 보기 렌더링).
 * 명세서 4-2(열 너비), 4-3(셀 종류), 4-4(글자 안 칸), 8장(CSS) 기준.
 * 읽기(뷰어)와 채우기(내려받기)가 같은 walkSections를 써서 ID가 일치한다.
 */
export function renderHwpxCanvas(
  doc: ParsedDoc,
  fields: FormField[] | null,
  selectedId: string | null,
): string {
  const fieldMap = new Map<string, FormField>();
  if (fields) for (const f of fields) fieldMap.set(f.id, f);

  return doc.sections
    .map((section) => section.map((p) => renderParagraph(p, fieldMap, selectedId)).join(''))
    .join('');
}

function renderParagraph(
  p: DocParagraph,
  fieldMap: Map<string, FormField>,
  selectedId: string | null,
): string {
  if (p.inCell) return ''; // 셀 안 문단은 셀 렌더링 시 처리
  const parts: string[] = [];
  for (const it of p.items) {
    if (it.t === 'text') parts.push(escapeHtml(it.text));
    else if (it.t === 'pic') parts.push('<div class="doc-pic"></div>');
    else if (it.t === 'table') parts.push(renderTable(it.table, fieldMap, selectedId));
  }
  return parts.length ? `<p class="doc-para">${parts.join('')}</p>` : '';
}

function renderTable(
  table: DocTable,
  fieldMap: Map<string, FormField>,
  selectedId: string | null,
): string {
  // 열 너비 계산 (명세서 5-5)
  const n = Math.max(1, table.colCnt);
  const w = new Array(n).fill(0);
  for (const cell of table.cells) {
    if (cell.colSpan === 1 && cell.col < n && w[cell.col] === 0) {
      w[cell.col] = cell.width;
    }
  }
  const known = w.reduce((a, b) => a + b, 0);
  const missing = w.filter((v) => v === 0).length;
  const rest = missing > 0 ? Math.max(0, (table.width || known) - known) / missing : 0;
  const filled = w.map((v) => v || rest || 1);
  const total = filled.reduce((a, b) => a + b, 0);
  const percents = filled.map((v) => (v / total) * 100);

  // colgroup 생성
  const colgroup = `<colgroup>${percents.map((p) => `<col style="width:${p.toFixed(2)}%">`).join('')}</colgroup>`;

  const rows: string[] = [];
  for (let r = 0; r < table.rowCnt; r++) {
    const cells: string[] = [];
    for (let c = 0; c < table.colCnt; c++) {
      const cell = table.cells.find(
        (cell) => cell.row === r && cell.col === c,
      );
      if (cell) {
        // 해당 셀이 걸친 열들의 너비 합
        const colWidths = [];
        for (let cc = cell.col; cc < cell.col + cell.colSpan; cc++) {
          if (cc < n) colWidths.push(percents[cc]);
        }
        const widthPct = colWidths.length ? colWidths.reduce((a, b) => a + b, 0) : 0;
        const rowspanAttr = cell.rowSpan > 1 ? ` rowspan="${cell.rowSpan}"` : '';
        const colspanAttr = cell.colSpan > 1 ? ` colspan="${cell.colSpan}"` : '';
        const styleAttr = ` style="width:${widthPct.toFixed(2)}%"`;
        cells.push(
          `<td${rowspanAttr}${colspanAttr}${styleAttr} class="doc-table-cell">${renderCell(cell, fieldMap, selectedId)}</td>`,
        );
      }
    }
    rows.push(`<tr>${cells.join('')}</tr>`);
  }
  return `<table class="doc-table">${colgroup}<tbody>${rows.join('')}</tbody></table>`;
}

function renderCell(
  cell: DocCell,
  fieldMap: Map<string, FormField>,
  selectedId: string | null,
): string {
  const field = fieldMap.get(cell.id);
  const st = field?.status ?? 'auto';
  const isSelected = cell.id === selectedId;
  const isField = !!field;
  const isExcluded = field?.excluded ?? false;

  let cls = 'doc-cell';
  if (isField) cls += ' field-hit';
  cls += ` st-${st}`;
  if (isSelected) cls += ' selected';
  if (isExcluded) cls += ' excluded';

  const dataField = isField ? ` data-field="${cell.id}"` : '';
  const paragraphsHtml = cell.paragraphs
    .map((p) => `<span class="doc-para-inline">${escapeHtml(p.text)}</span>`)
    .join('');

  return `<td class="${cls}"${dataField} data-cell-id="${cell.id}">${paragraphsHtml}</td>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
