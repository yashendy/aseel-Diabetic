// بوابة التوثيق: أي صنف غير موثّق في الوجبة يوقف الملء التلقائي لجرعة الأنسولين.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mealVerification } from '../js/dose-gate.js';

test('صنف غير موثّق واحد يكفي لإيقاف الملء التلقائي', () => {
  const r = mealVerification([
    { name: 'أرز مطبوخ', verified: true },
    { name: 'عصير تفاح', verified: false }
  ]);
  assert.equal(r.hasUnverified, true);
  assert.deepEqual(r.unverified, ['عصير تفاح']);
  assert.equal(r.count, 2);
});

test('صنف بلا حقل التوثيق يُعدّ غير موثّق (تقدير الذكاء الاصطناعي)', () => {
  const r = mealVerification([{ name: 'كيك منزلي', per100: { carbs_g: 50 } }]);
  assert.equal(r.hasUnverified, true);
  assert.deepEqual(r.unverified, ['كيك منزلي']);
});

test('كل الأصناف موثّقة: لا تحذير ولا إيقاف', () => {
  const r = mealVerification([{ name: 'أرز', verified: true }, { name: 'دجاج', verified: true }]);
  assert.equal(r.hasUnverified, false);
  assert.deepEqual(r.unverified, []);
});

test('وجبة فاضية أو مدخلات غير صالحة: لا تحذير', () => {
  assert.equal(mealVerification([]).hasUnverified, false);
  assert.equal(mealVerification(null).hasUnverified, false);
  assert.equal(mealVerification(undefined).hasUnverified, false);
  assert.equal(mealVerification([null, undefined]).hasUnverified, false);
  assert.equal(mealVerification([{ name: 'عصير' }, null]).hasUnverified, true);
});

test('الاسم المكرر يظهر مرة واحدة، والاسم الفاضي له بديل', () => {
  const r = mealVerification([{ name: 'عصير' }, { name: '  عصير  ' }, { verified: false }]);
  assert.deepEqual(r.unverified, ['عصير', 'صنف بدون اسم']);
  assert.equal(r.count, 3);
});
