// بحث الباركود وUSDA نُقلا حرفيًا من food-items.js إلى food-lookups.js: نتأكد من الربط وأن شيئًا لم يتكرر أو يضع.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const items = read('../js/food-items.js');
const lookups = read('../js/food-lookups.js');
const html = read('../food-items.html');

test('الكتلتان موجودتان في الملف الجديد كدوال مُصدَّرة وغير مكررتين في food-items.js', () => {
  assert.match(lookups, /export function initBarcodeFetch\(\{ \$, setVal, ensureOption \}\) \{/);
  assert.match(lookups, /export function initUsdaLookup\(\{ \$, setVal, ensureOption \}\) \{/);
  assert.doesNotMatch(items, /initBarcodeFetch\(\) \{|initUsdaLookup\(\) \{/);
  assert.doesNotMatch(items, /lookupOpenFoodFacts|searchUsdaFood|candidateToForm/);
});

test('food-items.js يستدعيهما بعد تعريف $ وsetVal وensureOption، وبنفس الترتيب القديم', () => {
  assert.match(items, /import \{ initBarcodeFetch, initUsdaLookup \} from '\.\/food-lookups\.js\?v=\d+'/);
  const a = items.indexOf('initBarcodeFetch({ $, setVal, ensureOption });');
  const b = items.indexOf('initUsdaLookup({ $, setVal, ensureOption });');
  assert.ok(a > 0 && b > a, 'الباركود ثم USDA');
  for (const def of ['const $ = id =>', 'const setVal =', 'function ensureOption(']) {
    assert.ok(items.indexOf(def) > 0 && items.indexOf(def) < a, def + ' قبل الاستدعاء');
  }
});

test('الملف الجديد لا يحفظ في قاعدة البيانات ولا يستورد من food-items.js', () => {
  assert.doesNotMatch(lookups, /firestore|setDoc|updateDoc|addDoc|writeBatch/);
  assert.doesNotMatch(lookups, /from ['"]\.\/food-items/);
});

test('مفتاح USDA يبقى على الخادم: الاستدعاء عبر الدالة searchUsdaFood فقط', () => {
  assert.match(lookups, /httpsCallable\(getFunctions\(app, 'europe-west1'\), 'searchUsdaFood'/);
  assert.doesNotMatch(lookups + items, /api\.nal\.usda\.gov|api_key|apiKey/i);
});

test('food-items.html يحمّل food-items.js فقط', () => {
  assert.equal((html.match(/js\/food-items\.js\?v=/g) || []).length, 1);
  assert.doesNotMatch(html, /food-lookups/);
});
