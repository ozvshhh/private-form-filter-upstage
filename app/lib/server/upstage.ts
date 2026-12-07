// Upstage 호출. API 키는 서버 환경 변수로만 (원칙 3). 요청 내용은 로그에 남기지 않는다 (ADR 001).
const BASE = process.env.UPSTAGE_API_BASE || 'https://api.upstage.ai/v1';

export class UpstageError extends Error {
  constructor(public kind: 'config' | 'timeout' | 'upstream' | 'format', public status = 502) {
    super(kind);
  }
}

function key(): string {
  const k = process.env.UPSTAGE_API_KEY;
  if (!k) throw new UpstageError('config', 503);
  return k;
}

async function post(path: string, body: unknown, timeoutMs: number): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key()}` },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      // 상태 코드만 남긴다 (요청·응답 내용은 남기지 않음)
      console.error(`[upstage] ${path} status=${res.status}`);
      throw new UpstageError('upstream', res.status === 429 ? 429 : 502);
    }
    return await res.json();
  } catch (e) {
    if (e instanceof UpstageError) throw e;
    if ((e as Error).name === 'AbortError') throw new UpstageError('timeout', 504);
    console.error(`[upstage] ${path} network error`);
    throw new UpstageError('upstream', 502);
  } finally {
    clearTimeout(timer);
  }
}

export async function chat(messages: { role: string; content: string }[], timeoutMs: number): Promise<string> {
  const model = process.env.UPSTAGE_EXTRACT_MODEL || 'solar-pro4';
  const data = (await post('/chat/completions', { model, messages, temperature: 0, max_tokens: 4096 }, timeoutMs)) as {
    choices?: { message?: { content?: string } }[];
  };
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new UpstageError('format');
  return text;
}

export async function embed(input: string[], kind: 'query' | 'passage', timeoutMs: number): Promise<{ model: string; vectors: number[][] }> {
  if (!input.length) return { model: '', vectors: [] };
  const model =
    kind === 'query'
      ? process.env.UPSTAGE_EMBED_QUERY_MODEL || 'solar-embedding-2-query'
      : process.env.UPSTAGE_EMBED_PASSAGE_MODEL || 'solar-embedding-2-passage';
  const data = (await post('/embeddings', { model, input }, timeoutMs)) as { data?: { index: number; embedding: number[] }[] };
  if (!Array.isArray(data.data) || data.data.length !== input.length) throw new UpstageError('format');
  const vectors: number[][] = new Array(input.length);
  for (const d of data.data) vectors[d.index] = d.embedding;
  return { model, vectors };
}
