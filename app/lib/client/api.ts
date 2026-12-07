// 브라우저 → 우리 서버 API 호출. 시간 제한과 오류 종류를 통일한다.
export const RATE_MSG = '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.';

export class ApiError extends Error {
  constructor(public kind: 'rate' | 'timeout' | 'server' | 'network', message?: string) {
    super(message || kind);
  }
}

async function request(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (res.status === 429) throw new ApiError('rate', RATE_MSG);
    if (!res.ok) {
      let msg: string | undefined;
      try {
        msg = (await res.json())?.message;
      } catch {
        /* 무시 */
      }
      throw new ApiError('server', msg);
    }
    return res;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if ((e as Error).name === 'AbortError') throw new ApiError('timeout');
    throw new ApiError('network');
  } finally {
    clearTimeout(timer);
  }
}

export async function postJson<T>(url: string, body: unknown, timeoutMs: number): Promise<T> {
  const res = await request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, timeoutMs);
  return (await res.json()) as T;
}

export async function postFile(url: string, file: Blob, name: string, timeoutMs: number): Promise<ArrayBuffer> {
  const fd = new FormData();
  fd.append('file', file, name);
  const res = await request(url, { method: 'POST', body: fd }, timeoutMs);
  return res.arrayBuffer();
}
