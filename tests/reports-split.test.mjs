// أقسام (رسوم، مقارنة وتحليل ذكي، تصدير، تفاصيل القياس) نُقلت حرفيًا من reports.js إلى ملفات مستقلة:
// نتأكد من الربط وأن لا شيء تكرر أو ضاع.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../js/reports.js');
const mods = {
  'reports-charts': { setup: 'setupReportsCharts', exports: ['calcParts', 'drawPie', 'drawModalDayProfile'] },
  'reports-compare': { setup: 'setupReportsCompare', exports: ['runCompare', 'buildAI'] },
  'reports-export': { setup: 'setupReportsExport', exports: ['exportCSV', 'exportXLSX', 'exportPdf'] },
  'reports-detail': { setup: 'setupReportsDetail', exports: ['ensureModal', 'openDetail'] },
};

for (const [name, m] of Object.entries(mods)) {
  test(`${name}.js يصدّر دوال القسم ولا يتكرر تعريفها في reports.js`, () => {
    const src = read(`../js/${name}.js`);
    assert.match(src, new RegExp(`export function ${m.setup}\\(`));
    for (const fn of m.exports) {
      assert.match(src, new RegExp(`export (async )?function ${fn}\\(`), `${fn} غير مُصدَّرة`);
      assert.doesNotMatch(main, new RegExp(`(^|\\n)(async )?function ${fn}\\(`), `${fn} ما زالت معرّفة في reports.js`);
      assert.match(main, new RegExp(`\\b${fn}\\b`), `${fn} غير مستخدمة في reports.js`);
    }
    assert.match(main, new RegExp(`${m.setup}\\(sharedDeps\\)`));
    assert.match(main, new RegExp(`from './${name}\\.js\\?v=${name === 'reports-export' ? 2 : 1}'`));
  });

  test(`${name}.js لا يستورد من reports.js`, () => {
    assert.doesNotMatch(read(`../js/${name}.js`), /from ['"]\.\/reports\.js/);
  });
}

test('حالة الرسوم (pie وmodalDayChart) صارت داخل reports-charts.js فقط', () => {
  assert.doesNotMatch(main, /let [^;\n]*\b(pie|modalDayChart)\b/);
  assert.match(read('../js/reports-charts.js'), /let pie, modalDayChart;/);
});

test('كل مفاتيح sharedDeps المستخدمة في الأقسام معرّفة في الملف الرئيسي', () => {
  const block = main.match(/const sharedDeps = \{([\s\S]*?)\n\};/)[1];
  const used = new Set();
  for (const name of Object.keys(mods)) {
    for (const m of read(`../js/${name}.js`).matchAll(/\bdeps\.([A-Za-z_]+)/g)) used.add(m[1]);
  }
  for (const k of used) assert.match(block, new RegExp(`\\b${k}\\b`), `deps.${k} غير ممرَّرة`);
});

test('reports.html يحمّل reports.js فقط', () => {
  const html = read('../reports.html');
  assert.match(html, /reports\.js\?v=31/);
  assert.doesNotMatch(html, /reports-(charts|compare|export|detail)\.js/);
});

test('exportPdf يمرّر الطفل في الرابط باسم child (لا deps.child)', () => {
  const src = fs.readFileSync('js/reports-export.js', 'utf8');
  assert.match(src, /reports-print\.html\?child=\$\{/);
  assert.doesNotMatch(src, /[?&]deps\./);
});
