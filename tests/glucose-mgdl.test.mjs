// اختبارات القارئ الموحّد glucoseMgdl وشكل الكتابة glucoseFields. التشغيل: node tests/glucose-mgdl.test.mjs
import assert from 'node:assert/strict';
import { glucoseMgdl, glucoseIn, normGlucoseUnit, MGDL_PER_MMOL as K } from '../js/child-protocol.js';
import { glucoseFields, convert, toMgdl, validateGlucoseEntry } from '../js/dose-engine.js';

let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };
const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);
const therapy = (unit) => ({ unit, limits: { critical_low: 54, low: 70, high: 180, critical_high: 250 } });

t('normGlucoseUnit accepts "mmol" and "mmol/L"', () => {
  assert.equal(normGlucoseUnit('mmol'), 'mmol/L'); assert.equal(normGlucoseUnit('mmol/L'), 'mmol/L');
  assert.equal(normGlucoseUnit('mg/dL'), 'mg/dL'); assert.equal(normGlucoseUnit(''), null);
});
t('current shape: full pair, mg/dL entry', () => {
  near(glucoseMgdl({ value: 140, unit: 'mg/dL', value_mgdl: 140, value_mmol: 7.77 }), 140);
});
t('current shape: full pair, mmol entry (7.8 -> 140.54)', () => {
  near(glucoseMgdl({ value: 7.8, unit: 'mmol/L', value_mgdl: 140.54, value_mmol: 7.8 }), 140.54);
});
t('legacy: "mmol" label with full pair', () => {
  near(glucoseMgdl({ value: 6.5, unit: 'mmol', value_mgdl: 117.1, value_mmol: 6.5 }), 117.1);
});
t('legacy pairless: value+unit only (mmol/L, mmol, mg/dL)', () => {
  near(glucoseMgdl({ value: 7.8, unit: 'mmol/L' }), 7.8 * K);
  near(glucoseMgdl({ value: 7.8, unit: 'mmol' }), 7.8 * K);
  near(glucoseMgdl({ value: 140, unit: 'mg/dL' }), 140);
});
t('legacy pairless: normalizedValue only (no value) uses the child unit', () => {
  near(glucoseMgdl({ normalizedValue: 7.8 }, 'mmol/L'), 7.8 * K);
  near(glucoseMgdl({ normalizedValue: 140 }, 'mg/dL'), 140);
  assert.equal(glucoseMgdl({ normalizedValue: 7.8 }), null); // no unit anywhere: no guessing
});
t('value+unit+normalizedValue, no pair: value+unit wins over normalizedValue', () => {
  near(glucoseMgdl({ value: 7.8, unit: 'mmol/L', normalizedValue: 999 }, 'mmol/L'), 7.8 * K);
});
t('only value_mgdl or only value_mmol', () => {
  near(glucoseMgdl({ value_mgdl: 99 }), 99);
  near(glucoseMgdl({ value_mmol: 5.5 }), 5.5 * K);
});
t('mismatched pair: the half that agrees with value+unit wins', () => {
  near(glucoseMgdl({ value: 7.8, unit: 'mmol/L', value_mgdl: 140.5, value_mmol: 12.0 }), 140.5);
  near(glucoseMgdl({ value: 7.8, unit: 'mmol/L', value_mgdl: 300, value_mmol: 7.8 }), 7.8 * K);
  near(glucoseMgdl({ value: 140, unit: 'mg/dL', value_mgdl: 140, value_mmol: 3.0 }), 140);
});
t('mismatched pair without value: value_mgdl is the canonical field', () => {
  near(glucoseMgdl({ value_mgdl: 140, value_mmol: 3.0 }), 140);
});
t('unit missing: child unit is used; nothing known gives null (no magnitude guess)', () => {
  near(glucoseMgdl({ value: 7.8 }, 'mmol/L'), 7.8 * K);
  assert.equal(glucoseMgdl({ value: 7.8 }), null);
  assert.equal(glucoseMgdl({ value: 20 }), null);
});
t('garbage and empty docs give null', () => {
  for (const d of [null, undefined, {}, { value: 'x', unit: 'mg/dL' }, { value: '', unit: 'mmol/L' }, { notes: 'dose only' }]) assert.equal(glucoseMgdl(d, 'mg/dL'), null);
});
t('glucoseIn converts the canonical value', () => {
  near(glucoseIn({ value: 140, unit: 'mg/dL' }, 'mmol/L'), 140 / K);
  near(glucoseIn({ value: 7.8, unit: 'mmol' }, 'mg/dL'), 7.8 * K);
});
t('glucoseFields: stores canonical mg/dL + the entered value and unit', () => {
  const f = glucoseFields(7.8, 'mmol/L', therapy('mmol/L'));
  assert.equal(f.value, 7.8); assert.equal(f.unit, 'mmol/L');
  near(f.value_mgdl, 140.5, 0.01); near(f.value_mmol, 7.8, 0.006);
  const g = glucoseFields(140, 'mg/dL', therapy('mmol/L'));
  assert.equal(g.value, 140); assert.equal(g.unit, 'mg/dL'); assert.equal(g.value_mgdl, 140);
});
t('writer + reader round trip, entered in either unit, any child unit', () => {
  for (const cu of ['mmol/L', 'mg/dL']) for (const [v, u] of [[7.8, 'mmol/L'], [3.9, 'mmol/L'], [13.9, 'mmol/L'], [140, 'mg/dL'], [54, 'mg/dL'], [250, 'mg/dL']]) {
    const f = glucoseFields(v, u, therapy(cu));
    near(glucoseMgdl(f, cu), u === 'mmol/L' ? v * K : v, 0.06);
  }
});
t('child unit change later: old readings stay correct (reader ignores normalizedValue)', () => {
  const old = glucoseFields(7.8, 'mmol/L', therapy('mmol/L'));    // stored while the child was mmol/L
  old.normalizedValue = 7.8;                                       // stale after the child switches to mg/dL
  near(glucoseMgdl(old, 'mg/dL'), 140.5, 0.06);
});
t('convert/toMgdl accept the "mmol" label', () => {
  near(convert(7.8, 'mmol', 'mg/dL'), 7.8 * K); near(toMgdl(7.8, 'mmol'), 7.8 * K); assert.equal(convert(5, 'mg/dL', 'mg/dL'), 5);
});
t('validate: empty / missing value is refused', () => {
  for (const v of ['', '   ', null, undefined, NaN, 'abc', '7,8x']) { const r = validateGlucoseEntry(v, 'mg/dL'); assert.equal(r.ok, false, String(v)); assert.ok(r.error.length > 5); }
});
t('validate: missing or unknown unit is refused', () => {
  for (const u of ['', null, undefined, 'mg', 'x']) if (u !== 'mg') assert.equal(validateGlucoseEntry(120, u).ok, false, String(u));
  assert.equal(validateGlucoseEntry(120, 'mg/dL').ok, true);
});
t('validate: zero, negative and out-of-range values are refused', () => {
  for (const [v, u] of [[0, 'mg/dL'], [-5, 'mg/dL'], [9, 'mg/dL'], [1002, "mg/dL"], [0.3, 'mmol/L'], [56, 'mmol/L'], [700, 'mmol/L'], [5, 'mg/dL']]) {
    const r = validateGlucoseEntry(v, u); assert.equal(r.ok, false, `${v} ${u}`); assert.ok(r.error.includes(u));
  }
});
t('validate: edges and normal values pass, "mmol" is normalized', () => {
  for (const [v, u] of [[10, 'mg/dL'], [1000, 'mg/dL'], [0.6, 'mmol/L'], [55.5, 'mmol/L'], [7.8, 'mmol/L'], ['140', 'mg/dL'], [54, 'mg/dL']]) assert.equal(validateGlucoseEntry(v, u).ok, true, `${v} ${u}`);
  assert.equal(validateGlucoseEntry(6.5, 'mmol').unit, 'mmol/L');
});
t('glucoseFields is a hard stop: it throws instead of writing an empty/invalid reading', () => {
  for (const [v, u] of [['', 'mg/dL'], [null, 'mg/dL'], [120, ''], [120, undefined], [0, 'mg/dL'], [5000, 'mg/dL']]) assert.throws(() => glucoseFields(v, u, therapy('mg/dL')), /INVALID_GLUCOSE/);
  assert.equal(glucoseFields(6.5, 'mmol', therapy('mg/dL')).unit, 'mmol/L');
});
console.log(`${n} tests passed`);
