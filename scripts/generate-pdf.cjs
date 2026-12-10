const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  // CSS와 동일한 A4 페이지 크기 + 여백
  await page.setViewportSize({ width: 1600, height: 2500 });

  const htmlPath = '/Users/dlgkdms4660/DEV/sw_ai_competition/private-form-filler/docs/PRD.html';

  // HTML 내용을 읽어서 file:// URL로 로드 (상대 경로 이미지 해결 위해)
  const fs = require('fs');
  let html = fs.readFileSync(htmlPath, 'utf-8');

  // 이미지 경로 절대 경로로 치환 (public/ 디렉토리 기준 상대 경로 -> file:// 절대 경로)
  const docsDir = '/Users/dlgkdms4660/DEV/sw_ai_competition/private-form-filler/docs/';
  const publicDir = '/Users/dlgkdms4660/DEV/sw_ai_competition/private-form-filler/public/';

  // src="screen-capture/..." → file://.../docs/screen-capture/...
  // src="architecture.svg" 등 → file://.../docs/...
  html = html.replace(/src="(screen-capture\/[^"]+)"/g, (m, p1) => {
    return `src="file://${docsDir}${p1}"`;
  });
  // docs/ 직하위 이미지 (architecture.svg, data-flow-toss.svg, privacy-example.png는 이미 제거됨)
  html = html.replace(/src="([^"]+\.(svg|png))"/g, (m, p1) => {
    if (p1.startsWith('screen-capture/')) return m; // 이미 치환됨
    // docs/ 직하위 파일
    return `src="file://${docsDir}${p1}"`;
  });

  await page.setContent(html, { waitUntil: 'networkidle' });

  // 페이지별 여백 고려한 PDF 생성
  await page.pdf({
    path: '/Users/dlgkdms4660/DEV/sw_ai_competition/private-form-filler/docs/PRD.pdf',
    format: 'A4',
    margin: {
      top: '18mm',
      bottom: '18mm',
      left: '18mm',
      right: '18mm',
    },
    printBackground: true,
    displayHeaderFooter: false,
    preferCSSPageSize: true,
  });

  await browser.close();
  console.log('PDF 생성 완료: docs/PRD.pdf');
})();
