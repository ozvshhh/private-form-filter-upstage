import { hwpToHwpx } from 'hwp-convert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const srcDir = path.join(__dirname, '../data/demo');
const dstDir = path.join(__dirname, '../public/demo');

const files = fs.readdirSync(srcDir).filter(f => f.endsWith('.hwp'));

async function main() {
  for (const file of files) {
    const srcPath = path.join(srcDir, file);
    const dstName = file
      .replace(/^\[SW중심대학\]\s*/, '')
      .replace(/수혜학생신청서_개별시상/, '수혜학생_신청서')
      .replace('.hwp', '.hwpx');
    const dstPath = path.join(dstDir, dstName);

    console.log(`변환: ${file} → ${dstName}`);
    const buf = fs.readFileSync(srcPath);
    const hwpxBuf = await hwpToHwpx(buf);
    fs.writeFileSync(dstPath, hwpxBuf);
    console.log(`완료: ${dstPath} (${hwpxBuf.length} bytes)`);
  }
}

main().catch(err => {
  console.error('변환 실패:', err);
  process.exit(1);
});
