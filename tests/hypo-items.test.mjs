import test from 'node:test';
import assert from 'node:assert/strict';
import { hypoItems, HYPO_TAG } from '../js/food-utils.js';

test('hypoItems keeps only active tagged foods with carbs, with grams for 15 g', () => {
  const foods = [
    { id: 'a', name: 'عصير تفاح', tags: [HYPO_TAG], per100: { carbs_g: 11.3 } },
    { id: 'b', name: 'سكر', tags: [HYPO_TAG, '#x'], per100: { carbs_g: 100 }, isActive: true },
    { id: 'c', name: 'مؤرشف', tags: [HYPO_TAG], per100: { carbs_g: 50 }, isActive: false },
    { id: 'd', name: 'بدون وسم', tags: ['#عصير'], per100: { carbs_g: 12 } },
    { id: 'e', name: 'بدون كارب', tags: [HYPO_TAG], per100: { carbs_g: 0 } },
    { id: 'f', name: 'بدون tags', per100: { carbs_g: 10 } },
  ];
  const r = hypoItems(foods);
  assert.deepEqual(r.map(x => x.id).sort(), ['a', 'b']);
  assert.equal(r.find(x => x.id === 'a').grams, 133);
  assert.equal(r.find(x => x.id === 'b').grams, 15);
  assert.deepEqual(hypoItems(null), []);
});

import { pieceText, countUnit } from '../js/food-utils.js';
test('pieceText uses natural count units', () => {
  const tabs = { units: [{ label: '100 جرام', grams: 100 }, { label: '3 أقراص', grams: 17.25 }] };
  assert.deepEqual(countUnit(tabs), { noun: 'قرص', gramsPer: 5.75, volume: false });
  assert.equal(pieceText(tabs, 16.48), '≈ 2.9 قرص (~3)');
  const gel = { units: [{ label: '100 جرام', grams: 100 }, { label: 'أنبوب 25 جم', grams: 25 }] };
  assert.equal(pieceText(gel, 37.5), '≈ 1.5 أنبوب');
  const dates = { units: [{ label: '100 جرام', grams: 100 }, { label: '3 حبات', grams: 21 }, { label: 'تمرة (USDA)', grams: 7.1 }] };
  assert.equal(pieceText(dates, 20), '≈ 2.9 حبة (~3)');
  const juice = { units: [{ label: '100 جرام/مل', grams: 100 }, { label: 'علبة 250 مل', grams: 250 }] };
  assert.equal(pieceText(juice, 125), '≈ 0.5 علبة (250 مل)');
  assert.equal(pieceText(juice, 145), '≈ 0.6 علبة (250 مل) (~0.5)');
  const cup = { units: [{ label: '100 مل', grams: 100 }, { label: 'كوب', grams: 240 }] };
  assert.equal(pieceText(cup, 133), '≈ 0.6 كوب (240 مل) (~0.5)');
  const honey = { units: [{ label: '100 جرام', grams: 100 }, { label: 'ملعقة كبيرة', grams: 21 }] };
  assert.deepEqual(countUnit(honey), { noun: 'ملعقة كبيرة', gramsPer: 21, volume: false, gramsAnnot: true });
  assert.equal(pieceText(honey, 18.3), '≈ 0.9 ملعقة كبيرة (21 جم) (~1)');
  const tsp = { units: [{ label: 'ملعقة صغيرة', grams: 7 }] };
  assert.equal(pieceText(tsp, 18), '≈ 2.6 ملعقة صغيرة (7 جم) (~2.5)');
  assert.equal(pieceText({}, 10), null);
});
