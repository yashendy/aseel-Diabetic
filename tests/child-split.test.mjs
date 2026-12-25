// أقسام (رسم السكر، القاعدي، الطوارئ، التحاليل، المساعد الذكي) نُقلت حرفيًا من child.js إلى ملفات مستقلة:
// نتأكد من الربط وأن لا شيء تكرر أو ضاع.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../js/child.js');
const mods = {
  'child-sparkline': { setup: 'setupChildSparkline', exports: ['renderGlucoseSparkline'] },
  'child-basal': { setup: 'setupChildBasal', exports: ['initBasalTracker'] },
  'child-emergency': { setup: 'setupChildEmergency', exports: ['initEmergencyCard'] },
  'child-labs': { setup: 'setupChildLabs', exports: ['getLastLabId', 'renderLabCard'] },
  'child-ai': { setup: 'setupChildAi', exports: ['initAiAssistant'] },
};

for (const [name, m] of Object.entries(mods)) {
  test(`${name}.js يصدّر دوال القسم ولا يتكرر تعريفها في child.js`, () => {
    const src = read(`../js/${name}.js`);
    assert.match(src, new RegExp(`export function ${m.setup}\\(`));
    for (const fn of m.exports) {
      assert.match(src, new RegExp(`export (async )?function ${fn}\\(`), `${fn} غير مُصدَّرة`);
      assert.doesNotMatch(main, new RegExp(`(^|\\n)(async )?function ${fn}\\(`), `${fn} ما زالت معرّفة في child.js`);
      assert.match(main, new RegExp(`\\b${fn}\\b`), `${fn} غير مستخدمة في child.js`);
    }
    assert.match(main, new RegExp(`${m.setup}\\(sharedDeps\\)`));
    assert.match(main, new RegExp(`from './${name}\\.js\\?v=1'`));
  });

  test(`${name}.js لا يستورد من child.js`, () => {
    assert.doesNotMatch(read(`../js/${name}.js`), /from ['"]\.\/child\.js/);
  });
}

test('كل مفاتيح sharedDeps المستخدمة في الأقسام معرّفة في الملف الرئيسي', () => {
  const block = main.match(/const sharedDeps = \{([\s\S]*?)\n\};/)[1];
  const used = new Set();
  for (const name of Object.keys(mods)) {
    for (const m of read(`../js/${name}.js`).matchAll(/\bdeps\.([A-Za-z_]+)/g)) used.add(m[1]);
  }
  for (const k of used) assert.match(block, new RegExp(`\\b${k}\\b`), `deps.${k} غير ممرَّرة`);
});

test('أزرار وعناصر بطاقة التحاليل صارت داخل child-labs.js', () => {
  const labs = read('../js/child-labs.js');
  for (const id of ['labCard', 'labHba1cVal', 'labHba1cDelta', 'labLastSince', 'labLastDate', 'labDueBadge', 'progressFill', 'progressLabel']) {
    assert.match(labs, new RegExp(`const ${id}\\s+= \\$\\('${id}'\\);`), `${id} غير معرّف في child-labs.js`);
    assert.doesNotMatch(main, new RegExp(`const ${id}\\s+= \\$\\('${id}'\\);`), `${id} ما زال معرّفًا في child.js`);
  }
});

test('child.html يحمّل child.js (الإصدار الجديد) فقط', () => {
  const html = read('../child.html');
  assert.match(html, /child\.js\?v=28/);
  assert.doesNotMatch(html, /child-(sparkline|basal|emergency|labs|ai)\.js/);
});
