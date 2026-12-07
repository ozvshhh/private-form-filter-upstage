// HWPX 구역 XML을 문서 순서대로 걸으며 표·셀·문단에 ID를 붙인다.
// 읽기(문서 보기·칸 추출)와 채우기가 같은 함수를 써서 ID가 항상 같다.
import JSZip from 'jszip';
import type { DocCell, DocInline, DocParagraph, DocTable, ParsedDoc } from '../types';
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
