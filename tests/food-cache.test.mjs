import test from 'node:test';
import assert from 'node:assert/strict';
import { plain, secondsOf, maxSeconds, mergeFoods, needsFullRefresh, FULL_REFRESH_MS } from '../js/food-cache.js';
import { isValidBarcode, normalizeBarcode, lookupOpenFoodFacts } from '../js/barcode.js';

test('plain converts timestamps and keeps the rest', () => {
  const ts = { seconds: 10, nanoseconds: 5, toMillis() { return 10000; } };
  assert.deepEqual(plain({ a: ts, b: [ts], c: 'x', d: null }), { a: { seconds: 10, nanoseconds: 5 }, b: [{ seconds: 10, nanoseconds: 5 }], c: 'x', d: null });
});
test('secondsOf / maxSeconds', () => {
  assert.equal(secondsOf({ updatedAt: { seconds: 5 }, createdAt: { seconds: 9 } }), 5);
  assert.equal(secondsOf({ createdAt: { seconds: 9 } }), 9);
  assert.equal(secondsOf({}), 0);
  assert.equal(maxSeconds([{ updatedAt: { seconds: 3 } }, { updatedAt: { seconds: 8 } }, {}]), 8);
});
test('mergeFoods: delta wins, others kept, new added', () => {
  const m = mergeFoods([{ id: 'a', n: 1 }, { id: 'b', n: 1 }], [{ id: 'b', n: 2 }, { id: 'c', n: 1 }]);
  assert.deepEqual(m.sort((x, y) => x.id.localeCompare(y.id)), [{ id: 'a', n: 1 }, { id: 'b', n: 2 }, { id: 'c', n: 1 }]);
});
test('needsFullRefresh', () => {
  assert.equal(needsFullRefresh(null), true);
  assert.equal(needsFullRefresh({ lastFullAt: 1000, count: 0 }, 2000), true);
  assert.equal(needsFullRefresh({ lastFullAt: 1000, count: 5 }, 2000), false);
  assert.equal(needsFullRefresh({ lastFullAt: 1000, count: 5 }, 1000 + FULL_REFRESH_MS + 1), true);
});
test('barcode check digits', () => {
  assert.equal(isValidBarcode('3017620422003'), true);   // EAN-13 (Nutella)
  assert.equal(isValidBarcode('3017620422004'), false);
  assert.equal(isValidBarcode('96385074'), true);        // EAN-8
  assert.equal(isValidBarcode('036000291452'), true);    // UPC-A
  assert.equal(isValidBarcode('123'), false);
  assert.equal(normalizeBarcode(' 301-762 0422003 '), '3017620422003');
});
test('openfoodfacts lookup: only the barcode is sent; handles missing carbs', async () => {
  let seen = '';
  const f = async url => { seen = url; return { ok: true, json: async () => ({ status: 1, product: { product_name: 'X', nutriments: {} } }) }; };
  const r = await lookupOpenFoodFacts('3017620422003', f);
  assert.equal(r.name, 'X'); assert.equal(r.carbs100g, null);
  assert.match(seen, /product\/3017620422003\.json\?fields=product_name,brands,nutriments$/);
  assert.equal(await lookupOpenFoodFacts('1234567890123', f), null);
});
test('admin prefill regex reads the barcode from request notes', () => {
  const m = ('الباركود: 3017620422003. المصدر: Open Food Facts').match(/الباركود:\s*(\d{8,14})/);
  assert.equal(m[1], '3017620422003');
});
