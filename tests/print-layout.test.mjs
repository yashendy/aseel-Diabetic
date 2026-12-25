// ترتيب صفحة الطباعة: الملخص أولاً، بدون غلاف منفصل ولا صفحات الملحق المحذوفة.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../js/reports-print.js', import.meta.url), 'utf8');

test('الملخص يُدرج أول التقرير والعدد الكلي = الأسابيع + 1', () => {
  assert.match(src, /weeks\.length \+ 1/);
  assert.match(src, /container\.insertBefore\(summaryPage, container\.firstChild\)/);
});

test('لا غلاف منفصل ولا صفحات الهدف مقابل الواقعي والمقارنة اليومية', () => {
  assert.doesNotMatch(src, /createCoverPage|renderTheoryVsActual|renderDailyComparison|tvaPrintBox|dailyPrintBox/);
});

test('صف الأرقام بدل جدول المؤشرات، بدون AGP أو GMI', () => {
  assert.match(src, /class="kpi-row"/);
  assert.doesNotMatch(src, /agp-metrics-table|\(AGP\)|غير قابل للتقدير/);
});

test('الهدف ومعامل التصحيح في الشريط يُحوَّلان لوحدة العرض', () => {
  assert.match(src, /inDisplay\(p\.CF\)/);
  assert.match(src, /inDisplay\(p\.target\)/);
});

test('الغلاف اختياري: يظهر فقط مع cover=1 ولا يدخل في ترقيم الصفحات', () => {
  const src2 = fs.readFileSync(new URL('../js/reports-print.js', import.meta.url), 'utf8');
  assert.match(src2, /params\.get\('cover'\) === '1' && !isBlank/);
  assert.match(src2, /if \(withCover\)/);
  assert.match(src2, /readCivil\(db, parentId, childId, childData\)/);
  assert.match(src2, /images\/cover-art\.jpg/);
  assert.match(src2, /totalPagesCount = isBlank \? weeks\.length : \(weeks\.length \+ 1\)/);
});

test('صفحة التقارير: خيار مع غلاف يمرر cover=1 للطباعة والـ PDF فقط', () => {
  const js = fs.readFileSync(new URL('../js/reports.js', import.meta.url), 'utf8') + fs.readFileSync(new URL('../js/reports-export.js', import.meta.url), 'utf8'); // exportPdf انتقلت إلى reports-export.js
  const html = fs.readFileSync(new URL('../reports.html', import.meta.url), 'utf8');
  assert.match(html, /id="withCover"/);
  assert.equal((js.match(/&cover=1/g) || []).length, 2);
  const blank = js.split('\n').find(l => l.includes('openPrintBlank'));
  assert.ok(!blank.includes('cover=1'));
});

test('الطبيب على الغلاف اختياري عبر coverDoc=1 ولا يظهر إلا مع الغلاف', () => {
  const pr = fs.readFileSync(new URL('../js/reports-print.js', import.meta.url), 'utf8');
  const js = fs.readFileSync(new URL('../js/reports.js', import.meta.url), 'utf8') + fs.readFileSync(new URL('../js/reports-export.js', import.meta.url), 'utf8'); // exportPdf انتقلت إلى reports-export.js
  assert.match(pr, /params\.get\('coverDoc'\) === '1'/);
  assert.match(pr, /showDoctor && docName/);
  assert.match(js, /&coverDoc=1/);
  assert.match(js, /withCoverDoc'\)\.disabled = !\$\('withCover'\)\.checked/);
});
