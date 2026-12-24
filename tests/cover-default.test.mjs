import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../reports.html', import.meta.url), 'utf8');

test('الغلاف واسم الطبيب مفعّلان افتراضيًا في صفحة التقارير', () => {
  assert.match(html, /<input type="checkbox" id="withCover" checked>/);
  assert.match(html, /<input type="checkbox" id="withCoverDoc" checked>/);
  assert.doesNotMatch(html, /id="withCoverDoc"[^>]*disabled/);
});
