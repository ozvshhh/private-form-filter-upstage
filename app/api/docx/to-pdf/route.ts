// POST /api/docx/to-pdf — 위치 표시 글자를 넣은 빈 DOCX → PDF (D-22). 값이 든 파일은 받지 않는다.
import { NextRequest, NextResponse } from 'next/server';
import { jsonError, rateLimit } from '@/app/lib/server/rate-limit';
import { docxToPdf } from '@/app/lib/server/convert';

export const runtime = 'nodejs';
export const maxDuration = 60;
const MAX_FILE_SIZE = 50 * 1024 * 1024;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req);
  if (limited) return limited;
  const len = parseInt(req.headers.get('content-length') || '0', 10);
  if (len > MAX_FILE_SIZE + 1024 * 1024) return jsonError(413, 'too_large', '파일은 50MB까지 올릴 수 있어요.');
  let file: FormDataEntryValue | null;
  try {
    file = (await req.formData()).get('file');
  } catch {
    return jsonError(400, 'bad_request');
  }
  if (!file || typeof file === 'string') return jsonError(400, 'bad_request');
  if (file.size > MAX_FILE_SIZE) return jsonError(413, 'too_large', '파일은 50MB까지 올릴 수 있어요.');
  try {
    const pdf = await docxToPdf(Buffer.from(await file.arrayBuffer()));
    return new NextResponse(new Uint8Array(pdf), { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error(`[docx/to-pdf] failed: ${(e as Error)?.message === 'timeout' ? 'timeout' : 'convert_error'}`);
    return jsonError(422, 'convert_failed', '이 파일은 PDF로 바꾸지 못했어요. 원본 양식으로 받아 주세요.');
  }
}
