const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const MAX_IMG_WIDTH = 1200;
const JPEG_QUALITY = 96;
const htmlPath = '/Users/dlgkdms4660/DEV/sw_ai_competition/private-form-filler/docs/PRD.html';
const docsDir = '/Users/dlgkdms4660/DEV/sw_ai_competition/private-form-filler/docs/';

async function imgToDataUri(src, filePath) {
  try {
    const buf = fs.readFileSync(filePath);
    const ext = path.extname(src).toLowerCase();
    if (ext === '.svg') {
      return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(buf.toString('utf-8'));
    }
    const meta = await sharp(buf).metadata();
    let processedBuf;
    let isJpeg = false;
    if (meta.width > MAX_IMG_WIDTH) {
      processedBuf = await sharp(buf)
        .resize(MAX_IMG_WIDTH, null, { withoutEnlargement: true, fit: 'inside' })
        .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
        .toBuffer();
      isJpeg = true;
    } else {
      processedBuf = buf;
    }
    const mimeType = isJpeg ? 'jpeg' : 'png';
    return 'data:image/' + mimeType + ';base64,' + processedBuf.toString('base64');
  } catch (e) {
    console.warn('이미지 처리 실패:', filePath, e.message);
    if (ext === '.svg') {
      return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(fs.readFileSync(filePath, 'utf-8'));
    }
    return 'data:image/png;base64,' + fs.readFileSync(filePath).toString('base64');
  }
}

function resolveFilePath(src) {
  if (src.startsWith('/')) return src.substring(1);
  return path.join(docsDir, src).replace(/\/docs\/docs\//, '/docs/');
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.setViewportSize({ width: 1600, height: 2500 });

  let html = fs.readFileSync(htmlPath, 'utf-8');

  // 1. img 태그에서 src 추출
  const srcs = [];
  const regex = /src="([^"]+\.(png|svg))"/g;
  let match;
  while ((match = regex.exec(html)) !== null) {
    srcs.push({ full: match[0], src: match[1], index: match.index });
  }
  console.log('발견된 이미지: ' + srcs.length + '개');

  // 2. 각 src에 대해 data: URI 생성
  const uriMap = new Map();
  for (const { src } of srcs) {
    if (src.startsWith('data:')) {
      uriMap.set(src, src);
    } else {
      const filePath = resolveFilePath(src);
      const uri = await imgToDataUri(src, filePath);
      uriMap.set(src, uri);
    }
  }

  // 3. HTML 치환
  for (const { full, src } of srcs) {
    html = html.replace(full, `src="${uriMap.get(src)}"`);
  }

  const browser2 = await chromium.launch({ headless: true });
  const page2 = await browser2.newPage();
  await page2.setViewportSize({ width: 1600, height: 2500 });
  await page2.setContent(html, { waitUntil: 'domcontentloaded' });
  await page2.waitForTimeout(2000);

  const imgStatus = await page2.evaluate(() => {
    const imgs = document.querySelectorAll('img');
    return Array.from(imgs).map(img => ({
      src: img.src ? img.src.substring(0, 50) + '...' : 'src 없음',
      complete: img.complete,
      naturalWidth: img.naturalWidth,
    }));
  });
  console.log('이미지 상태:');
  imgStatus.forEach((s, i) => console.log('  img[' + i + ']:', s.src, '| complete=' + s.complete, '| width=' + s.naturalWidth));

  try {
    await page2.waitForFunction(() => {
      const imgs = document.querySelectorAll('img');
      if (imgs.length === 0) return true;
      return Array.from(imgs).every(img => img.complete && img.naturalWidth > 0);
    }, { timeout: 30000 });
    console.log('모든 이미지 로딩 완료');
  } catch (err) {
    console.warn('이미지 로딩 대기 타임아웃:', err.message);
  }

  await page2.waitForTimeout(1000);

  const pdfPath = '/Users/dlgkdms4660/DEV/sw_ai_competition/private-form-filler/docs/PRD.pdf';
  await page2.pdf({
    path: pdfPath,
    format: 'A4',
    margin: { top: '18mm', bottom: '18mm', left: '18mm', right: '18mm' },
    printBackground: true,
    displayHeaderFooter: false,
    preferCSSPageSize: true,
  });

  await browser.close();
  await browser2.close();
  console.log('PDF 생성 완료:', pdfPath);
})().catch(err => console.error('치명적 오류:', err));
