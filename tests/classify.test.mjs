// اختبارات تصنيف قراءة السكر بالحدود الرسمية (classifyGlucose في child-protocol.js)
// المرجع: ISPAD 2022 (فصلا 8 و12) وADA وإجماع CGM الدولي:
//   هبوط حرج < 54 مجم/دل (<3.0 مليمول/ل) | هبوط < 70 (<3.9) | ارتفاع > 180 (>10.0) | ارتفاع حرج > 250 (>13.9)
// القيمة على الحد بالضبط في الفئة الأخف.
// التشغيل:  node tests/classify.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// نستورد الوحدة عبر data: URL لتعمل على أي إصدار Node دون إعداد package.json
const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '..', 'js', 'child-protocol.js'), 'utf8');
const P = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
const { classifyGlucose, STANDARD_LIMITS, getProtocol } = P;

const mg = STANDARD_LIMITS['mg/dL'];     // 54 / 70 / 180 / 250
const mmol = STANDARD_LIMITS['mmol/L'];  // 3.0 / 3.9 / 10.0 / 13.9
assert.deepEqual(mg, { critical_low: 54, low: 70, high: 180, critical_high: 250 });
assert.deepEqual(mmol, { critical_low: 3.0, low: 3.9, high: 10.0, critical_high: 13.9 });

// ---- mg/dL: الحدود الرسمية ----
assert.equal(classifyGlucose(50, mg), 'critLow');
assert.equal(classifyGlucose(53.9, mg), 'critLow');
assert.equal(classifyGlucose(54, mg), 'low', '54 بالضبط = هبوط وليس هبوطاً حرجاً (<54)');
assert.equal(classifyGlucose(69, mg), 'low');
assert.equal(classifyGlucose(69.9, mg), 'low');
assert.equal(classifyGlucose(70, mg), 'ok', '70 بالضبط في النطاق (<70)');
assert.equal(classifyGlucose(100, mg), 'ok');
assert.equal(classifyGlucose(180, mg), 'ok', '180 بالضبط في النطاق (>180)');
assert.equal(classifyGlucose(181, mg), 'high');
assert.equal(classifyGlucose(250, mg), 'high', '250 بالضبط = ارتفاع وليس ارتفاعاً حرجاً (>250)');
assert.equal(classifyGlucose(250.1, mg), 'critHigh');
assert.equal(classifyGlucose(300, mg), 'critHigh');

// ---- mmol/L: الحدود الرسمية ----
assert.equal(classifyGlucose(2.9, mmol), 'critLow');
assert.equal(classifyGlucose(3.0, mmol), 'low', '3.0 بالضبط = هبوط وليس هبوطاً حرجاً');
assert.equal(classifyGlucose(3.8, mmol), 'low');
assert.equal(classifyGlucose(3.9, mmol), 'ok');
assert.equal(classifyGlucose(10.0, mmol), 'ok');
assert.equal(classifyGlucose(10.1, mmol), 'high');
assert.equal(classifyGlucose(13.9, mmol), 'high', '13.9 بالضبط = ارتفاع وليس ارتفاعاً حرجاً');
assert.equal(classifyGlucose(14.0, mmol), 'critHigh');

// ---- يقبل شكل toTherapy (critLow/critHigh) ----
const therapyShape = { critLow: 54, low: 70, high: 180, critHigh: 250 };
assert.equal(classifyGlucose(50, therapyShape), 'critLow');
assert.equal(classifyGlucose(54, therapyShape), 'low');
assert.equal(classifyGlucose(250, therapyShape), 'high');
assert.equal(classifyGlucose(251, therapyShape), 'critHigh');

// ---- حدود مخصصة لطفل تُحترم ----
const custom = { critical_low: 60, low: 80, high: 200, critical_high: 300 };
assert.equal(classifyGlucose(59, custom), 'critLow');
assert.equal(classifyGlucose(60, custom), 'low');
assert.equal(classifyGlucose(79, custom), 'low');
assert.equal(classifyGlucose(80, custom), 'ok');
assert.equal(classifyGlucose(200, custom), 'ok');
assert.equal(classifyGlucose(201, custom), 'high');
assert.equal(classifyGlucose(300, custom), 'high');
assert.equal(classifyGlucose(301, custom), 'critHigh');

// ---- حدود مخصصة عبر getProtocol (المسار الفعلي للتطبيق) ----
const childCustom = { glucoseUnit: 'mg/dL', cf: 50, cr: { breakfast: 10, lunch: 10, dinner: 10, snack: 10 }, glucose_limits: { target: 100, critical_low: 60, low: 80, high: 200, critical_high: 300 } };
const proto = getProtocol(childCustom);
assert.equal(proto.limitsCustom, true);
assert.equal(classifyGlucose(59, proto.limits), 'critLow');
assert.equal(classifyGlucose(75, proto.limits), 'low');
assert.equal(classifyGlucose(210, proto.limits), 'high');
assert.equal(classifyGlucose(305, proto.limits), 'critHigh');

// ---- ترتيب غير منطقي يرجع للقياسي (سلوك getLimits الحالي) ----
const childBad = { glucoseUnit: 'mg/dL', cf: 50, cr: { breakfast: 10, lunch: 10, dinner: 10, snack: 10 }, glucose_limits: { target: 100, critical_low: 70, low: 60, high: 180, critical_high: 250 } };
const protoBad = getProtocol(childBad);
assert.equal(protoBad.limitsCustom, false);
assert.equal(protoBad.limits.critical_low, 54);
assert.equal(classifyGlucose(55, protoBad.limits), 'low');

// ---- مدخلات غير صالحة ----
assert.equal(classifyGlucose('abc', mg), null);
assert.equal(classifyGlucose(null, mg), null);
assert.equal(classifyGlucose(100, null), null);
assert.equal(classifyGlucose(100, { low: 70 }), null);
assert.equal(classifyGlucose(Infinity, mg), null);

// ---- قيم نصية رقمية تُقبل ----
assert.equal(classifyGlucose('53', mg), 'critLow');
assert.equal(classifyGlucose('180', mg), 'ok');

console.log('اختبارات تصنيف قراءة السكر نجحت ✅');
