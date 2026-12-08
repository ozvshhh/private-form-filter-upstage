// 파일 업로드·처리 파이프라인 (클라이언트)
// 경고창 확인 → 서버 업로드 → HWP 변환 → 구조 읽기 → 칸 추출 → 키 추천
import { postFile, postJson, ApiError, RATE_MSG } from './api';
import { parseForm, extractFormat } from '../document';
import { aiInput } from '../fields/extract';
import { embeddingSims, nameSims } from './embeddings';
import { supplementFields, normalizeFields, fallbackExtract } from '../fields/extract';
import { decide } from '../match/recommend';
import type { WorkFile, FormField, ProfileItem, ParsedDoc } from '../types';

// ── 업로드 단위 (WorkspaceProvider의 FileUpload과 동일) ──────
export interface FileUpload {
  file: File;
  format: 'hwp' | 'hwpx' | 'docx' | 'pdf';
  warned: boolean;
}

const CONVERT_TIMEOUT = 30_000;
const EXTRACT_TIMEOUT = 20_000;
const EMBED_TIMEOUT = 10_000;

// ── 1단계: 서버 업로드 + HWP 변환 ──────────────────────────
export async function uploadAndConvert(file: File, format: string): Promise<ArrayBuffer> {
  try {
    if (format === 'hwp') {
      return await postFile('/api/hwp/convert', file, file.name, CONVERT_TIMEOUT);
    }
    // HWPX/DOCX/PDF: 직접 ArrayBuffer로 읽기 (서버 처리 불필요)
    // 실제로는 File을 직접 읽어야 함 — 서버 호출은 HWP 변환용
    const buf = await file.arrayBuffer();
    return buf;
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.kind === 'rate') throw new Error(RATE_MSG);
      throw new Error(e.message || '서버 오류가 발생했어요.');
    }
    throw e;
  }
}

// ── 2단계: 브라우저에서 구조 읽기 ──────────────────────────
export async function readStructure(buf: ArrayBuffer) {
  const doc = await parseForm('hwpx', buf);
  return doc;
}

// ── 3단계: 칸 추출 (AI) ────────────────────────────────────
export async function extractFields(doc: Awaited<ReturnType<typeof parseForm>>): Promise<{ fields: FormField[]; failed: boolean }> {
  const input = aiInput(doc);
  if (input.length === 0) {
    return { fields: supplementFields(doc, normalizeFields(doc, fallbackExtract(doc))), failed: false };
  }

  try {
    const result = await postJson<{ fields: Array<{ name?: string; concept?: string; valueType?: string; targetId?: string; targetKind?: string; labelText?: string; labelCellId?: string | null }> }>(
      '/api/ai/extract-fields',
      { cells: input },
      EXTRACT_TIMEOUT,
    );
    console.log('[extract-fields] API 응답:', JSON.stringify(result.fields, null, 2));

    let fields = normalizeFields(doc, result.fields || []);
    fields = supplementFields(doc, fields);
    return { fields, failed: false };
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.kind === 'rate') throw new Error(RATE_MSG);
    }
    // AI 실패 → 기본 방식 + 실패 표시
    const fields = supplementFields(doc, normalizeFields(doc, fallbackExtract(doc)));
    return { fields, failed: true };
  }
}

// ── 4단계: 키 추천 (임베딩 + 유사도) ──────────────────────
export async function recommendKeys(
  fields: FormField[],
  profile: ProfileItem[],
): Promise<{ sims: Record<string, Record<string, number>>; matchFailed: boolean }> {
  try {
    const sims = await embeddingSims(fields, profile);
    return { sims, matchFailed: false };
  } catch (e) {
    const sims = nameSims(fields, profile);
    return { sims, matchFailed: true };
  }
}

// ── 칸 상태 적용 (decide 결과 → 필드 패치) ────────────────
export function applyFieldStatus(
  fields: FormField[],
  profile: ProfileItem[],
  sims: Record<string, Record<string, number>>,
): FormField[] {
  return fields.map((f) => {
    const row = sims[f.id] || {};
    const decision = decide(f, profile, row);
    return { ...f, status: decision.status, candidates: decision.candidates, reason: decision.reason, suggestKey: decision.suggestKey, value: decision.value, source: decision.source };
  });
}

// ── 전체 파이프라인 ─────────────────────────────────────────
export async function processFile(
  upload: FileUpload,
  onStageChange: (stage: WorkFile['stage'], error?: string) => void,
  profile: ProfileItem[],
): Promise<{ fields: FormField[]; data: ArrayBuffer; doc: ParsedDoc }> {
  try {
    // 1. 업로드 + 변환
    onStageChange('converting');
    const convertedBuf = await uploadAndConvert(upload.file, upload.format);
    if (!convertedBuf || convertedBuf.byteLength === 0) throw new Error('변환 결과가 없어요.');

    // 2. 구조 읽기
    onStageChange('reading');
    const doc = await readStructure(convertedBuf);

    // 3. 칸 추출
    onStageChange('extracting');
    const { fields: extractedFields, failed: extractFailed } = await extractFields(doc);

    if (extractedFields.length === 0) {
      throw new Error('칸을 찾지 못했어요.');
    }

    // 4. 키 추천
    onStageChange('matching');
    const { sims, matchFailed } = await recommendKeys(extractedFields, profile);

    // 상태 적용
    const fieldsWithStatus = applyFieldStatus(extractedFields, profile, sims);

    // 추출 실패 표시 추가
    if (extractFailed) {
      // TODO: AI 실패 안내 필드 추가
    }
    if (matchFailed) {
      // TODO: 키 추천 실패 안내 필드 추가
    }

    onStageChange('ready');
    return { fields: fieldsWithStatus, data: convertedBuf, doc };
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.kind === 'rate') {
        onStageChange('error', RATE_MSG);
      } else {
        onStageChange('error', e.message || '서버 오류가 발생했어요.');
      }
    } else {
      onStageChange('error', (e as Error).message || '처리 중 오류가 발생했어요.');
    }
    throw e;
  }
}
