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
  assert.match(html, /آخر تحديث: 26 ديسمبر 2026/);
  assert.doesNotMatch(html, /data-placeholder|class="placeholder"|مسودة للمراجعة/);
  // صياغة صادقة بلا مدة مخترعة لسجل التدقيق أو النسخ الاحتياطية
  assert.match(html, /لأغراض إثبات تنفيذ الحذف وسلامة النظام/);
  assert.match(html, /تنتهي وفق دورات المزود/);
});

test('corrected claims match the code (audit 2026-12-18)', () => {
  const html = read('privacy.html');
  // الاستضافة GitHub Pages، وFirebase للقاعدة والتخزين والمصادقة والدوال
  assert.match(html, /GitHub Pages:<\/strong> استضافة صفحات الموقع/);
  assert.match(html, /Firebase \(Google\):<\/strong> قاعدة البيانات والتخزين والمصادقة/);
  // اسم الطبيب يبقى في السجلات التاريخية عند الأسرة بعد حذف حسابه
  assert.match(html, /قد يبقى اسمه مكتوبًا داخل هذه السجلات\s*التاريخية/);
  // الوجبات الجاهزة والمفضلة في الحساب، وبطاقة المدرسة محلية فقط
  assert.match(html, /الوجبات الجاهزة\s*والأغذية المفضلة فتُحفظ في حسابك/);
  assert.match(html, /بطاقة المدرسة \(جهات الاتصال والملاحظات\s*التي تكتبها فيها\) تُحفظ محليًا على جهازك فقط/);
  // حذف طفل لا يمسح بياناته المحلية تلقائيًا (صياغة تحذيرية، قرار الكود معلّق)
  assert.match(html, /فلا تُمسح تلقائيًا بحذف الطفل/);
  // الأدمن وصول كامل، والطبيب يرى الرقم المدني، وشريك الرعاية نطاقه محدد
  assert.match(html, /لحساب الإدارة وصول كامل لبيانات المنصة/);
  assert.match(html, /بما فيها الرقم المدني إن أدخلته الأسرة/);
  assert.match(html, /ولا يرى الرقم المدني ولا التحاليل ولا الزيارات ولا الكيتونات ولا\s*المرفقات/);
  // خدمات خارجية مذكورة كلها
  assert.match(html, /Open Food Facts/);
  assert.match(html, /reCAPTCHA Enterprise/);
  assert.match(html, /jsDelivr/);
  assert.match(html, /USDA FoodData Central/);
  // المساعد الذكي: بحث Google ونص المستخدم يصل للخدمة
  assert.match(html, /وقد يستخدم المساعد بحث Google/);
  assert.match(html, /لكن نص\s*ما تكتبه أنت يصل إلى الخدمة/);
  // بيانات مذكورة: تشخيص/حساسية/جلوكاجون، تخصص الطبيب وهاتفه، طلبات واقتراحات
  assert.match(html, /تاريخ\s*التشخيص وأي أمراض مصاحبة أو حساسية/);
  assert.match(html, /وتخصص الطبيب ورقم هاتفه/);
  assert.match(html, /طلبات واقتراحات:<\/strong>/);
  // النسخ المُصدّرة خارج نطاق الحذف
  assert.match(html, /لا يمسحان نسخًا سبق تصديرها أو طباعتها خارج المنصة/);
  // العبارات الخاطئة القديمة غائبة
  assert.doesNotMatch(html, /معرف تاريخي لا يرتبط بحساب قائم/);
  assert.doesNotMatch(html, /Firebase \(Google\):<\/strong> الاستضافة/);
  assert.doesNotMatch(html, /وجبات جاهزة وأغذية مفضلة وبطاقة مدرسة\s*تُحفظ محليًا/);
  assert.doesNotMatch(html, /نلفت الانتباه داخل\s*المنصة عند أي تغيير جوهري/);
  assert.doesNotMatch(html, /وصول إداري لتشغيل الخدمة وحل المشكلات/);
});

test('privacy page linked from login, register, parent and doctor pages', () => {
  for (const page of ['index.html', 'register.html', 'parent.html', 'doctor-dashboard.html']) {
    assert.match(read(page), /href="privacy\.html">سياسة الخصوصية<\/a>/, page);
  }
});

test('الكوكيز والتخزين المحلي: لا كوكيز تتبع ولا إعلانات، والتخزين المحلي مذكور', () => {
  const html = read('privacy.html');
  assert.match(html, /الكوكيز والتخزين المحلي/);
  assert.match(html, /لا تضع كوكيز تتبع ولا إعلانات/);
  assert.match(html, /reCAPTCHA من Google قد/);
});
