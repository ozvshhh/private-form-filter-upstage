import { readFileSync } from 'fs';
import { parseForm } from './app/lib/document.ts';
import { aiInput } from './app/lib/fields/extract.ts';
import { postJson } from './app/lib/client/api.ts';

const buf = readFileSync('./data/test/set1/02_프로그램지원신청서_SUMTECH.hwpx');
const doc = await parseForm('hwpx', buf);
const input = aiInput(doc);

console.log('셀 개수:', input.length);
console.log('첫 10개 셀:');
input.slice(0, 10).forEach(c => console.log(`  ${c.id}: ${c.text.replace(/\n/g, ' / ').slice(0, 50)}`));

const result = await postJson('/api/ai/extract-fields', { cells: input }, 20000);
console.log('\nAPI 응답 필드 개수:', result.fields.length);
console.log('\nlabelCellId 있는 필드:');
result.fields.filter(f => f.labelCellId).forEach(f => {
  console.log(`  name=${f.name}, targetId=${f.targetId}, labelCellId=${f.labelCellId}`);
});

console.log('\nlabelCellId 없는 필드 (처음 5개):');
result.fields.filter(f => !f.labelCellId).slice(0, 5).forEach(f => {
  console.log(`  name=${f.name}, targetId=${f.targetId}, targetKind=${f.targetKind}`);
});
