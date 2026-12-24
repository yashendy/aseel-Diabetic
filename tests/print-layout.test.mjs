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
