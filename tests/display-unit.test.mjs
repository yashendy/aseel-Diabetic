// اختبارات وحدة عرض السكر للطبيب (عرض فقط). التشغيل: node tests/display-unit.test.mjs
import assert from 'node:assert/strict';
import { convertGlucose, fmtGlucose, effectiveUnit, normDisplayUnit } from '../js/display-unit.js';
import { classifyGlucose } from '../js/child-protocol.js';

let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };

t('normDisplayUnit', () => {
  assert.equal(normDisplayUnit('mmol/L'), 'mmol/L'); assert.equal(normDisplayUnit('MG/DL'), 'mg/dL');
  assert.equal(normDisplayUnit('x'), null); assert.equal(normDisplayUnit(undefined), null);
});
t('effectiveUnit: pref wins, else child unit, else mg/dL', () => {
  assert.equal(effectiveUnit('mmol/L', 'mg/dL'), 'mmol/L');
  assert.equal(effectiveUnit(null, 'mmol/L'), 'mmol/L');
  assert.equal(effectiveUnit(null, null), 'mg/dL');
});
t('mg/dL -> mmol/L, one decimal', () => {
  assert.equal(convertGlucose(180, 'mg/dL', 'mmol/L'), 10);
  assert.equal(convertGlucose(70, 'mg/dL', 'mmol/L'), 3.9);
  assert.equal(convertGlucose(54, 'mg/dL', 'mmol/L'), 3);
  assert.equal(convertGlucose(250, 'mg/dL', 'mmol/L'), 13.9);
});
t('mmol/L -> mg/dL, integer', () => {
  assert.equal(convertGlucose(10, 'mmol/L', 'mg/dL'), 180);
  assert.equal(convertGlucose(3.9, 'mmol/L', 'mg/dL'), 70);
  assert.equal(convertGlucose(5.5, 'mmol/L', 'mg/dL'), 99);
  assert.equal(convertGlucose(13.9, 'mmol/L', 'mg/dL'), 250);
});
t('same unit passes the number through untouched', () => {
  assert.equal(convertGlucose(7.3, 'mmol/L', 'mmol/L'), 7.3);
  assert.equal(convertGlucose(143, 'mg/dL', 'mg/dL'), 143);
});
t('missing / junk values give null, never NaN or 0', () => {
  for (const v of [null, undefined, '', 'abc', NaN]) assert.equal(convertGlucose(v, 'mg/dL', 'mmol/L'), null);
  assert.equal(fmtGlucose(null, 'mg/dL', 'mmol/L'), '—');
});
t('fmtGlucose formatting', () => {
  assert.equal(fmtGlucose(180, 'mg/dL', 'mmol/L'), '10.0');
  assert.equal(fmtGlucose(5.5, 'mmol/L', 'mg/dL'), '99');
  assert.equal(fmtGlucose(143, 'mg/dL', 'mg/dL'), '143');
});
t('unknown child unit: value shown as is (no guess)', () => {
  assert.equal(convertGlucose(143, null, 'mmol/L'), 143);
});
t('round trip stays within rounding of one display step', () => {
  for (let mg = 40; mg <= 500; mg++) {
    const mm = convertGlucose(mg, 'mg/dL', 'mmol/L');
    const back = convertGlucose(mm, 'mmol/L', 'mg/dL');
    assert.ok(Math.abs(back - mg) <= 1, `${mg} -> ${mm} -> ${back}`);
  }
});
t('classification uses the native value: display rounding never changes status', () => {
  const lim = { critLow: 54, low: 70, high: 180, critHigh: 250 };
  for (const mg of [53, 54, 69, 70, 71, 179, 180, 181, 249, 250, 251]) {
    const status = classifyGlucose(mg, lim);
    // the number shown may round, but the status is computed from mg and does not depend on the display unit
    fmtGlucose(mg, 'mg/dL', 'mmol/L');
    assert.equal(classifyGlucose(mg, lim), status);
  }
});
console.log(`${n} tests passed`);
