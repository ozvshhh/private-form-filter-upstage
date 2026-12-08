# 편집 보기 (HTML 파싱 + 상호작용) 구현 프롬프트

## 목적
사용자가 올린 양식(HWPX)을 HTML로 파싱해서 화면에 보여준다. 목표는:
1. 문서 구조(표, 셀, 문단, 텍스트)를 파악할 수 있게 보여줌
2. 표 셀 클릭 → 해당 칸에 값 입력/선택 등 상호작용 가능하게 함
3. 100% 원본과 똑같이 그리는 게 아님. 구조와 글 정도 파악하고 상호작용하는 게 주 목적

## 1. 데이터 모델

```ts
// 파일에서 읽은 문서 구조
export interface ParsedDoc {
  sections: DocParagraph[][];
  cells: Record<string, DocCell>;
  paragraphs: Record<string, DocParagraph>;
  tables: Record<string, DocTable>;
}

export interface DocCell {
  id: string;       // "t0-r0-c0" 형태
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
  width: number;    // 1/100pt 단위
  height: number;
  paragraphs: DocParagraph[];
  text: string;     // 셀 안 텍스트 (줄바꿈 \n)
}

export interface DocTable {
  id: string;       // "t0" 형태
  rowCnt: number;
  colCnt: number;
  width: number;
  cells: DocCell[];
}

export interface DocParagraph {
  id: string;       // "p0" 형태
  inCell: boolean;
  items: DocInline[];
  text: string;
}

export type DocInline = { t: 'text'; text: string } | { t: 'pic' } | { t: 'table'; table: DocTable };

// 칸(필드) 정보
export interface FormField {
  id: string;
  name: string;
  valueType: 'text' | 'image' | 'check' | 'date';
  target: { kind: 'cell' | 'cell-after-label' | 'paragraph-after-label'; id: string; labelText?: string };
  status: 'auto' | 'needs' | 'manual' | 'done';
  value?: { text?: string; imageId?: string; checked?: boolean; date?: string };
  excluded?: boolean;
}
```

ID 규칙:
- 문단: `p{순서}` (0부터)
- 표: `t{순서}` (0부터)
- 셀: `{표id}-r{행}-c{열}`

## 2. HTML 파싱 (renderDoc)

`ParsedDoc` → HTML 문자열. 목적은 구조 보여주고 상호작용 가능하게 하는 것.

### 2-1. 전체 구조
```html
<div class="viewer">
  <div class="paper">
    <div class="doc-section">
      <!-- sections[0] 렌더링 -->
      <p class="doc-para">텍스트...</p>
      <table class="doc-table">...</table>
    </div>
  </div>
</div>
```

### 2-2. 표 렌더링 (열 너비 비율 유지)

```ts
function renderTable(table: DocTable, fieldMap: Map<string, FormField>, selectedId: string | null): string {
  // 열 너비 계산
  const n = Math.max(1, table.colCnt);
  const w = new Array(n).fill(0);
  for (const cell of table.cells) {
    if (cell.colSpan === 1 && cell.col < n && w[cell.col] === 0) {
      w[cell.col] = cell.width;
    }
  }
  const known = w.reduce((a, b) => a + b, 0);
  const missing = w.filter(v => v === 0).length;
  const rest = missing > 0 ? Math.max(0, (table.width || known) - known) / missing : 0;
  const filled = w.map(v => v || rest || 1);
  const total = filled.reduce((a, b) => a + b, 0);
  const percents = filled.map(v => (v / total) * 100);

  const colgroup = `<colgroup>${percents.map(p => `<col style="width:${p.toFixed(1)}%">`).join('')}</colgroup>`;

  const rows = [];
  for (let r = 0; r < table.rowCnt; r++) {
    const cells = [];
    for (let c = 0; c < table.colCnt; c++) {
      const cell = table.cells.find(cell => cell.row === r && cell.col === c);
      if (cell) {
        const colWidths = [];
        for (let cc = cell.col; cc < cell.col + cell.colSpan; cc++) {
          if (cc < n) colWidths.push(percents[cc]);
        }
        const widthPct = colWidths.length ? colWidths.reduce((a, b) => a + b, 0) : 0;
        const rowspan = cell.rowSpan > 1 ? ` rowspan="${cell.rowSpan}"` : '';
        const colspan = cell.colSpan > 1 ? ` colspan="${cell.colSpan}"` : '';
        const style = ` style="width:${widthPct.toFixed(1)}%"`;
        const field = fieldMap.get(cell.id);
        const isField = !!field;
        const isSelected = cell.id === selectedId;
        const st = field?.status ?? 'auto';
        const cls = `doc-cell${isField ? ' field-hit' : ''}${isSelected ? ' selected' : ''}${isField ? ` st-${st}` : ''}`;

        let content = escapeHtml(cell.text);
        if (isField && field.value) {
          if (field.valueType === 'text' && field.value.text) {
            content = `<span class="filled">${escapeHtml(field.value.text)}</span>`;
          } else if (field.valueType === 'check' && field.value.checked) {
            content = content.replace(/□/g, '■');
          } else if (field.valueType === 'date' && field.value.date) {
            content = `<span class="filled">${field.value.date}</span>`;
          }
        }

        cells.push(`<td class="${cls}" data-field="${cell.id}" style="width:${widthPct.toFixed(1)}%"${rowspan}${colspan}>${content}</td>`);
      } else {
        cells.push(`<td class="doc-cell-empty" style="width:${percents[c].toFixed(1)}%"></td>`);
      }
    }
    rows.push(`<tr>${cells.join('')}</tr>`);
  }

  return `<table class="doc-table">${colgroup}<tbody>${rows.join('')}</tbody></table>`;
}
```

### 2-3. 문단 렌더링
```ts
function renderParagraph(p: DocParagraph, fieldMap: Map<string, FormField>, selectedId: string | null): string {
  if (p.inCell) return ''; // 셀 안 문단은 셀 렌더링에서 처리

  const parts = [];
  for (const item of p.items) {
    if (item.t === 'text') {
      parts.push(renderTextWithFields(item.text, fieldMap, selectedId, p.id));
    } else if (item.t === 'pic') {
      parts.push('<span class="pic-placeholder">[이미지]</span>');
    } else if (item.t === 'table') {
      parts.push(renderTable(item.table, fieldMap, selectedId));
    }
  }

  const hasField = Array.from(fieldMap.values()).some(f => f.target.id === p.id && !f.excluded);
  const cls = hasField && p.id === selectedId ? 'doc-para has-field selected' :
               hasField ? 'doc-para has-field' : 'doc-para';

  return `<p class="${cls}" data-field="${p.id}">${parts.join('')}</p>`;
}
```

### 2-4. 글자 안 칸 위치 표시 (폼필드)
문단 텍스트에서 칸 위치(날짜, 라벨 뒤 빈칸 등)를 찾아 표시. 명세서 4-4의 `locateAfterLabel`, `locateDate` 함수 활용.

```ts
function renderTextWithFields(text: string, fieldMap: Map<string, FormField>, selectedId: string | null, paraId: string): string {
  // 문단에 해당하는 폼필드 찾기 (excluded 제외)
  const fields = Array.from(fieldMap.values()).filter(f => f.target.id === paraId && !f.excluded);

  if (fields.length === 0) {
    return escapeHtml(text);
  }

  // 각 필드의 범위 계산
  const ranges = fields.map(f => {
    if (f.target.kind === 'cell-after-label' && f.target.labelText) {
      const range = locateAfterLabel(text, f.target.labelText);
      return range ? { field: f, start: range[0], end: range[1] } : null;
    }
    if (f.target.kind === 'paragraph-after-label' && f.target.labelText) {
      const range = locateAfterLabel(text, f.target.labelText);
      return range ? { field: f, start: range[0], end: range[1] } : null;
    }
    return null;
  }).filter(Boolean) as { field: FormField; start: number; end: number }[];

  // 겹치는 범위 제거
  const nonOverlapping = [];
  for (const r of ranges) {
    const overlap = nonOverlapping.some(ex => r.start < ex.end && ex.start < r.end);
    if (!overlap) nonOverlapping.push(r);
  }

  // 시작 위치 순 정렬
  nonOverlapping.sort((a, b) => a.start - b.start);

  // 텍스트 조각화
  if (nonOverlapping.length === 0) {
    return escapeHtml(text);
  }

  const parts = [];
  let lastEnd = 0;
  for (const r of nonOverlapping) {
    if (r.start > lastEnd) {
      parts.push(escapeHtml(text.slice(lastEnd, r.start)));
    }
    const field = r.field;
    const inner = field.value?.text ? `<span class="filled">${escapeHtml(field.value.text)}</span>` :
                  field.value?.checked ? '■' :
                  `<span class="need-input">[${field.name}]</span>`;
    parts.push(`<span class="field-hit${field.id === selectedId ? ' selected' : ''} st-${field.status} data-field="${field.id}">${inner}</span>`);
    lastEnd = r.end;
  }
  if (lastEnd < text.length) {
    parts.push(escapeHtml(text.slice(lastEnd)));
  }

  return parts.join('');
}
```

## 3. CSS (최소한으로)

```css
.viewer {
  min-height: 0;
  background: #F2F4F6;
  padding: 32px 24px 80px;
}

.paper {
  max-width: 640px;
  margin: 0 auto;
  background: #fff;
  border-radius: 6px;
  box-shadow: 0 1px 3px rgba(0,23,51,.06), 0 12px 32px rgba(0,23,51,.08);
  padding: 44px 40px;
  font-size: 13px;
  line-height: 1.6;
}

.doc-section {
  margin-bottom: 8px;
}

.doc-para {
  margin: 8px 0;
  color: #1f2937;
  white-space: pre-wrap;
}

.doc-para.has-field {
  /* 폼필드가 있는 문단은 살짝 표시 */
}

.doc-para.selected {
  /* 선택된 문단은 강조 */
}

.doc-table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  margin: 4px 0;
}

.doc-table col {
  /* width는 inline style로 */
}

.doc-table td {
  border: 1px solid #D9DEE4;
  padding: 6px 8px;
  vertical-align: middle;
  position: relative;
  font-size: 13px;
  background: #fff;
  transition: background-color 120ms ease-out, box-shadow 120ms;
}

.doc-table td.label {
  background: #f9fafb;
  font-weight: 500;
}

.doc-table td.cell-plain:hover {
  outline: 1.5px dashed #b0b8c1;
  outline-offset: -3px;
  cursor: pointer;
}

.field-hit {
  cursor: pointer;
  transition: background-color 120ms ease-out, box-shadow 120ms;
  border-radius: 6px;
  padding: 0 3px;
  display: inline-block;
}

.field-hit.st-needs {
  background: #FFF6E5;
  box-shadow: inset 0 -2px 0 #FF9F0A;
}

.field-hit.st-manual {
  background: #FFEFF0;
  box-shadow: inset 0 -2px 0 #F04452;
}

.field-hit.st-auto,
.field-hit.st-done {
  background: #fff;
}

.field-hit:hover {
  box-shadow: inset 0 0 0 1.5px #3182F6;
}

.field-hit.selected {
  background: #E8F3FF !important;
  box-shadow: inset 0 0 0 2px #3182F6, 0 0 0 3px rgba(49,130,246,.18);
  z-index: 1;
}

.field-hit .filled {
  color: #1B64DA;
  font-weight: 600;
}

.need-input {
  color: #D22030;
  font-size: 12px;
  font-weight: 500;
}

.doc-cell-empty {
  border: 1px solid #D9DEE4;
  padding: 6px 8px;
  background: #fff;
}

.pic-placeholder {
  display: inline-block;
  font-size: 11px;
  color: #6b7684;
  border: 1px dashed #d1d6db;
  border-radius: 6px;
  padding: 2px 6px;
}

.viewer-empty {
  text-align: center;
  color: #6b7684;
  padding-top: 120px;
  font-size: 14px;
}
```

## 4. 상호작용

### 4-1. 셀 클릭 → 칸 선택
- `data-field`가 있는 요소 클릭 → `selectField(fieldId)` 호출
- 선택된 칸은 `.selected` 클래스 + 파란 배경/테두리
- 오른쪽 FieldPanel에서 해당 칸으로 스크롤/포커스

### 4-2. 셀 아닌 곳 클릭 → 팝오버로 칸 추가
- 라벨 셀, 빈 셀(`doc-cell-empty`) 클릭 → 팝오버 표시
- 팝오버: 칸 이름 입력, 타입 선택(텍스트/이미지/체크/날짜), "칸으로 추가" 버튼
- 칸 추가 시 `addField(fileId, cellId, name, type)` 호출 → `fields`에 추가 → 다시 렌더링

### 4-3. 선택된 칸으로 스크롤
```ts
useEffect(() => {
  if (!selectedFieldId) return;
  const el = document.querySelector(`[data-field="${selectedFieldId}"]`);
  if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}, [selectedFieldId]);
```

## 5. 컴포넌트 구조

```tsx
// DocumentViewer.tsx
export default function DocumentViewer() {
  const { files, activeFileId, fields, selectedFieldId, setSelectedFieldId, addField } = useWorkspace();
  const activeFile = files.find(f => f.id === activeFileId);
  const doc = activeFile?.doc as ParsedDoc | undefined;

  const fieldMap = useMemo(() => {
    const m = new Map<string, FormField>();
    fields.forEach(f => m.set(f.id, f));
    return m;
  }, [fields]);

  const html = doc && Object.keys(doc.cells).length > 0
    ? renderDoc(doc, fieldMap, selectedFieldId)
    : null;

  return (
    <div className={styles.viewer}>
      <div className={styles.paper}>
        {!doc || Object.keys(doc.cells).length === 0 ? (
          <div className={styles['viewer-empty']}>왼쪽에서 파일을 골라 주세요.</div>
        ) : html ? (
          <div
            className={styles['doc-section']}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ) : null}
      </div>
    </div>
  );
}
```

## 6. 하지 말 것
- 원본과 100% 똑같이 그리려 하지 말 것 (목표가 아님)
- 글꼴·글자 크기·셀 배경색·선 색깔 원본에서 가져와 그리지 말 것
- 복잡한 레이아웃 재현보다 구조 파악 + 상호작용에 집중
- border로 상태 표시하지 말 것 (inset box-shadow로 아래 줄만)
- 값 든 파일 서버로 보내는 코드 만들지 말 것
