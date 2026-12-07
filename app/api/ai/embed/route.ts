// POST /api/ai/embed — 칸 이름(query)·프로필 키(passage) → 임베딩 (ADR 001, 003)
// 프로필 값은 받지 않는다. 문자열만 받는다.
import { NextRequest, NextResponse } from 'next/server';
import { jsonError, rateLimit } from '@/app/lib/server/rate-limit';
import { embed, UpstageError } from '@/app/lib/server/upstage';

export const runtime = 'nodejs';
const MAX_STRINGS = 200;
const MAX_LEN = 100;

function strings(v: unknown): string[] | null {
  if (v === undefined) return [];
  if (!Array.isArray(v) || !v.every((s) => typeof s === 'string')) return null;
  return v.map((s) => s.slice(0, MAX_LEN));
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req);
  if (limited) return limited;
  let queries: string[] | null;
  let passages: string[] | null;
  try {
    const body = await req.json();
    queries = strings(body?.queries);
    passages = strings(body?.passages);
  } catch {
    return jsonError(400, 'bad_request');
  }
  if (!queries || !passages) return jsonError(400, 'bad_request');
  if (queries.length + passages.length === 0) return NextResponse.json({ queries: [], passages: [] });
  if (queries.length + passages.length > MAX_STRINGS) return jsonError(413, 'too_many_strings', `문자열은 ${MAX_STRINGS}개까지 보낼 수 있어요.`);

  try {
    const [q, p] = await Promise.all([embed(queries, 'query', 9_000), embed(passages, 'passage', 9_000)]);
    return NextResponse.json({ queryModel: q.model, passageModel: p.model, queries: q.vectors, passages: p.vectors });
  } catch (e) {
    const err = e instanceof UpstageError ? e : new UpstageError('upstream');
    return jsonError(err.status, err.kind);
  }
}
