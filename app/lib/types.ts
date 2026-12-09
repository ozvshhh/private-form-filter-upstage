// 데이터 모델 (ADR 002 3·4장)

// ── 프로필 ─────────────────────────────────────────
export type ProfileType = 'text' | 'image';

export interface ProfileValue {
  id: string;
  text?: string; // type === 'text'
  imageId?: string; // type === 'image' → 이미지 저장소의 키
}

export interface ProfileItem {
  key: string;
  type: ProfileType;
  values: ProfileValue[];
  updatedAt: string;
}

// ── 양식 구조 (HWPX를 읽은 결과) ──────────────────────
export interface DocText {
  t: 'text';
  text: string;
}
export interface DocPic {
  t: 'pic';
}
export interface DocTableRef {
  t: 'table';
  table: DocTable;
}
export type DocInline = DocText | DocPic | DocTableRef;

export interface DocParagraph {
  id: string; // p12
  inCell: boolean;
  items: DocInline[];
  text: string; // 이 문단의 글자 (안의 표 제외)
}

export interface DocCell {
  id: string; // t3-r1-c2
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
  width: number; // HWPUNIT
  height: number;
  paragraphs: DocParagraph[];
  text: string; // 셀 안 글자 (줄은 \n)
}

export interface DocTable {
  id: string; // t3
  rowCnt: number;
  colCnt: number;
  width: number;
  cells: DocCell[];
}

export interface ParsedDoc {
  sections: DocParagraph[][]; // 구역별 최상위 문단
  cells: Record<string, DocCell>;
  paragraphs: Record<string, DocParagraph>;
  tables: Record<string, DocTable>;
}

// ── 칸 ────────────────────────────────────────────
export type FieldValueType = 'text' | 'image' | 'check' | 'date';
export type FieldStatus = 'auto' | 'needs' | 'manual' | 'done';
export type TargetKind = 'cell' | 'cell-after-label' | 'paragraph-after-label' | 'date-pattern' | 'page';

export interface FieldTarget {
  kind: TargetKind;
  id: string; // 셀 id 또는 문단 id
  labelText?: string; // after-label 종류일 때 라벨 글자
}

export interface Candidate {
  key: string;
  similarity: number;
  valueId: string;
  text?: string;
  imageId?: string;
}

export interface FieldValue {
  text?: string;
  imageId?: string;
  imageWidth?: number; // px 단위, 미설정 시 셀 너비에 맞춤 (100%)
  imageX?: number; // 이미지 x 위치 (셀 왼쪽 위 기준 비율 0~1, 미설정 시 셀 가운데 0.5)
  imageY?: number; // 이미지 y 위치 (셀 왼쪽 위 기준 비율 0~1, 미설정 시 셀 가운데 0.5)
  checked?: boolean;
  date?: string; // YYYY-MM-DD
}

export interface FormField {
  id: string;
  name: string;
  /** 칸이 묻는 정보의 표준 이름 (AI 칸 추출이 준다. 예: 성명 → 이름) */
  concept?: string;
  valueType: FieldValueType;
  target: FieldTarget;
  /** 라벨이 별도 셀에 있는 경우 그 셀 ID (AI 추출 결과, 없으면 null) */
  labelCellId?: string | null;
  status: FieldStatus;
  candidates: Candidate[];
  /** 확인 필요일 때 사용자가 왜 골라야 하는지 */
  reason?: string;
  /** 추천된 1등 키 (직접 입력 시 이 키에 값을 더한다, D-25) */
  suggestKey?: string;
  value?: FieldValue;
  /** 값이 어떤 프로필 값에서 왔는지 */
  source?: { key: string; valueId: string };
  excluded?: boolean;
  userAdded?: boolean;
}

// ── 작업 파일 ──────────────────────────────────────
export type FileFormat = 'hwp' | 'hwpx' | 'docx' | 'pdf';
export type FileStage = 'converting' | 'reading' | 'extracting' | 'matching' | 'ready' | 'error';

export interface WorkFile {
  id: string;
  name: string;
  format: FileFormat;
  stage: FileStage;
  error?: string;
  /** 읽고 채울 원본 (HWP는 HWPX로 바꾼 것) */
  data?: ArrayBuffer;
  doc?: ParsedDoc;
  fields: FormField[];
  extractFailed?: string; // 실패 안내 문구
  matchFailed?: string;
  /** 마지막으로 받은 뒤 바뀐 것이 없으면 true */
  downloaded: boolean;
  /** PDF 양식의 입력 필드 */
  pdfForm?: import('./pdf/form').PdfFormModel;
  /** DOCX의 PDF로 받기 준비 (빈 양식 PDF + 위치 표시 좌표) */
  pdf?: PdfPrep;
  /** 업로드 시작 시각 (등록 날짜 기준 정렬용) */
  startedAt: number;
}

export interface PdfPrep {
  status: 'pending' | 'ready' | 'error';
  error?: string;
  bytes?: ArrayBuffer;
  marks?: Record<number, import('./docx/markers').MarkInfo>;
  positions?: Record<number, import('./pdf/docx-pdf').MarkPos>;
  /** 표시를 넣은 칸 (그 뒤 추가·되살린 칸이 있으면 다시 준비) */
  fieldIds: string[];
}
