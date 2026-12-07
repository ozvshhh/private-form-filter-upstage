// LibreOffice(headless)로 빈 DOCX → PDF (ADR 001·004).
// 요청마다 새 임시 폴더를 만들고, 성공하든 실패하든 끝나면 지운다. 파일 내용은 로그에 남기지 않는다.
import { spawn } from 'child_process';
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';

const TIMEOUT_MS = 30_000;
let running = 0;
const queue: (() => void)[] = [];

async function acquire() {
  const max = Math.max(1, parseInt(process.env.CONVERT_CONCURRENCY || '2', 10) || 2);
  if (running < max) {
    running++;
    return;
  }
  await new Promise<void>((resolve) => queue.push(resolve));
  running++;
}
function release() {
  running--;
  queue.shift()?.();
}

export async function docxToPdf(input: Buffer): Promise<Buffer> {
  await acquire();
  const dir = await mkdtemp(path.join(tmpdir(), 'pff-'));
  try {
    const src = path.join(dir, 'form.docx');
    await writeFile(src, input);
    const bin = process.env.SOFFICE_BIN || 'soffice';
    await new Promise<void>((resolve, reject) => {
      const proc = spawn(
        bin,
        [`-env:UserInstallation=file://${path.join(dir, 'profile')}`, '--headless', '--norestore', '--convert-to', 'pdf', '--outdir', dir, src],
        { stdio: 'ignore' },
      );
      const timer = setTimeout(() => {
        proc.kill('SIGKILL');
        reject(new Error('timeout'));
      }, TIMEOUT_MS);
      proc.on('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      proc.on('exit', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(`exit ${code}`));
      });
    });
    return await readFile(path.join(dir, 'form.pdf'));
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    release();
  }
}
