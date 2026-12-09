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
