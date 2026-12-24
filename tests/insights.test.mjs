import test from 'node:test';
import assert from 'node:assert/strict';
import { detectClinicalPatterns, STABLE_PATTERN, PATTERNS_DISCLAIMER } from '../js/insights.js';

const LIM = { low: 70, high: 180 };
const r = (val, iso, slotKey, ins = 0) => ({ val, when: new Date(iso), slotKey, ins });
const has = (ps, frag) => ps.some(p => p.title.includes(frag));

test('بلا قراءات صالحة لا أنماط ولا أخطاء', () => {
  assert.deepEqual(detectClinicalPatterns({ readings: [] }), []);
  assert.deepEqual(detectClinicalPatterns({ readings: [{ val: null, when: new Date(), slotKey: 'FASTING' }] }), []);
  assert.deepEqual(detectClinicalPatterns({ readings: [{ val: 200, when: 'x', slotKey: 'FASTING' }] }), []);
});

test('ظاهرة الفجر: ارتفاع صباحي متكرر بلا هبوط ليلي', () => {
  const rd = [
    r(150, '2026-12-01T07:00', 'FASTING'), r(160, '2026-12-02T07:00', 'FASTING'),
    r(155, '2026-12-03T07:00', 'WAKE'), r(100, '2026-12-04T07:00', 'FASTING')
  ];
  assert.ok(has(detectClinicalPatterns({ readings: rd, limits: LIM }), 'Dawn'));
  // أقل من 3 قراءات صباحية: لا نمط
  assert.ok(!has(detectClinicalPatterns({ readings: rd.slice(0, 2), limits: LIM }), 'Dawn'));
  // وجود هبوط ليلي يلغي نمط الفجر
  const withNightLow = [...rd, r(60, '2026-12-02T02:00', 'DURING_SLEEP')];
  assert.ok(!has(detectClinicalPatterns({ readings: withNightLow, limits: LIM }), 'Dawn'));
});

test('حد الصائم يتبع الوحدة (7.2 mmol/L مقابل 130 mg/dL)', () => {
  const mk = v => [1, 2, 3].map(d => r(v, `2026-12-0${d}T07:00`, 'FASTING'));
  assert.ok(has(detectClinicalPatterns({ readings: mk(7.5), limits: { low: 3.9, high: 10 }, unit: 'mmol/L' }), 'Dawn'));
  assert.ok(!has(detectClinicalPatterns({ readings: mk(7.0), limits: { low: 3.9, high: 10 }, unit: 'mmol/L' }), 'Dawn'));
});

test('سوموجي: هبوط ليلي يتبعه ارتفاع صباحي خلال 9 ساعات', () => {
  const rd = [r(60, '2026-12-01T02:00', 'DURING_SLEEP'), r(260, '2026-12-01T07:00', 'FASTING')];
  const ps = detectClinicalPatterns({ readings: rd, limits: LIM });
  assert.ok(has(ps, 'Somogyi'));
  assert.equal(ps.find(p => p.title.includes('Somogyi')).cls, 'crit');
  const far = [r(60, '2026-12-01T02:00', 'DURING_SLEEP'), r(260, '2026-12-01T13:00', 'FASTING')];
  assert.ok(!has(detectClinicalPatterns({ readings: far, limits: LIM }), 'Somogyi'));
});

test('ترتيب المدخلات لا يغيّر النتيجة', () => {
  const rd = [r(60, '2026-12-01T02:00', 'DURING_SLEEP'), r(260, '2026-12-01T07:00', 'FASTING')];
  const a = detectClinicalPatterns({ readings: rd, limits: LIM });
  const b = detectClinicalPatterns({ readings: [...rd].reverse(), limits: LIM });
  assert.deepEqual(a, b);
});

test('معامل الكارب: ارتفاع أو هبوط متكرر بعد وجبة (3 قراءات على الأقل)', () => {
  const high = [250, 240, 100].map((v, i) => r(v, `2026-12-0${i + 1}T15:00`, 'POST_LUNCH'));
  assert.ok(has(detectClinicalPatterns({ readings: high, limits: LIM }), 'CR Inadequacy'));
  assert.ok(!has(detectClinicalPatterns({ readings: high.slice(0, 2), limits: LIM }), 'CR Inadequacy'));
  const low = [60, 120, 130, 110].map((v, i) => r(v, `2026-12-0${i + 1}T21:00`, 'POST_DINNER'));
  assert.ok(has(detectClinicalPatterns({ readings: low, limits: LIM }), 'Aggressive CR'));
});

test('معامل التصحيح: تصحيح لا يخفض السكر بعد ساعتين إلى 4.5', () => {
  const rd = [
    r(300, '2026-12-01T10:00', 'OTHER', 3), r(280, '2026-12-01T13:00', 'OTHER'),
    r(310, '2026-12-02T10:00', 'OTHER', 3), r(290, '2026-12-02T13:00', 'OTHER')
  ];
  assert.ok(has(detectClinicalPatterns({ readings: rd, limits: LIM }), 'Under-correction'));
});

test('التذبذب: CV أعلى من 36%', () => {
  const rd = [50, 300, 60, 280, 55, 290].map((v, i) => r(v, `2026-12-0${i + 1}T12:00`, 'OTHER'));
  assert.ok(has(detectClinicalPatterns({ readings: rd, limits: LIM }), 'CV'));
});

test('تكتلات دهنية من خريطة الحقن', () => {
  const rd = [r(120, '2026-12-01T12:00', 'OTHER')];
  const ps = detectClinicalPatterns({ readings: rd, limits: LIM, injectionMap: { abd_top_right: 'lump', arm_left: 'ok' } });
  const p = ps.find(x => x.title.includes('Lipohypertrophy'));
  assert.ok(p);
  assert.ok(p.desc.includes('البطن يمين علوي'));
  assert.ok(!p.desc.includes('الذراع الأيسر'));
});

test('ثوابت العرض موجودة ومكتوبة كاسترشادية', () => {
  assert.equal(STABLE_PATTERN.cls, 'good');
  assert.ok(PATTERNS_DISCLAIMER.includes('استرشادية'));
  assert.ok(PATTERNS_DISCLAIMER.includes('للطبيب'));
});
