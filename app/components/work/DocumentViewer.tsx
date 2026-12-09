// DocumentViewer: HWPX 편집 보기 (HTML 파싱 + 상호작용)
// 목적: 문서 구조 파악 + 표 셀 클릭으로 칸 추가/선택
"use client";

import { useWorkspace } from '../WorkspaceProvider';
import styles from './DocumentViewer.module.css';
import type { ParsedDoc, FormField, FieldValueType, TargetKind } from '../../lib/types';
import { useRef, useEffect, useState, useCallback, useMemo, useLayoutEffect } from 'react';
import AddFieldPopover from './AddFieldPopover';
import { imageUrl } from '../../lib/client/images';

// 필드맵: id / targetId / labelCellId 별 인덱싱
interface FieldMap {
  byId: Map<string, FormField>;
  byTargetId: Map<string, FormField>;
  byLabelCellId: Map<string, FormField>;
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

// 라벨 뒤 빈칸 위치 찾기 (명세서 4-4)
function locateAfterLabel(text: string, label: string): [number, number] | null {
  if (!label) return null;
  const idx = text.indexOf(label);
  if (idx < 0) return null;
  let start = idx + label.length;
  while (start < text.length && /\s/.test(text[start])) start++;
  let end = start;
  while (end < text.length && !/[■□_\s ㄱ-ㅣ가-힣]/.test(text[end])) end++;
  if (start >= end) return null;
  return [start, end];
}

// 날짜 패턴 위치 찾기 (명세서 4-4)
function locateDate(text: string): [number, number] | null {
  const m = text.match(/\d{4}[-/]\d{1,2}[-/]\d{1,2}/);
  if (!m || m.index === undefined) return null;
  return [m.index, m.index + m[0].length];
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
    // 날짜 패턴 (planner상 별도 처리 가능)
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
    const inner =
      field.value?.text
        ? `<span class="filled">${escapeHtml(field.value.text)}</span>`
        : `<span class="need-input">[${field.name}]</span>`;
    parts.push(
      `<span class="field-hit${field.id === selectedId ? ' selected' : ''} st-${field.status} data-field="${field.id}">${inner}</span>`,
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
  const fieldByTarget = fieldMap.byTargetId.get(cell.id);
  const fieldByLabel = fieldMap.byLabelCellId.get(cell.id);
  const field = fieldByTarget || fieldByLabel;
  const isField = !!field;
  const isSelected = cell.id === selectedId;
  const st = (field?.status as string) ?? 'auto';

  let content = escapeHtml(cell.text);
  if (isField && field.value) {
    if (field.valueType === 'text' && field.value.text) {
      content = `<span class="filled">${escapeHtml(field.value.text)}</span>`;
    } else if (field.valueType === 'check' && field.value.checked) {
      content = content.replace(/□/g, '■');
    } else if (field.valueType === 'date' && field.value.date) {
      content = `<span class="filled">${field.value.date}</span>`;
    } else if (field.valueType === 'image' && field.value.imageId) {
      // 이미지는 오버레이로 표시 (셀에는 글자만 유지, 글 앞으로)
      // content는 이미 escapeHtml(cell.text)로 설정됨 — 그대로 유지
    }
  }

  const cls = `doc-table-cell${isField ? ' field-hit' : ''}${isSelected ? ' selected' : ''}${isField ? ` st-${st}` : ''}`;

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
      const fieldByTarget = fieldMap.byTargetId.get(cell.id);
      const fieldByLabel = fieldMap.byLabelCellId.get(cell.id);
      const field = fieldByTarget || fieldByLabel;
      const isTargetCell = !!fieldByTarget;
      const isLabelCell = !!fieldByLabel;
      const isSelected = cell.id === selectedId;

      let cls: string;
      if (isLabelCell) {
        // 라벨 셀: 회색 배경
        cls = `doc-table-cell field-label${isSelected ? ' selected' : ''}`;
      } else if (isTargetCell) {
        // 입력칸: 값 있으면 done 스타일, 없으면 status별 스타일
        const hasValue = field && field.value && (
          (field.valueType === 'text' && field.value.text) ||
          (field.valueType === 'check' && field.value.checked) ||
          (field.valueType === 'date' && field.value.date)
        );
        if (!hasValue) {
          const statusClass = field && field.status ? ` st-${field.status}` : ' st-manual';
          cls = `doc-table-cell field-hit${statusClass}${isSelected ? ' selected' : ''}`;
        } else {
          // 값 있음: done 스타일 (연한 초록 배경 + 초록 밑줄)
          cls = `doc-table-cell field-hit st-done${isSelected ? ' selected' : ''}`;
        }
      } else {
        cls = 'doc-table-cell';
      }

      let content = escapeHtml(cell.text);
      // 값은 입력칸 셀에만 표시 (라벨 셀은 원래 텍스트 유지)
      if (isTargetCell && field && field.value) {
        if (field.valueType === 'text' && field.value.text) {
          content = `<span class="filled">${escapeHtml(field.value.text)}</span>`;
        } else if (field.valueType === 'check' && field.value.checked) {
          content = content.replace(/□/g, '■');
        } else if (field.valueType === 'date' && field.value.date) {
          content = `<span class="filled">${escapeHtml(field.value.date)}</span>`;
        } else if (field.valueType === 'image' && field.value.imageId) {
          const url = imageUrls[field.value.imageId];
          if (url) {
            const w = field.value.imageWidth;
            const style = w ? `style="width:${w}px; height:auto; max-width:100%"` : 'style="width:100%; height:auto"';
            content = `<img src="${url}" alt="${field.name}" class="field-image" ${style}>`;
          }
        }
      }

      cells.push(
        `<td class="${cls}" data-field="${cell.id}"${style}${rowspan}${colspan}><div class="doc-cell-inner">${content}</div></td>`,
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
    const byTargetId = new Map<string, FormField>();
    const byLabelCellId = new Map<string, FormField>();

    fields.forEach((f) => {
      if (f.excluded) return;  // 칸 아님(excluded)된 필드는 맵에서 제외
      byId.set(f.id, f);
      if (f.target?.id) byTargetId.set(f.target.id, f);
      if (f.labelCellId) byLabelCellId.set(f.labelCellId, f);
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
        // 화면에 표시되는 이미지 크기 (fill.ts와 같은 기준)
        const displayedWidth = f.value?.imageWidth || 120;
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
  }, [imageFieldsWithPosition]);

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
        const targetField = fieldMap.byTargetId.get(cid);
        const labelField = fieldMap.byLabelCellId.get(cid);
        const fieldInfo = targetField ? `target(${targetField.name})` : labelField ? `label(${labelField.name})` : '필드 없음';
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
      const fieldEl = target.closest('[data-field]') as HTMLElement | null;
      if (fieldEl && 'string' === typeof fieldEl.dataset.field) {
        const fieldId = fieldEl.dataset.field;
        const existingField = fieldMap.byTargetId.get(fieldId);
        if (existingField) {
          // 셀 선택 모드에서도 기존 필드 있는 셀은 선택 가능
          if (selectingCellMode) {
            setSelectedCellId(fieldId);
            setSelectingCellMode(false);
          }
          console.log('[DV] 기존 필드 있는 셀 클릭:', { fieldId, existingFieldId: existingField.id, name: existingField.name });
          setSelectedFieldId(existingField.id);
          requestAnimationFrame(() => {
            fieldEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          });
          return; // 기존 필드 있는 셀은 추가 모달 안 열림
        }
        // 셀 선택 모드: 빈 셀 클릭 → selectedCellId 설정 후 모드 해제
        if (selectingCellMode) {
          setSelectedCellId(fieldId);
          setSelectingCellMode(false);
          return;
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
          const existingField = fieldMap.byTargetId.get(fieldId);
          if (existingField) {
            setSelectedFieldId(fieldId);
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
          setPopoverCellId(fieldId);
          setPopoverName('');
          setPopoverKind('cell');
          setPopoverLabelText('');
        } else {
          const p = target.closest('p') || target.closest('.doc-para');
          if (p && p.dataset.id) {
            const fieldId = p.dataset.id;
            const existingField = fieldMap.byTargetId.get(fieldId);
            if (existingField) {
              setSelectedFieldId(fieldId);
              return;
            }
            const rect = p.getBoundingClientRect();
            setPopoverPosition({ top: rect.bottom + 6, left: Math.max(0, rect.left) });
            setShowPopover(true);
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
  return (
    <div className={styles.viewer}>
      <div className={styles.paper} ref={containerRef}>
        {!doc || Object.keys(doc.cells).length === 0 ? (
          <div className={styles['viewer-empty']}>왼쪽에서 파일을 골라 주세요.</div>
        ) : html ? (
          <div className={styles['doc-section']} dangerouslySetInnerHTML={{ __html: html }} />
        ) : null}
        {showPopover && popoverCellId && (
          <div className="debug-badge" style={{ position: 'fixed', top: 0, left: 0, background: '#fff', color: '#000', padding: '4px 8px', fontSize: '12px', zIndex: 9999 }}>
            debug: showPopover={String(showPopover)} popoverCellId={String(popoverCellId)}
          </div>
        )}
        {showPopover && popoverCellId && (
          <AddFieldPopover
            cellId={popoverCellId}
            name={popoverName}
            position={popoverPosition}
            type="text"
            kind={popoverKind}
            onNameChange={setPopoverName}
            onLabelTextChange={setPopoverLabelText}
            onCreate={async (name, type, labelText) => {
              if (activeFileId) {
                await addField(activeFileId, popoverCellId, name, type, popoverKind, labelText);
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
          const style: React.CSSProperties = {
            position: 'absolute',
            left: `${pos.left}px`,
            top: `${pos.top}px`,
            transform: (xSet && ySet) ? undefined : 'translate(-50%, -50%)',
            maxWidth: w ? `${w}px` : '120px',
            maxHeight: w ? 'auto' : '120px',
            width: w ? 'auto' : 'auto',
            height: w ? 'auto' : 'auto',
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
