import test from 'node:test';
import assert from 'node:assert/strict';
import { bandOfBlood, classifyKetone, needsAttention, formatKetone, DANGER_SIGNS } from '../js/ketone-ref.js';

test('blood bands follow ISPAD 2022 ch.13 cut-offs', () => {
  const k = v => bandOfBlood(v).key;
  assert.equal(k(0), 'normal');
  assert.equal(k(0.5), 'normal');
  assert.equal(k(0.6), 'abnormal');
  assert.equal(k(0.9), 'abnormal');
  assert.equal(k(1.0), 'elevated');
  assert.equal(k(1.4), 'elevated');
  assert.equal(k(1.5), 'high');
  assert.equal(k(2.9), 'high');
  assert.equal(k(3.0), 'urgent');
  assert.equal(k(6), 'urgent');
});
test('bad input gives null', () => {
  assert.equal(bandOfBlood(-1), null);
  assert.equal(bandOfBlood('x'), null);
  assert.equal(classifyKetone({ type: 'urine', level: 'huge' }), null);
  assert.equal(classifyKetone(null), null);
});
test('urine levels map and carry the lag warning', () => {
  assert.equal(classifyKetone({ type: 'urine', level: 'trace' }).key, 'normal');
  assert.equal(classifyKetone({ type: 'urine', level: 'small' }).key, 'abnormal');
  assert.equal(classifyKetone({ type: 'urine', level: 'large' }).key, 'high');
  assert.match(classifyKetone({ type: 'urine', level: 'large' }).advice, /البول/);
});
test('needsAttention', () => {
  assert.equal(needsAttention({ type: 'blood', value: 0.3 }), false);
  assert.equal(needsAttention({ type: 'blood', value: 0.6 }), true);
});
test('advice never contains dosing words', () => {
  for (const v of [0.2, 0.7, 1.2, 2, 3.5]) {
    const a = classifyKetone({ type: 'blood', value: v }).advice;
    assert.doesNotMatch(a, /وحدة|جرعة|U\b|%/);
  }
  assert.ok(DANGER_SIGNS.length >= 5);
});
test('format', () => {
  assert.equal(formatKetone({ type: 'blood', value: 1.25 }), 'دم: 1.3 mmol/L'.replace('1.3', (1.25).toFixed(1)));
  assert.match(formatKetone({ type: 'urine', level: 'small' }), /قليل/);
});
