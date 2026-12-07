// 시험용 빈 PDF 양식(입력 필드 있음)을 만든다. 일부 필드 이름은 일부러 "Text3"처럼 뜻 없이 둔다.
// 사용: npx tsx scripts/make-sample-pdf.ts
import { readFileSync, writeFileSync } from 'fs';
import path from 'path';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb } from 'pdf-lib';

async function main() {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(readFileSync(path.resolve(__dirname, '../public/fonts/NanumGothic.ttf')), { subset: false });
  const page = pdf.addPage([595, 842]);
  const form = pdf.getForm();
  const line = rgb(0.3, 0.3, 0.3);
  page.drawText('장학금 신청서 (PDF 시험용)', { x: 200, y: 780, size: 18, font });

  const left = 60;
  const labelW = 120;
  const valueW = 355;
  const rowH = 32;
  let y = 720;
  const rows: [string, string, 'text' | 'check'][] = [
    ['성 명', 'name', 'text'],
    ['학 번', 'Text2', 'text'],
    ['소속 학과', 'Text3', 'text'],
    ['휴대전화번호', 'phone', 'text'],
    ['E-mail', 'Text5', 'text'],
    ['신청일', 'date1', 'text'],
  ];
  for (const [label, name] of rows) {
    page.drawRectangle({ x: left, y, width: labelW, height: rowH, borderColor: line, borderWidth: 0.8, color: rgb(0.95, 0.96, 0.98) });
    page.drawRectangle({ x: left + labelW, y, width: valueW, height: rowH, borderColor: line, borderWidth: 0.8 });
    page.drawText(label, { x: left + 10, y: y + 11, size: 11, font });
    const tf = form.createTextField(name);
    tf.addToPage(page, { x: left + labelW + 4, y: y + 4, width: valueW - 8, height: rowH - 8, borderWidth: 0 });
    y -= rowH;
  }
  // 동의 체크
  y -= 20;
  page.drawText('개인정보 수집·이용에 동의합니다.', { x: left, y: y + 4, size: 11, font });
  const cb = form.createCheckBox('agree');
  cb.addToPage(page, { x: left + 200, y, width: 16, height: 16 });
  // 서명 칸
  y -= 70;
  page.drawText('신청인 서명', { x: left, y: y + 24, size: 11, font });
  page.drawRectangle({ x: left + labelW, y, width: 200, height: 60, borderColor: line, borderWidth: 0.8 });
  const sig = form.createTextField('Text8');
  sig.addToPage(page, { x: left + labelW + 2, y: y + 2, width: 196, height: 56, borderWidth: 0 });

  form.updateFieldAppearances(font);
  const out = path.resolve(__dirname, '../data/test/08_sample_form.pdf');
  writeFileSync(out, await pdf.save());
  console.log('저장:', out);
}
main();
