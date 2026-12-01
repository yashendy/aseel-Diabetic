# أسيل (Aseel) - منصة متابعة سكر الأطفال

تطبيق ويب (PWA) يساعد الأهل على تسجيل قراءات السكر والوجبات والجرعات، ويشارك البيانات مع طبيب معتمد بموافقة ولي الأمر. **المنصة للمتابعة فقط ولا تغني عن الطبيب، ولا تقدم نصيحة علاجية.** للطوارئ اتصل بالإسعاف.

- الموقع: https://yashendy.github.io/aseel-Diabetic/
- مشروع Firebase: `sugar-kids-tracker`

## كيف يعمل

- واجهة ثابتة: HTML + JavaScript (ES modules) بدون خطوة بناء ودون حزم npm للواجهة.
- النشر: GitHub Pages من فرع `main`. أي دمج في `main` يظهر على الموقع فورًا، لذلك كل تعديل يمر عبر Pull Request.
- الخلفية: Firebase (Authentication، Firestore، Storage، Cloud Functions). إعداد الاتصال في `js/firebase-config.js` (إعداد واجهة عام وليس سرًّا؛ الحماية تأتي من قواعد Firestore وStorage).
- Service Worker (`sw.js`): يخزّن الملفات الثابتة فقط، ولا يخزّن أي طلب إلى Firebase أو Google.

## الهيكل

| المسار | المحتوى |
|---|---|
| `*.html` | صفحات التطبيق (انظر الجدول أدناه) |
| `js/` | كود كل صفحة بنفس الاسم تقريبًا (`meals.js` لصفحة `meals.html`)، ووحدات مشتركة |
| `js/child-protocol.js` | المصدر الوحيد لحقول البروتوكول العلاجي وتحققها |
| `js/dose-engine.js` | حسابات الجرعات المساعدة |
| `js/firebase-config.js` | تهيئة Firebase |
| `js/pwa.js`, `sw.js`, `manifest.webmanifest`, `offline.html` | التثبيت والعمل دون اتصال |
| `functions/` | Cloud Functions (Node 22، منطقة `europe-west1`): `syncDoctorPatientIndex` و`askGemini` |
| `firestore.rules`, `storage.rules` | نسخة من القواعد في المستودع (انظر القسم الأمني) |
| `tests/` | اختبارات Node |
| `tools/` | أدوات صيانة تُشغَّل يدويًا من Cloud Shell (لا تُشغَّل على بيانات حقيقية دون قرار المالك) |
| `docs/` | `db-schema.md` (مسارات Firestore)، `protocol-schema.md` (البروتوكول) |

### الصفحات

| الصفحة | الغرض |
|---|---|
| `index`, `register`, `forgot`, `pending` | الدخول، إنشاء حساب، استعادة كلمة المرور، انتظار اعتماد الطبيب |
| `parent`, `add-child`, `child-edit`, `child` | لوحة الأهل، إضافة طفل، الملف الطبي، لوحة الطفل |
| `measurements`, `meals`, `labs`, `visits`, `analytics` | القياسات، حاسبة الوجبات، التحاليل، الزيارات، التحليلات |
| `reports`, `reports-print` | التقرير السريري وصفحة الطباعة/PDF |
| `share-access` | مشاركة بيانات الطفل مع الطبيب بكود ربط |
| `doctor-dashboard`, `doctor-child` | بوابة الطبيب ومحطة المريض |
| `admin`, `admin-doctors`, `food-items`, `admin-import` | الإدارة: اعتماد الأطباء، مكتبة الأغذية، استيراد USDA |

الأدوار: `parent` و`doctor` (بعد اعتماد الإدارة، قبله `doctor-pending`) و`admin`.

## التشغيل محليًا

لا يوجد بناء. قدّم المجلد بخادم ثابت ثم افتح الصفحة:

```
python3 -m http.server 8000
# http://localhost:8000/index.html
```

الدخول يحتاج حسابًا على مشروع Firebase. **استخدم حساب وطفل تجريبيين فقط، ولا تستخدم بيانات أطفال حقيقيين في أي تجربة.**

## الاختبارات

```
node --test tests/*.test.mjs
```

يشغّلها GitHub Actions تلقائيًا مع كل push (`.github/workflows/main.yml`).

## Cloud Functions

داخل `functions/`: `npm install` ثم النشر بـ `firebase deploy --only functions`. مفتاح Gemini سر في Secret Manager باسم `GEMINI_API_KEY` ولا يوضع في الكود أبدًا (`firebase functions:secrets:set GEMINI_API_KEY`).

## قواعد العمل

- لا أسرار في المستودع (مفاتيح، كلمات مرور، بيانات أطفال).
- قواعد Firestore وStorage الحية في Firebase Console هي المرجع. عدّل الملف في المستودع ليطابقها ولا تنشر تعديلًا قديمًا فوقها.
- البروتوكول العلاجي (CF، CR، الحدود) يضبطه الطبيب. لا قيم افتراضية صامتة للجرعات.
- أي تغيير في مواعيد التنبيهات أو الموافقات أو القواعد يحتاج مراجعة المالك قبل الدمج.

للإبلاغ عن ثغرة أمنية انظر `SECURITY.md`.
