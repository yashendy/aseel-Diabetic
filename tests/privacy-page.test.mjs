// Run: node --test tests/privacy-page.test.mjs
// #84 شريحة 5: صفحة الخصوصية موجودة ومربوطة بنصها النهائي للنشر:
// بريد التواصل معتمد من ياسر، ولا placeholders ولا شريط مسودة.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');

test('privacy page is Arabic RTL with the implemented deletion behavior', () => {
  const html = read('privacy.html');
  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.match(html, /سياسة الخصوصية — منصة أسيل/);
  // حذف طفل بكتابة الاسم، وحذف حساب بإعادة إدخال كلمة السر
  assert.match(html, /كتابة اسم الطفل بالضبط/);
  assert.match(html, /إعادة إدخال كلمة السر/);
  // قرار ياسر: سجلات الطبيب تبقى عند الأسرة ويُنزع الربط فقط
  assert.match(html, /تبقى جزءًا من سجل الطفل الصحي/);
  assert.match(html, /يُنزع ربط الطبيب/);
  // سجل تدقيق بلا اسم ولا معرف صريح ولا بيانات صحية
  assert.match(html, /بلا اسم، وبلا معرف حساب صريح، وبلا أي\s*بيانات صحية/);
  // مسح مفاتيح الجهاز المحلية عند حذف الحساب
  assert.match(html, /تُمسح مفاتيح\s*المنصة المحلية/);
});

test('final text: contact email present, no placeholders or draft banner', () => {
  const html = read('privacy.html');
  assert.match(html, /href="mailto:yashendy@gmail\.com">yashendy@gmail\.com<\/a>/);
  assert.match(html, /آخر تحديث: 17 ديسمبر 2026/);
  assert.doesNotMatch(html, /data-placeholder|class="placeholder"|مسودة للمراجعة/);
  // صياغة صادقة بلا مدة مخترعة لسجل التدقيق أو النسخ الاحتياطية
  assert.match(html, /لأغراض إثبات تنفيذ الحذف وسلامة النظام/);
  assert.match(html, /تنتهي وفق دورات المزود/);
});

test('privacy page linked from login, register, parent and doctor pages', () => {
  for (const page of ['index.html', 'register.html', 'parent.html', 'doctor-dashboard.html']) {
    assert.match(read(page), /href="privacy\.html">سياسة الخصوصية<\/a>/, page);
  }
});
