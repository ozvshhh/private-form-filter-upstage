// POST /api/ai/extract-fields — 빈 양식 구조 텍스트 → 칸 목록 (ADR 001, 003)
import { NextRequest, NextResponse } from 'next/server';
import { jsonError, rateLimit } from '@/app/lib/server/rate-limit';
import { chat, UpstageError } from '@/app/lib/server/upstage';
import { EXTRACT_SYSTEM, buildExtractUser, parseExtractResponse } from '@/app/lib/server/extract-prompt';

export const runtime = 'nodejs';
const MAX_CELLS = 2000;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req);
  if (limited) return limited;

  let cells: { id: string; text: string }[];
  try {
    const body = await req.json();
    cells = body?.cells;
  } catch {
    return jsonError(400, 'bad_request');
  }
  if (!Array.isArray(cells) || cells.length === 0) return jsonError(400, 'bad_request');
  if (cells.length > MAX_CELLS) return jsonError(413, 'too_many_cells', `셀은 ${MAX_CELLS}개까지 보낼 수 있어요.`);
  const clean = cells
    .filter((c) => c && typeof c.id === 'string' && typeof c.text === 'string')
    .map((c) => ({ id: c.id.slice(0, 40), text: c.text.slice(0, 400) }));

  try {
    const text = await chat(
      [
        { role: 'system', content: EXTRACT_SYSTEM },
        { role: 'user', content: buildExtractUser(clean) },
      ],
      19_000,
    );
    let fields: unknown[];
    try {
      fields = parseExtractResponse(text);
    } catch {
      return jsonError(502, 'bad_ai_response');
    }
    const ids = new Set(clean.map((c) => c.id));
    // 입력에 없는 ID는 버린다
    fields = fields.filter((f) => f && typeof f === 'object' && ids.has(String((f as { targetId?: unknown }).targetId)));
    return NextResponse.json({ fields });
  } catch (e) {
    const err = e instanceof UpstageError ? e : new UpstageError('upstream');
    return jsonError(err.status, err.kind);
  }
}
