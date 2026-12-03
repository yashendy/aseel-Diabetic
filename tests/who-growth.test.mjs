// اختبارات مؤشرات النمو WHO 2007 (5-19 سنة). التشغيل: node tests/who-growth.test.mjs
// القيم المرجعية من جداول WHO الرسمية who2007_exp (cdn.who.int):
//   bmi-boys-z-who-2007-exp.xlsx, bmi-girls-z-who-2007-exp.xlsx, hfa-boys-z-who-2007-exp.xlsx, hfa-girls-z-who-2007-exp.xlsx
import assert from 'node:assert/strict';
import { whoGrowth, growthCardHTML, ageMonths, lmsZ, zToPct, growthColor } from '../js/who-growth.js';

let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };
const near = (a, b, e = 0.05) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);

// بناء ملف طفل وهمي بعمر محدد بالشهور اعتباراً من تاريخ ثابت
const NOW = new Date('2026-12-03T12:00:00Z');
const dobFor = (months) => { const d = new Date(NOW); d.setMonth(d.getMonth() - months); return d.toISOString().slice(0, 10); };
const childFor = (months, gender, weight, height) => ({ identity: { dob: dobFor(months), gender }, vitals: { weight, height } });

t('ageMonths: completed months only', () => {
  assert.equal(ageMonths('2016-12-03', new Date('2026-12-03')), 120);
  assert.equal(ageMonths('2016-12-04', new Date('2026-12-03')), 119);
});

t('BMI boys 10y (120m): table M=16.4433 -> z~0, pct~50', () => {
  const g = whoGrowth(childFor(120, 'male', 16.4433 * 1.44, 120), NOW); // bmi = w/(1.2^2)
  near(g.bmiZ, 0, 0.03); near(g.bmiPct, 50, 0.4);
});

t('BMI boys 10y: table SD2=21.4 -> z~2, pct~97.7', () => {
  const g = whoGrowth(childFor(120, 'male', 21.4 * 1.44, 120), NOW);
  near(g.bmiZ, 2, 0.03); near(g.bmiPct, 97.7, 0.3);
});

t('BMI girls 5y1m (61m): table SD3neg=11.77 -> z~-3', () => {
  const g = whoGrowth(childFor(61, 'female', 11.77, 100), NOW); // height 100cm -> bmi 11.77
  near(g.bmiZ, -3, 0.05); near(g.bmiPct, 0.1, 0.15);
});

t('Height boys 10y: table M=137.7795 -> z~0; SD2neg=125.032 -> z~-2', () => {
  const g1 = whoGrowth(childFor(120, 'male', 30, 137.7795), NOW);
  near(g1.hfaZ, 0, 0.02); near(g1.hfaPct, 50, 0.3);
  const g2 = whoGrowth(childFor(120, 'male', 30, 125.032), NOW);
  near(g2.hfaZ, -2, 0.03); near(g2.hfaPct, 2.3, 0.3);
});

t('Height girls 15y (180m): table M=161.6692 -> z~0', () => {
  const g = whoGrowth(childFor(180, 'female', 50, 161.6692), NOW);
  near(g.hfaZ, 0, 0.02);
});

t('coverage: under 5 and over 19 are out of range', () => {
  assert.equal(whoGrowth(childFor(60, 'male', 20, 110), NOW).covered, false);
  assert.equal(whoGrowth(childFor(229, 'male', 70, 178), NOW).covered, false);
  assert.equal(whoGrowth(childFor(228, 'male', 70, 178), NOW).covered, true);
});

t('missing data: no dob/weight/height -> missing list, not covered', () => {
  const g = whoGrowth({ identity: { gender: 'male' }, vitals: {} }, NOW);
  assert.deepEqual(g.missing.sort(), ['dob', 'height', 'weight']);
  assert.equal(g.covered, false);
});

t('colors: green in [-2,+1], amber to [-3,+2], red beyond; grey without z', () => {
  assert.equal(growthColor(0), '#10b981'); assert.equal(growthColor(-2), '#10b981'); assert.equal(growthColor(1), '#10b981');
  assert.equal(growthColor(-2.5), '#f59e0b'); assert.equal(growthColor(1.5), '#f59e0b');
  assert.equal(growthColor(-3.1), '#dc2626'); assert.equal(growthColor(2.1), '#dc2626');
  assert.equal(growthColor(null), '#64748b');
});

t('card HTML: numbers + percentile, colored, WHO note, no band labels', () => {
  const html = growthCardHTML(childFor(126, 'male', 32, 138), NOW);
  assert.ok(html.includes('BMI') && html.includes('المئين'));
  assert.ok(html.includes('منظمة الصحة العالمية'));
  assert.ok(!/نحافة|سمنة|تقزم|obese|thin/i.test(html));
});

t('card HTML: out-of-range age shows the coverage note', () => {
  const html = growthCardHTML(childFor(48, 'female', 16, 100), NOW);
  assert.ok(html.includes('5 إلى 19 سنة'));
});

console.log(`\n${n} tests passed`);
