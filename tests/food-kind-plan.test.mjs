import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { planKinds } from '../tools/food-kind-plan.mjs';

test('لا يكتب إلا للأصناف بلا kind، ولا يمس القائم', () => {
  const p = planKinds([{ id: 'a', name: 'أرز' }, { id: 'b', name: 'x', kind: 'recipe' }, { id: 'c', name: 'y', kind: 'food' }]);
  assert.deepEqual(p, [{ id: 'a', name: 'أرز', kind: 'food' }]);
});
test('الوصفة (حقل recipe كائن) تُصنَّف recipe، وغيرها food', () => {
  const p = planKinds([{ id: 'r', name: 'م', recipe: { ingredients: [] } }, { id: 'f', name: 'ف', recipe: null }]);
  assert.deepEqual(p.map((x) => x.kind), ['recipe', 'food']);
});
test('السكربت: تجربة جافة افتراضياً، وكتابة kind وحده بقناع واحد', () => {
  const s = fs.readFileSync(new URL('../tools/food-kind.mjs', import.meta.url), 'utf8');
  assert.match(s, /includes\('--apply'\)/);
  assert.match(s, /if \(!apply\) \{[^}]*process\.exit\(0\)/);
  assert.equal((s.match(/updateMask\.fieldPaths=/g) || []).length, 1);
  assert.match(s, /updateMask\.fieldPaths=kind&currentDocument\.exists=true/);
  assert.doesNotMatch(s, /updatedAt|verified|per100|image/);
});
