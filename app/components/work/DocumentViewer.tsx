// DocumentViewer: HWPX 편집 보기 (HTML 파싱 + 상호작용)
// 목적: 문서 구조 파악 + 표 셀 클릭으로 칸 추가/선택
"use client";

import { useWorkspace } from '../WorkspaceProvider';
import styles from './DocumentViewer.module.css';
import type { ParsedDoc, FormField, FieldValueType, TargetKind } from '../../lib/types';
import { useRef, useEffect, useState, useCallback, useMemo, useLayoutEffect } from 'react';
import AddFieldPopover from './AddFieldPopover';
import { imageUrl } from '../../lib/client/images';
import {
  locateDate,
  locateAfterLabel,
  valueToText,
  fillCheckBox,
} from '../../lib/text-fill';

// 필드맵: id / targetId / labelCellId 별 인덱싱 (한 셀에 여러 필드 가능 → 배열)
interface FieldMap {
  byId: Map<string, FormField>;
  byTargetId: Map<string, FormField[]>;
  byLabelCellId: Map<string, FormField[]>;
}

// 셀 텍스트에 여러 필드 값 채우기 (셀 단위 렌더링용)
// text-fill.ts의 locateAfterLabel / locateDate 사용
function fillCellText(
  cellIds: string[],
  allFields: FormField[],
  text: string,
  selectedId: string | null,
  imageUrls: Record<string, string>,
): string {
  // cellIds에 해당하는 필드만 필터링
  const cellFields = allFields.filter((f) => {
    const t = f.target;
    if (t.kind === 'cell' || t.kind === 'cell-after-label' || t.kind === 'date-pattern' || t.kind === 'page') {
      return cellIds.includes(t.id);
    }
    return false;
  });

  if (cellFields.length === 0) return escapeHtml(text);

  // 체크박스 필드 먼저 처리 (□→■, 텍스트 자체 교체)
  const checkFields = cellFields.filter(f => f.valueType === 'check');
  if (checkFields.length > 0) {
    let modifiedText = text;
    for (const cf of checkFields) {
      if (cf.value?.checked) {
        const filled = fillCheckBox(modifiedText, cf.target.labelText);
        if (filled) modifiedText = filled;
      }
    }
    text = modifiedText;
  }

  // 각 필드의 범위 계산 (체크박스·이미지 제외)
  const ranges: { field: FormField; start: number; end: number }[] = [];
  for (const f of cellFields) {
    if (f.valueType === 'check') continue;  // 체크박스는 별도 처리됨
    if (f.valueType === 'image') continue;  // 이미지는 오버레이로 표시, 텍스트 범위 제외
    if (f.target.kind === 'cell-after-label' && f.target.labelText) {
      const r = locateAfterLabel(text, f.target.labelText);
      if (r) ranges.push({ field: f, start: r[0], end: r[1] });
    } else if (f.target.kind === 'cell') {
      ranges.push({ field: f, start: 0, end: text.length });
    } else if (f.target.kind === 'date-pattern') {
      const r = locateDate(text);
      if (r) ranges.push({ field: f, start: r[0], end: r[1] });
    }
  }

  if (ranges.length === 0) return escapeHtml(text);

  // 겹치는 범위 제거
  const nonOverlapping: { field: FormField; start: number; end: number }[] = [];
  for (const r of ranges) {
    const overlap = nonOverlapping.some((ex) => r.start < ex.end && ex.start < r.end);
    if (!overlap) nonOverlapping.push(r);
  }
  nonOverlapping.sort((a, b) => a.start - b.start);

  // 텍스트 조각화
  const parts: string[] = [];
  let lastEnd = 0;
  for (const r of nonOverlapping) {
    if (r.start > lastEnd) {
      parts.push(escapeHtml(text.slice(lastEnd, r.start)));
    }
    const field = r.field;
    const textValue = valueToText(field.valueType, field.value);
    const inner =
      textValue
        ? `<span class="filled">${escapeHtml(textValue)}</span>`
        : `<span class="need-input">[${field.name}]</span>`;
    parts.push(
      `<span class="field-hit${field.id === selectedId ? ' selected' : ''} st-${field.status}" data-field="${field.id}">${inner}</span>`,
    );
    lastEnd = r.end;
  }
  if (lastEnd < text.length) {
    parts.push(escapeHtml(text.slice(lastEnd)));
  }

  return parts.join('');
}

// ── 유틸리티 ──────────────────────────────────────────────────────────────

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// 문단 텍스트에서 폼필드 위치 표시
function renderTextWithFields(
  text: string,
  fieldMap: FieldMap,
  selectedId: string | null,
  paraId: string,
): string {
  const fields = Array.from(fieldMap.byId.values())
    .filter((f) => f.target.id === paraId && !f.excluded);

  if (fields.length === 0) return escapeHtml(text);

  // 각 필드의 범위 계산
  const ranges: { field: FormField; start: number; end: number }[] = [];

  for (const f of fields) {
    if (f.target.kind === 'cell-after-label' || f.target.kind === 'paragraph-after-label') {
      if (f.target.labelText) {
        const r = locateAfterLabel(text, f.target.labelText);
        if (r) ranges.push({ field: f, start: r[0], end: r[1] });
      }
    }
    if (f.valueType === 'check') continue;
    if (f.valueType === 'image') continue;
    if (f.target.kind === 'cell-after-label' || f.target.kind === 'paragraph-after-label') {
      if (f.target.labelText) {
        const r = locateAfterLabel(text, f.target.labelText);
        if (r) ranges.push({ field: f, start: r[0], end: r[1] });
      }
    }
    // 날짜 패턴
    if (f.target.kind === 'date-pattern') {
      const r = locateDate(text);
      if (r) ranges.push({ field: f, start: r[0], end: r[1] });
    }
  }

  if (ranges.length === 0) return escapeHtml(text);

  // 겹치는 범위 제거
  const nonOverlapping: typeof ranges = [];
  for (const r of ranges) {
    const overlap = nonOverlapping.some((ex) => r.start < ex.end && ex.start < r.end);
    if (!overlap) nonOverlapping.push(r);
  }
  nonOverlapping.sort((a, b) => a.start - b.start);

  // 텍스트 조각화
  const parts: string[] = [];
  let lastEnd = 0;
  for (const r of nonOverlapping) {
    if (r.start > lastEnd) {
      parts.push(escapeHtml(text.slice(lastEnd, r.start)));
    }
    const field = r.field;
    const textValue = valueToText(field.valueType, field.value);
    const inner =
      textValue
        ? `<span class="filled">${escapeHtml(textValue)}</span>`
        : `<span class="need-input">[${field.name}]</span>`;
    parts.push(
      `<span class="field-hit${field.id === selectedId ? ' selected' : ''} st-${field.status}" data-field="${field.id}">${inner}</span>`,
    );
    lastEnd = r.end;
  }
  if (lastEnd < text.length) {
    parts.push(escapeHtml(text.slice(lastEnd)));
  }

  return parts.join('');
}

// ── 표 렌더링 ──────────────────────────────────────────────────────────────

function renderCell(
  cell: { id: string; text: string; rowSpan: number; colSpan: number },
  fieldMap: FieldMap,
  selectedId: string | null,
  imageUrls: Record<string, string>,
): string {
  // 해당 셀에 속한 모든 필드 수집 (byTargetId + byLabelCellId)
  const targetFields = fieldMap.byTargetId.get(cell.id) ?? [];
  const labelFields = fieldMap.byLabelCellId.get(cell.id) ?? [];
  const allFieldsInCell = [...targetFields, ...labelFields];

  // 셀 색: 여러 필드 중 가장 급한 상태 기준
  const statusPriority: Record<string, number> = {
    manual: 4,
    needs: 3,
    auto: 2,
    done: 1,
  };
  let maxPriority = 0;
  for (const f of allFieldsInCell) {
    const p = statusPriority[f.status] ?? 0;
    if (p > maxPriority) maxPriority = p;
  }
  const st =
    maxPriority === 4 ? 'manual' : maxPriority === 3 ? 'needs' : maxPriority === 2 ? 'auto' : 'done';

  const isField = allFieldsInCell.length > 0;

  // fillCellText로 여러 필드 반영한 텍스트 생성
  const allFieldsFlat = Array.from(fieldMap.byTargetId.values()).flatMap((a) => a)
    .concat(Array.from(fieldMap.byLabelCellId.values()).flatMap((a) => a));
  const content = fillCellText([cell.id], allFieldsFlat, cell.text, selectedId, imageUrls);

  const cls = `doc-table-cell${isField ? ' field-hit' : ''}${allFieldsInCell.some(f => f.id === selectedId) ? ' selected' : ''}${isField ? ` st-${st}` : ''}`;

  return `<div class="doc-cell-inner">${content}</div>`;
}

function renderTable(
  table: ParsedDoc['tables'][string],
  fieldMap: FieldMap,
  selectedId: string | null,
  imageUrls: Record<string, string>,
): string {
  const n = Math.max(1, table.colCnt);

  // 열 너비 계산: 각 열에서 시작하는 colSpan===1 셀들의 평균 너비 사용
  const widths = new Array(n).fill(0);
  const counts = new Array(n).fill(0);

  for (const cell of table.cells) {
    if (cell.colSpan === 1 && cell.col < n && cell.width != null) {
      widths[cell.col] += cell.width;
      counts[cell.col]++;
    }
  }

  // 평균 계산, 데이터 없는 열은 table.width / colCnt로 채움
  const defaultW = table.width ? table.width / n : 0;
  const w = widths.map((sum, i) => {
    if (counts[i] > 0) return sum / counts[i];
    return defaultW || 1;
  });

  const total = w.reduce((a, b) => a + b, 0);
  const percents = w.map((v) => (total > 0 ? (v / total) * 100 : 100 / n));

  const colgroup = `<colgroup>${percents.map((p) => `<col style="width:${p.toFixed(1)}%">`).join('')}</colgroup>`;

  const rows: string[] = [];
  for (let r = 0; r < table.rowCnt; r++) {
    const cells: string[] = [];
    for (let c = 0; c < table.colCnt; c++) {
      const cell = table.cells.find((cell) => cell.row === r && cell.col === c);
      if (!cell) {
        // 행 루프 계속 (이 열은 이전 행의 rowspan/colspan이 점유)
        continue;
      }

      // 이 셀이 걸친 열 너비 합
      const colWidths: number[] = [];
      for (let cc = cell.col; cc < cell.col + cell.colSpan; cc++) {
        if (cc < n) colWidths.push(percents[cc]);
      }
      const widthPct = colWidths.length ? colWidths.reduce((a, b) => a + b, 0) : 0;
      const rowspan = cell.rowSpan > 1 ? ` rowspan="${cell.rowSpan}"` : '';
      const colspan = cell.colSpan > 1 ? ` colspan="${cell.colSpan}"` : '';
      const style = ` style="width:${widthPct.toFixed(1)}%"`;
      const targetFields = fieldMap.byTargetId.get(cell.id);
      const labelFields = fieldMap.byLabelCellId.get(cell.id);
      const isTargetCell = targetFields && targetFields.length > 0;
      const isLabelCell = labelFields && labelFields.length > 0;
      const allFieldsInCell = [...(targetFields ?? []), ...(labelFields ?? [])];
      const isSelected = allFieldsInCell.some(f => f.id === selectedId);
      const fieldsInCell = allFieldsInCell;
      const isField = allFieldsInCell.length > 0;

      let cls: string;
      if (isLabelCell) {
        // 라벨 셀: 회색 배경
        cls = `doc-table-cell field-label${isSelected ? ' selected' : ''}`;
      } else if (isTargetCell) {
        // 입력칸: 상태 기준 스타일
        const statusPriority: Record<string, number> = { manual: 4, needs: 3, auto: 2, done: 1 };
        let maxPriority = 0;
        for (const f of fieldsInCell) {
          const p = statusPriority[f.status] ?? 0;
          if (p > maxPriority) maxPriority = p;
        }
        const st = maxPriority === 4 ? 'manual' : maxPriority === 3 ? 'needs' : maxPriority === 2 ? 'auto' : 'done';
        cls = `doc-table-cell field-hit st-${st}${isSelected ? ' selected' : ''}`;
      } else {
        cls = 'doc-table-cell';
      }

      // 셀에 '셀 전체' 칸이 있는지 확인
      const hasCellWhole = allFieldsInCell.some(f => f.target?.kind === 'cell');

      // "+ 이 셀에 칸 추가" 버튼 (셀 선택 + 필드 있음 + 셀 전체 아님)
      const showAddBtn = isSelected && isField && !hasCellWhole;
      const addBtnHtml = showAddBtn
        ? `<button class="add-field-btn-cell" data-cell-id="${cell.id}" title="이 셀에 칸 추가">+ 이 셀에 칸 추가</button>`
        : '';

      cells.push(
        `<td class="${cls}" data-field="${cell.id}"${style}${rowspan}${colspan}><div class="doc-cell-inner">${renderCell(cell, fieldMap, selectedId, imageUrls)}${addBtnHtml}</div></td>`,
      );

      // 병합된 열만큼 건너뛰기 (이미 렌더링됨)
      if (cell.colSpan > 1) {
        c += cell.colSpan - 1;
      }
    }
    rows.push(`<tr>${cells.join('')}</tr>`);
  }

  return `<table class="doc-table">${colgroup}<tbody>${rows.join('')}</tbody></table>`;
}

// ── 문단 렌더링 ────────────────────────────────────────────────────────────

function renderParagraph(
  p: ParsedDoc['paragraphs'][string],
  fieldMap: FieldMap,
  selectedId: string | null,
  imageUrls: Record<string, string>,
): string {
  if (p.inCell) return '';

  const parts: string[] = [];
  for (const item of p.items) {
    if (item.t === 'text') {
      parts.push(renderTextWithFields(item.text, fieldMap, selectedId, p.id));
    } else if (item.t === 'pic') {
      parts.push('<span class="pic-placeholder">[이미지]</span>');
    } else if (item.t === 'table') {
      parts.push(renderTable(item.table, fieldMap, selectedId, imageUrls));
    }
  }

  const hasField = Array.from(fieldMap.byId.values()).some(
    (f) => (f.target.id === p.id || f.labelCellId === p.id) && !f.excluded,
  );
  const isLabelPara = Array.from(fieldMap.byId.values()).some(
    (f) => f.labelCellId === p.id && !f.excluded,
  );
  const cls =
    (hasField || isLabelPara) && p.id === selectedId
      ? 'doc-para has-field selected'
      : hasField || isLabelPara
        ? 'doc-para has-field'
        : 'doc-para';

  return `<p class="${cls}" data-field="${p.id}">${parts.join('')}</p>`;
}

// ── 전체 문서 렌더링 ──────────────────────────────────────────────────────

function renderDoc(
  doc: ParsedDoc,
  fieldMap: FieldMap,
  selectedId: string | null,
  imageUrls: Record<string, string>,
): string {
  const sectionsHtml: string[] = [];
  const sections = doc.sections.length > 0 ? doc.sections : [Object.values(doc.paragraphs)];
  for (const section of sections) {
    const paras: string[] = [];
    for (const p of section) {
      paras.push(renderParagraph(p, fieldMap, selectedId, imageUrls));
    }
    sectionsHtml.push(`<div class="doc-section">${paras.join('')}</div>`);
  }
  return sectionsHtml.join('');
}

// ── 컴포넌트 ──────────────────────────────────────────────────────────────

export default function DocumentViewer() {
  const { files, activeFileId, fields, selectedFieldId, setSelectedFieldId, addField, selectingCellMode, setSelectingCellMode, setSelectedCellId } =
    useWorkspace();
  const activeFile = files.find((f) => f.id === activeFileId);
  const doc = activeFile?.doc as ParsedDoc | undefined;
  const containerRef = useRef<HTMLDivElement>(null);
  const [showPopover, setShowPopover] = useState(false);
  const [popoverCellId, setPopoverCellId] = useState<string | null>(null);
  const [popoverName, setPopoverName] = useState('');
  const [popoverKind, setPopoverKind] = useState<TargetKind>('cell');
  const [popoverLabelText, setPopoverLabelText] = useState('');
  const [popoverPosition, setPopoverPosition] = useState<{ top: number; left: number } | null>(null);
  const [popoverType, setPopoverType] = useState<'button' | 'cell'>('button');

  const extractLabelText = (doc: ParsedDoc | undefined, paragraphId: string): string => {
    if (!doc) return '';
    for (const section of doc.sections) {
      for (const p of section) {
        if (p.id === paragraphId) {
          const text = p.text.trim();
          const m = text.match(/^[^\n:]+(?:\s*[:：])?/);
          return m ? m[0].trim() : text;
        }
      }
    }
    return '';
  };

  const fieldMap = useMemo(() => {
    const byId = new Map<string, FormField>();
    const byTargetId = new Map<string, FormField[]>();
    const byLabelCellId = new Map<string, FormField[]>();

    fields.forEach((f) => {
      if (f.excluded) return;  // 칸 아님(excluded)된 필드는 맵에서 제외
      byId.set(f.id, f);
      if (f.target?.id) {
        const arr = byTargetId.get(f.target.id) ?? [];
        arr.push(f);
        byTargetId.set(f.target.id, arr);
      }
      if (f.labelCellId) {
        const arr = byLabelCellId.get(f.labelCellId) ?? [];
        arr.push(f);
        byLabelCellId.set(f.labelCellId, arr);
      }
    });

    return { byId, byTargetId, byLabelCellId };
  }, [fields]);

  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    const urls: Record<string, string> = {};
    for (const f of fields) {
      const imageId = f.value?.imageId;
      if (f.valueType === 'image' && imageId && !urls[imageId]) {
        imageUrl(imageId).then(url => {
          if (url) {
            urls[imageId] = url;
            setImageUrls(prev => ({ ...prev, [imageId]: url }));
          }
        });
      }
    }
  }, [fields]);

  const imageFieldsWithPosition = useMemo(() => {
    return fields.filter(
      (f) => f.valueType === 'image' && f.value?.imageId
    );
  }, [fields]);

  // 이미지 위치 미리보기 오버레이 이미지 URL
  const [positionImageUrls, setPositionImageUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    const urls: Record<string, string> = {};
    for (const f of imageFieldsWithPosition) {
      const imageId = f.value?.imageId!;
      if (!urls[imageId]) {
        imageUrl(imageId).then((url) => {
          if (url) {
            urls[imageId] = url;
            setPositionImageUrls((prev) => ({ ...prev, [imageId]: url }));
          }
        });
      }
    }
  }, [imageFieldsWithPosition]);

  // 오버레이 위치: 셀 기준 + imageX/imageY 오프셋 (원본 위치 기준)
  const [overlayPositions, setOverlayPositions] = useState<Record<string, { left: number; top: number }>>({});

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || imageFieldsWithPosition.length === 0) return;

    const positions: Record<string, { left: number; top: number }> = {};
    const paperRect = container.getBoundingClientRect();

    for (const f of imageFieldsWithPosition) {
      // 셀 요소 찾기 (data-field = 필드 target.id)
      const cellEl = container.querySelector(`td[data-field="${f.target.id}"]`);
      if (cellEl) {
        const cellRect = cellEl.getBoundingClientRect();
        const xSet = f.value?.imageX != null;
        const ySet = f.value?.imageY != null;
        const x = f.value?.imageX ?? 0.5;  // 기본값: 셀 가운데 (비율 0.5)
        const y = f.value?.imageY ?? 0.5;
        // 셀에 다른 필드(이미지 외)가 있는지 확인
        const allFieldsInCell = fieldMap.byTargetId.get(f.target.id) ?? [];
        const hasOtherFields = allFieldsInCell.some(g => g.valueType !== 'image');
        // 화면에 표시되는 이미지 크기: 다른 칸과 같이 있으면 80px, 단독이면 셀 너비 기준
        const displayedWidth = hasOtherFields
          ? 80  // 다른 칸과 같이 있는 셀: 고정 80px
          : (f.value?.imageWidth || Math.min(cellRect.width, 120));
        // 높이: width × 기본 비율 (4:3 추정, 정확도는 이미지 업로드 시 저장된 값 필요)
        const displayedHeight = Math.round(displayedWidth * 0.75);
        // 위치 = 남은 공간 × 비율 (셀에서 이미지를 뺀 공간에서 어느 위치인지)
        // 0 = 왼쪽(위) 끝, 0.5 = 가운데, 1 = 오른쪽(아래) 끝
        const offsetX = xSet ? (cellRect.width - displayedWidth) * x : (cellRect.width - displayedWidth) / 2;
        const offsetY = ySet ? (cellRect.height - displayedHeight) * y : (cellRect.height - displayedHeight) / 2;
        positions[f.id] = {
          left: cellRect.left - paperRect.left + offsetX,
          top: cellRect.top - paperRect.top + offsetY,
        };
      }
    }

    setOverlayPositions(positions);
  }, [imageFieldsWithPosition, fieldMap]);

  const html = doc && Object.keys(doc.cells).length > 0
    ? renderDoc(doc, fieldMap, selectedFieldId, imageUrls)
    : null;

  // 디버깅: 셀 구조 로그
  useEffect(() => {
    if (doc && Object.keys(doc.cells).length > 0) {
      console.log('[DocumentViewer] 문서 로드됨');
      console.log(`  셀 개수: ${Object.keys(doc.cells).length}`);
      console.log(`  표 개수: ${Object.keys(doc.tables).length}`);
      console.log(`  필드 개수: ${fields.length}`);
      console.log('\n=== 셀 목록 ===');
      for (const [cid, cell] of Object.entries(doc.cells)) {
        const targetFields = fieldMap.byTargetId.get(cid);
        const labelFields = fieldMap.byLabelCellId.get(cid);
        const targetName = targetFields && targetFields.length > 0 ? targetFields[0].name : '';
        const labelName = labelFields && labelFields.length > 0 ? labelFields[0].name : '';
        const fieldInfo = targetName ? `target(${targetName})` : labelName ? `label(${labelName})` : '필드 없음';
        console.log(`  ${cid}: "${cell.text.replace(/\n/g, ' / ').slice(0, 40)}" → ${fieldInfo}`);
      }
      console.log('\n=== 필드 목록 ===');
      fields.forEach(f => {
        console.log(`  ${f.id}: name="${f.name}" targetId="${f.target.id}" labelCellId="${f.labelCellId || 'null'}" status="${f.status}"`);
      });
    }
  }, [doc, fields, fieldMap]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      // "+ 이 셀에 칸 추가" 버튼 클릭 처리
      const addBtn = target.closest('.add-field-btn-cell');
      if (addBtn) {
        const cellId = (addBtn as HTMLElement).dataset.cellId;
        if (cellId) {
          setPopoverCellId(cellId);
          setPopoverName('');
          setPopoverKind('cell-after-label');
          setPopoverLabelText('');
          const rect = addBtn.getBoundingClientRect();
          setPopoverPosition({ top: rect.bottom + 4, left: rect.left });
          setShowPopover(true);
          setPopoverType('button');
        }
        return;
      }
      const fieldEl = target.closest('[data-field]') as HTMLElement | null;
      if (fieldEl && 'string' === typeof fieldEl.dataset.field) {
        const fieldId = fieldEl.dataset.field;
        // 셀 선택 모드: 셀 먼저 선택 (기존 필드 있어도 셀 선택)
        if (selectingCellMode) {
          setSelectedCellId(fieldId);
          setSelectingCellMode(false);
          return;
        }
        // 1. fieldMap.byId에 있으면 → 그 필드만 선택 후 끝
        const byIdField = fieldMap.byId.get(fieldId);
        if (byIdField) {
          setSelectedFieldId(byIdField.id);
          return;
        }
        // 2. fieldMap.byTargetId에 있으면 → 셀 ID, 첫 번째 필드 선택
        const existingFields = fieldMap.byTargetId.get(fieldId) ?? [];
        const existingField = existingFields[0];
        if (existingField) {
          console.log('[DV] 기존 필드 있는 셀 클릭:', { fieldId, existingFieldId: existingField.id, name: existingField.name });
          setSelectedFieldId(existingField.id);
          requestAnimationFrame(() => {
            fieldEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          });
          return; // 기존 필드 있는 셀은 추가 모달 안 열림
        }
        const isCell = fieldEl.tagName === 'TD';
        const kind: TargetKind = isCell ? 'cell' : 'paragraph-after-label';
        // 빈 셀(병합 누락 위치, width/height=0)은 필드 추가 불가
        const cellData = doc?.cells[fieldId];
        if (isCell && cellData && (cellData.width === 0 || cellData.height === 0)) {
          setPopoverCellId(null);
          setShowPopover(false);
          console.warn('[DocumentViewer] 빈 셀은 필드 추가 불가:', fieldId);
          return;
        }
        const rect = fieldEl.getBoundingClientRect();
        setPopoverPosition({ top: rect.bottom + 6, left: Math.max(0, rect.left) });
        setShowPopover(true);
        setPopoverType('cell');
        setPopoverCellId(fieldId);
        setPopoverName('');
        setPopoverKind(kind);
        if (!isCell) {
          setPopoverLabelText(extractLabelText(doc, fieldId));
        } else {
          setPopoverLabelText('');
        }
      } else {
        const td = target.closest('td');
        if (td && td.dataset.field) {
          const fieldId = td.dataset.field;
          const byIdField = fieldMap.byId.get(fieldId);
          if (byIdField) {
            setSelectedFieldId(byIdField.id);
            return;
          }
          const existingFields = fieldMap.byTargetId.get(fieldId) ?? [];
          const existingField = existingFields[0];
          if (existingField) {
            setSelectedFieldId(existingField.id);
            return;
          }
          // 빈 셀(병합 누락 위치, width/height=0)은 필드 추가 불가
          const cellData = doc?.cells[fieldId];
          if (cellData && (cellData.width === 0 || cellData.height === 0)) {
            return;
          }
          const rect = td.getBoundingClientRect();
          setPopoverPosition({ top: rect.bottom + 6, left: Math.max(0, rect.left) });
          setShowPopover(true);
          setPopoverType('cell');
          setPopoverCellId(fieldId);
          setPopoverName('');
          setPopoverKind('cell');
          setPopoverLabelText('');
        } else {
          const p = target.closest('p') || target.closest('.doc-para');
          if (p && p.dataset.id) {
            const fieldId = p.dataset.id;
            const byIdField = fieldMap.byId.get(fieldId);
            if (byIdField) {
              setSelectedFieldId(byIdField.id);
              return;
            }
            const existingFields = fieldMap.byTargetId.get(fieldId) ?? [];
            const existingField = existingFields[0];
            if (existingField) {
              setSelectedFieldId(existingField.id);
              return;
            }
            const rect = p.getBoundingClientRect();
            setPopoverPosition({ top: rect.bottom + 6, left: Math.max(0, rect.left) });
            setShowPopover(true);
            setPopoverType('cell');
            setPopoverCellId(fieldId);
            setPopoverName('');
            setPopoverKind('paragraph-after-label');
            setPopoverLabelText(extractLabelText(doc, fieldId));
          }
        }
      }
    };

    container.addEventListener('click', handleClick);
    return () => container.removeEventListener('click', handleClick);
  }, [fieldMap, setSelectedFieldId, activeFileId, addField]);

  // 팝오버 외부 클릭 시 닫기
  useEffect(() => {
    if (!showPopover) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.popover') && target !== containerRef.current) {
        setShowPopover(false);
        setPopoverCellId(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showPopover]);

  // "+ 이 셀에 칸 추가" 버튼 전용 스타일
  const addFieldBtnStyle = `
    .add-field-btn-cell {
      position: absolute;
      bottom: 2px;
      right: 2px;
      padding: 2px 6px;
      font-size: 11px;
      font-weight: 600;
      background: #fff;
      border: 1px solid #ccc;
      border-radius: 4px;
      cursor: pointer;
      color: #333;
      z-index: 10;
      box-shadow: 0 1px 3px rgba(0,0,0,0.15);
      line-height: 1.4;
    }
    .add-field-btn-cell:hover {
      background: #f5f5f5;
      border-color: #999;
    }
  `;

  return (
    <div className={styles.viewer}>
      <style>{addFieldBtnStyle}</style>
      <div className={styles.paper} ref={containerRef}>
        {!doc || Object.keys(doc.cells).length === 0 ? (
          <div className={styles['viewer-empty']}>왼쪽에서 파일을 골라 주세요.</div>
        ) : html ? (
          <div className={styles['doc-section']} dangerouslySetInnerHTML={{ __html: html }} />
        ) : null}
        {showPopover && popoverCellId && (
          <AddFieldPopover
            cellId={popoverCellId}
            name={popoverName}
            position={popoverPosition}
            type="text"
            kind={popoverKind}
            labelText={popoverLabelText}
            popoverType={popoverType}
            hasImageInCell={fieldMap.byTargetId.get(popoverCellId)?.some(f => f.valueType === 'image') ?? false}
            onNameChange={setPopoverName}
            onLabelTextChange={setPopoverLabelText}
            onCreate={async (name, type, labelText, selectedKind) => {
              if (activeFileId) {
                await addField(activeFileId, popoverCellId, name, type, selectedKind, labelText);
              }
              setShowPopover(false);
              setPopoverCellId(null);
              setPopoverKind('cell');
              setPopoverLabelText('');
            }}
            onClose={() => {
              setShowPopover(false);
              setPopoverCellId(null);
              setPopoverKind('cell');
              setPopoverLabelText('');
            }}
          />
        )}
      </div>

      {/* 이미지 위치 미리보기 (문서 내부 상대 위치) */}
      {imageFieldsWithPosition.length > 0 && positionImageUrls && (
        imageFieldsWithPosition.map((f) => {
          const imageId = f.value?.imageId!;
          const url = positionImageUrls[imageId];
          if (!url) return null;
          const pos = overlayPositions[f.id];
          if (!pos) return null;
          const w = f.value?.imageWidth;
          const xSet = f.value?.imageX != null;
          const ySet = f.value?.imageY != null;
          // 셀에 다른 필드가 있는지 확인 (이미지 너비 결정용)
          const allFieldsInCell = fieldMap.byTargetId.get(f.target.id) ?? [];
          const hasOtherFields = allFieldsInCell.some(g => g.valueType !== 'image');
          const displayW = hasOtherFields ? 80 : (w || 120);
          const style: React.CSSProperties = {
            position: 'absolute',
            left: `${pos.left}px`,
            top: `${pos.top}px`,
            transform: (xSet && ySet) ? undefined : 'translate(-50%, -50%)',
            maxWidth: `${displayW}px`,
            maxHeight: w ? 'auto' : '120px',
            width: 'auto',
            height: 'auto',
          };
          return (
            <img
              key={f.id}
              src={url}
              alt={f.name}
              className={styles.imageOverlayImg}
              style={style}
            />
          );
        })
      )}

      {/* HTML 렌더링용 전역 스타일 (CSS Module 해시는 dangerouslySetInnerHTML에 적용 안 됨) */}
      <style>{`
        .doc-section { margin: 0; }
        .doc-para { margin: 8px 0; color: #1f2937; white-space: pre-wrap; }
        .doc-para.has-field { }
        .doc-para.selected { }

        .doc-table { width: 100%; border-collapse: collapse; table-layout: fixed; margin: 4px 0; }
        .doc-table td { border: 1px solid black; padding: 6px 8px; vertical-align: middle; position: relative; font-size: 13px; background: #fff; }
        .doc-table-cell { }
        .doc-cell-inner { }
        .doc-cell-empty { border: 1px solid black; padding: 6px 8px; background: #fff; }
        .field-hit .filled { color: #1B64DA; font-weight: 600; }
        .field-hit { cursor: pointer; border-bottom: 2.5px solid transparent; }
        .field-hit.st-auto { background: #E7F8F0; border-bottom-color: #03B26C; }
        .field-hit.st-needs { background: #FFF6E5; border-bottom-color: #FF9F0A; }
        .field-hit.st-manual { background: #FFEFF0; border-bottom-color: #F04452; }
        .field-hit.st-done { background: #E7F8F0; border-bottom-color: #03B26C; }
        .field-hit:hover { border-bottom-color: #3182F6; }
        .field-hit.selected { background: #E8F3FF !important; border-bottom-color: #3182F6; box-shadow: 0 0 0 3px rgba(49,130,246,0.18); z-index: 1; }
        span.field-hit { border-radius: 6px; padding: 0 3px; }
        .need-input { color: #D22030; font-size: 12px; font-weight: 500; }

        .doc-table-cell.field-label { background: #f3f4f6; color: #6b7280; font-weight: 500; cursor: pointer; }
        .field-label:hover { outline: 1.5px dashed #d1d5db; outline-offset: -3px; }
        .field-label.selected { background: #e5e7eb !important; outline: 2px solid #3182F6; }

        .pic-placeholder { display: inline-block; font-size: 11px; color: #6b7684; border: 1px dashed #d1d6db; border-radius: 6px; padding: 2px 6px; }

        .popover { position: absolute; z-index: 20; top: calc(100% + 6px); left: 0; width: 288px; background: #fff; border: 1px solid #d1d6db; border-radius: 16px; box-shadow: 0 4px 8px rgba(0,23,51,.04), 0 16px 48px rgba(0,23,51,.12); padding: 16px; display: flex; flex-direction: column; gap: 10px; font-weight: 400; cursor: default; text-align: left; }
        .popover-title { font-size: 14px; font-weight: 700; }
        .input { width: 100%; padding: 8px 10px; border: 1px solid #d1d6db; border-radius: 8px; font-size: 13px; box-sizing: border-box; background: #fff; color: #1f2937; }
        .input:focus { outline: none; border-color: #3182F6; box-shadow: 0 0 0 3px rgba(49,130,246,.18); }
        .btn { padding: 8px 16px; border-radius: 8px; font-size: 13px; font-weight: 500; cursor: pointer; }
        .btn-primary { background: #3182F6; color: #fff; border: none; }
        .btn-primary:hover { background: #1B64DA; }
        .btn-text { padding: 6px 12px; background: transparent; color: #6b7684; border: none; font-size: 12px; cursor: pointer; }
        .btn-text:hover { color: #1f2937; }
        .chips { display: flex; gap: 6px; flex-wrap: wrap; }
        .chip { flex: 1; min-height: 36px; padding: 6px 12px; border: 1px solid #d1d6db; border-radius: 8px; background: #fff; font-size: 12px; cursor: pointer; color: #6b7684; }
        .chip:hover { border-color: #3182F6; }
        .chip.selected { border-color: #3182F6 !important; background: rgba(49,130,246,.1) !important; color: #3182F6 !important; }
        @keyframes pop-in { from { opacity: 0; transform: translateY(4px) scale(.98); } }
      `}</style>
    </div>
  );
}
