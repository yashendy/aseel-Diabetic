import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { verifyBlockers } from '../js/food-verify.js';
const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

const full = () => ({ name: 'أرز', category: 'النشويات', kind: 'ingredient', source: 'usda',
  per100: { carbs_g: 28, fiber_g: 0.4, protein_g: 2.7, fat_g: 0.3, cal_kcal: 130 },
  units: [{ label: '100 جرام', grams: 100 }], allergens: [] });

test('صنف مكتمل: لا موانع', () => { assert.deepEqual(verifyBlockers(full()), []); });
test('الألياف صفر مقبولة (صفر صحيح للألبان)، أما الغائبة فمانع', () => {
  const f = full(); f.per100.fiber_g = 0; assert.deepEqual(verifyBlockers(f), []);
  f.per100.fiber_g = null; assert.match(verifyBlockers(f).join(), /الألياف/);
  delete f.per100.fiber_g; assert.match(verifyBlockers(f).join(), /الألياف/);
});
test('الصنف القديم بلا kind ولا allergens ممنوع من التوثيق', () => {
  const f = full(); delete f.kind; delete f.allergens;
  const b = verifyBlockers(f).join();
  assert.match(b, /kind/); assert.match(b, /الحساسية/);
});
test('allergens فارغة [] تعني «لا شيء» وهي مقبولة', () => { assert.deepEqual(verifyBlockers({ ...full(), allergens: [] }), []); });
test('بلا وحدات أو مصدر أو فئة أو اسم', () => {
  const f = full(); f.units = []; f.source = ''; f.category = ' '; f.name = '';
  const b = verifyBlockers(f).join();
  for (const w of ['وحدة', 'المصدر', 'الفئة', 'الاسم']) assert.match(b, new RegExp(w));
});
test('قيم نصية أو NaN ليست أرقاماً', () => {
  const f = full(); f.per100.carbs_g = '28'; f.per100.fat_g = NaN;
  assert.match(verifyBlockers(f).join(), /الكارب.*الدهون/);
});
test('null/undefined لا تكسر الدالة', () => { assert.ok(verifyBlockers(null).length > 0); assert.ok(verifyBlockers({}).length > 0); });

test('الربط: التوثيق الجماعي والمحرر يستخدمان الدالة، والخانة تُقفل', () => {
  const f = read('../js/food-items.js');
  assert.match(f, /from '\.\/food-verify\.js\?v=1'/);
  assert.match(f, /verifyIds = ready/);
  assert.match(f, /verifyIds\.slice\(i, i \+ 200\)/);
  assert.match(f, /box\.disabled = blockers\.length > 0/);
  assert.match(f, /errors\.push\('لا يمكن التوثيق: '/);
  assert.match(read('../food-items.html'), /id="verify-hint"/);
});
