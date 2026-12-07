// POST /api/hwp/convert — 빈 HWP → HWPX (D-01). 받은 파일은 저장·로그하지 않는다.
import { NextRequest, NextResponse } from 'next/server';
import { hwpToHwpx } from 'hwp-convert';
import { jsonError, rateLimit } from '@/app/lib/server/rate-limit';

export const runtime = 'nodejs';
export const maxDuration = 60;
const MAX_FILE_SIZE = 50 * 1024 * 1024;
const TIMEOUT_MS = 30_000;
const FAIL_MSG =
  '이 HWP 파일은 변환되지 않았어요. 한글에서 \'다른 이름으로 저장\' → HWPX 형식으로 저장한 뒤 다시 올려 주세요.';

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
    const buffer = Buffer.from(await file.arrayBuffer());
    const out = await Promise.race([
      hwpToHwpx(buffer, { title: '', creator: 'private-form-filler' }),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), TIMEOUT_MS)),
    ]);
    return new NextResponse(Buffer.from(out), {
      headers: { 'Content-Type': 'application/hwp+zip', 'Cache-Control': 'no-store' },
    });
  } catch (e) {
    // 오류 종류만 남긴다
    console.error(`[hwp/convert] failed: ${(e as Error)?.message === 'timeout' ? 'timeout' : 'convert_error'}`);
    return jsonError(422, 'convert_failed', FAIL_MSG);
  }
}
