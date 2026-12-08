// 형식별 읽기·채우기 입구. HWP는 서버에서 HWPX로 바꾼 뒤 HWPX로 다룬다.
import { fillHwpx, type FillImage } from './hwpx/fill';
import { parseHwpx } from './hwpx/model';
import type { FormField, ParsedDoc } from './types';

/** 파일 이름에서 형식 추출 (hwp|hwpX|docx|pdf) */
export function extractFormat(filename: string): 'hwp' | 'hwpx' | 'docx' | 'pdf' {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.hwp')) return 'hwp';
  if (lower.endsWith('.hwpx')) return 'hwpx';
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.pdf')) return 'pdf';
  return 'hwp';
}

/** 실제로 읽고 채우는 형식 (P0: HWPX만) */
export type DocKind = 'hwpx';

export function parseForm(kind: DocKind, buf: ArrayBuffer): Promise<ParsedDoc> {
  return parseHwpx(buf);
}

export async function fillForm(
  kind: DocKind,
  buf: ArrayBuffer,
  fields: FormField[],
  getImage: (id: string) => Promise<FillImage | null>,
): Promise<{ bytes: Uint8Array; ext: string; mime: string }> {
  return { bytes: await fillHwpx(buf, fields, getImage), ext: 'hwpx', mime: 'application/hwp+zip' };
}

// ── DOCX의 PDF로 받기 (브라우저 전용) ──
let fontCache: Promise<ArrayBuffer> | null = null;
export function loadPdfFont(): Promise<ArrayBuffer> {
  fontCache ||= fetch('/fonts/NanumGothic.ttf').then((r) => {
    if (!r.ok) throw new Error('font');
    return r.arrayBuffer();
  });
  fontCache.catch(() => (fontCache = null));
  return fontCache;
}

export async function loadPdfJs() {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  return pdfjs;
}
