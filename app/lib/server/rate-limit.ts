// IP당 분당 호출 제한 (D-29). 서버 한 대(ADR 004)라 메모리에 둔다.
import { NextRequest, NextResponse } from 'next/server';

const WINDOW_MS = 60_000;
const hits = new Map<string, number[]>();
let lastSweep = Date.now();

export function clientIp(req: NextRequest): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return req.headers.get('x-real-ip') || 'local';
}

/** 제한을 넘으면 429 응답을, 아니면 null을 돌려준다 */
export function rateLimit(req: NextRequest): NextResponse | null {
  const limit = parseInt(process.env.RATE_LIMIT_PER_MINUTE || '20', 10) || 20;
  const now = Date.now();
  if (now - lastSweep > WINDOW_MS) {
    for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > WINDOW_MS) hits.delete(k);
    lastSweep = now;
  }
  const ip = clientIp(req);
  const list = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= limit) {
    const retry = Math.max(1, Math.ceil((WINDOW_MS - (now - list[0])) / 1000));
    hits.set(ip, list);
    return NextResponse.json(
      { error: 'rate_limited', message: '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.' },
      { status: 429, headers: { 'Retry-After': String(retry) } },
    );
  }
  list.push(now);
  hits.set(ip, list);
  return null;
}

export function jsonError(status: number, error: string, message?: string) {
  return NextResponse.json({ error, message }, { status });
}
