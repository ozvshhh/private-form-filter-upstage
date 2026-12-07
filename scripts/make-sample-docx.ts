// 시험용 빈 DOCX 양식을 만든다 (실제 Word/한글에서 저장한 파일이 생기면 그걸로 바꾼다).
// 사용: npx tsx scripts/make-sample-docx.ts
import { writeFileSync, mkdirSync } from 'fs';
import path from 'path';
import { AlignmentType, Document, Packer, Paragraph, Table, TableCell, TableRow, TextRun, VerticalMergeType, WidthType } from 'docx';

const W = [1400, 1800, 2200, 1600, 2200]; // dxa
const p = (text: string, opts: { bold?: boolean; center?: boolean } = {}) =>
  new Paragraph({
    alignment: opts.center ? AlignmentType.CENTER : undefined,
    children: text.split('\n').map((t, i) => new TextRun({ text: t, bold: opts.bold, size: 20, break: i > 0 ? 1 : undefined })),
  });
const cell = (text: string, span = 1, vMerge?: 'restart' | 'continue', width?: number) =>
  new TableCell({
    children: [p(text)],
    columnSpan: span > 1 ? span : undefined,
    verticalMerge: vMerge === 'restart' ? VerticalMergeType.RESTART : vMerge === 'continue' ? VerticalMergeType.CONTINUE : undefined,
    width: width ? { size: width, type: WidthType.DXA } : undefined,
  });

const table = new Table({
  columnWidths: W,
  rows: [
    new TableRow({ children: [new TableCell({ children: [p('SW중심대학 프로그램 지원 신청서', { bold: true, center: true })], columnSpan: 5 })] }),
    new TableRow({ children: [cell('신청자', 1, 'restart'), cell('성 명'), cell(''), cell('소 속(학과)'), cell('')] }),
    new TableRow({ children: [cell('', 1, 'continue'), cell('학 번'), cell(''), cell('학 년'), cell('')] }),
    new TableRow({ children: [cell('', 1, 'continue'), cell('휴대전화번호'), cell(''), cell('이메일'), cell('')] }),
    new TableRow({ children: [cell('대회\n개요', 1, 'restart'), cell('대회명'), cell('', 3)] }),
    new TableRow({ children: [cell('', 1, 'continue'), cell('*주최·주관'), new TableCell({ children: [p('-주최: '), p('-주관: ')], columnSpan: 3 })] }),
    new TableRow({ children: [cell('', 1, 'continue'), cell('대회일자'), cell('', 3)] }),
    new TableRow({ children: [cell('개인정보 수집 동의'), cell('동의함 □   동의하지 않음 □', 4)] }),
    new TableRow({ children: [cell('신청자 서명'), cell('', 4)] }),
  ],
});

const doc = new Document({
  sections: [
    {
      children: [
        p('【서식】 프로그램 지원 신청서 (DOCX 시험용)', { bold: true }),
        table,
        p(''),
        p('                                            년       월       일', { center: true }),
        p('신청자 : '),
      ],
    },
  ],
});

const out = path.resolve(__dirname, '../data/test/07_sample_form.docx');
mkdirSync(path.dirname(out), { recursive: true });
Packer.toBuffer(doc).then((b) => {
  writeFileSync(out, b);
  console.log('저장:', out);
});
