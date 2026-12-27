// أقسام (سجل التعديلات، الاستيراد/التصدير، الفئات) نُقلت حرفيًا من food-items.js إلى ملفات مستقلة:
// نتأكد من الربط وأن لا شيء تكرر أو ضاع.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../js/food-items.js');
const mods = {
  'food-history': { setup: 'setupFoodHistory', exports: ['openHistory'] },
  'food-import': { setup: 'setupFoodImport', exports: ['exportCSV', 'openImport', 'wireImport'] },
  'food-categories': { setup: 'setupFoodCategories', exports: ['loadCustomCategories', 'refreshActiveCategories', 'renderCategorySelectors', 'openCategoriesManager', 'handleAddCustomCategory'] },
};

for (const [name, m] of Object.entries(mods)) {
  test(`${name}.js يصدّر دوال القسم ولا يتكرر تعريفها في food-items.js`, () => {
    const src = read(`../js/${name}.js`);
    assert.match(src, new RegExp(`export function ${m.setup}\\(`));
    for (const fn of m.exports) {
      assert.match(src, new RegExp(`export (async )?function ${fn}\\(`), `${fn} غير مُصدَّرة`);
      assert.doesNotMatch(main, new RegExp(`(^|\\n)(async )?function ${fn}\\(`), `${fn} ما زالت معرّفة في food-items.js`);
      assert.match(main, new RegExp(`\\b${fn}\\b`), `${fn} غير مستخدمة في food-items.js`);
    }
    assert.match(main, new RegExp(`${m.setup}\\(sharedCtx\\)`));
    assert.match(main, new RegExp(`from './${name}\\.js\\?v=1'`));
  });

  test(`${name}.js لا يستورد من food-items.js ولا يستخدم متغيراتها مباشرة`, () => {
    const src = read(`../js/${name}.js`);
    assert.doesNotMatch(src, /from ['"]\.\/food-items\.js/);
    assert.doesNotMatch(src, /(?<![.\w])cache\.(find|filter|map)\b/, 'استخدام cache مباشرة بدل ctx.cache');
  });
}

test('حالة الفئات والاستيراد صارت داخل ملفاتها فقط', () => {
  assert.doesNotMatch(main, /let (activeCategories|customCategories|importRows)\b/);
  assert.match(read('../js/food-categories.js'), /let activeCategories = \[\.\.\.CATEGORIES\];/);
  assert.match(read('../js/food-categories.js'), /let customCategories = \[\];/);
  assert.match(read('../js/food-import.js'), /let importRows = \[\];/);
});

test('كل مفاتيح sharedCtx المستخدمة في الأقسام معرّفة في الملف الرئيسي', () => {
  const ctxBlock = main.match(/const sharedCtx = \{([\s\S]*?)\n\};/)[1];
  const used = new Set();
  for (const name of Object.keys(mods)) {
    for (const m of read(`../js/${name}.js`).matchAll(/\bctx\.([A-Za-z_]+)/g)) used.add(m[1]);
  }
  for (const k of used) assert.match(ctxBlock, new RegExp(`\\b${k}\\b`), `ctx.${k} غير ممرَّرة`);
});

test('food-items.html يحمّل food-items.js (الإصدار الجديد) فقط', () => {
  const html = read('../food-items.html');
  assert.match(html, /food-items\.js\?v=12/);
  assert.doesNotMatch(html, /food-(history|import|categories)\.js/);
});
