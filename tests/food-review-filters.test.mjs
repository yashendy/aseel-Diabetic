import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const js = fs.readFileSync(new URL('../js/food-items.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../food-items.html', import.meta.url), 'utf8');
test('فلتر «مسبباتها لم تُراجع»: الحقل غير مصفوفة (الفارغة [] تعني روجعت)', () => {
  assert.match(html, /value="no-allergens"/);
  assert.match(js, /st === 'no-allergens' && \(arch \|\| Array\.isArray\(f\.allergens\)\)/);
});
test('فلتر «بلا وسوم»', () => {
  assert.match(html, /value="no-tags"/);
  assert.match(js, /st === 'no-tags'/);
});
