// Run: node --test tests/csv-safe.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { csvSafe, csvCell } from '../js/csv-safe.js';
import { foodsToCSV } from '../js/food-utils.js';

test('formula starters are neutralized', () => {
  for (const s of ['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\tx', '\rx']) assert.equal(csvSafe(s), "'" + s);
});
test('plain text and numbers untouched', () => {
  assert.equal(csvSafe('hello'), 'hello');
  assert.equal(csvSafe(-5), '-5');
  assert.equal(csvSafe('12.5'), '12.5');
  assert.equal(csvSafe(null), '');
});
test('csvCell always quotes and doubles quotes', () => {
  assert.equal(csvCell('a"b'), '"a""b"');
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
});
test('foodsToCSV neutralizes a name that starts with =', () => {
  const out = foodsToCSV([{ name: '=cmd|x', category: 'c', per100: { carbs: 1 }, units: [], allergens: [], tags: [] }]);
  assert.ok(out.includes("'=cmd|x"));
  assert.ok(!/(^|\n)=cmd/.test(out));
});
