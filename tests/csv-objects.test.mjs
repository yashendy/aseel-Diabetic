import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCSVObjects } from '../js/csv-objects.js';

test('quoted field with comma stays one cell', () => {
  const r = parseCSVObjects('description,203\n"Milk, whole",3.3\n');
  assert.deepEqual(r, [{ description: 'Milk, whole', '203': '3.3' }]);
});
test('doubled quotes and CRLF', () => {
  const r = parseCSVObjects('a,b\r\n"He said ""hi""",2\r\nx,y');
  assert.equal(r[0].a, 'He said "hi"');
  assert.equal(r[1].b, 'y');
});
test('quoted newline, blank lines, short rows', () => {
  const r = parseCSVObjects('a,b,c\n"l1\nl2",2\n\n');
  assert.equal(r.length, 1);
  assert.equal(r[0].a, 'l1\nl2');
  assert.equal(r[0].c, '');
});
test('empty input', () => { assert.deepEqual(parseCSVObjects(''), []); });
