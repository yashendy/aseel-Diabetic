# النشر والتراجع — منصة أسيل

## البيئات

- **الإنتاج:** GitHub Pages من فرع `main` + مشروع Firebase
  `sugar-kids-tracker`. الدمج في `main` ينشر الواجهة فورًا.
- **التجربة (Staging):** مشروع Firebase منفصل `aseel-staging`
  على https://aseel-staging.web.app — بيانات وهمية فقط، أبدًا
  لا تُنسخ إليه بيانات أسر حقيقية ولا مفاتيح إنتاج.

## بوابة نشر الإنتاج (قاعدة ملزمة)

1. لا دمج في `main` يغيّر سلوكًا حيًا (واجهة أو قواعد أو دوال)
   إلا بعد تجربة التغيير على Staging ونجاح فحص دخان ببيانات
   وهمية، وبموافقة صريحة من مالك المنصة على الدمج.
2. الدمج الذي لا يغيّر شيئًا حيًا (توثيق، اختبارات، إعدادات
   تجربة خاملة على مضيف الإنتاج) لا يحتاج تجربة Staging.
3. نشر القواعد أو الدوال على الإنتاج خطوة منفصلة واعية بعد
   الدمج، ولا تحدث تلقائيًا:
   `firebase deploy --only firestore:rules,storage --project sugar-kids-tracker`
   أو `--only functions:<name>` لدالة واحدة مسماة.
4. فحوصات CI (`test` و`Firestore rules tests`) مطلوبة قبل أي
   دمج، وتُفعَّل كـRequired checks في حماية فرع `main`.

## النشر على التجربة

```
git pull
npx -y firebase-tools@latest deploy --only hosting --project aseel-staging
npx -y firebase-tools@latest deploy --only firestore:rules,storage --project aseel-staging
npx -y firebase-tools@latest deploy --only functions:<name> --project aseel-staging
```

فحص الدخان الأدنى: تسجيل/دخول بحساب وهمي، طفل وهمي وقياس،
وأي مسار يمسّه التغيير (حذف، ربط طبيب، إلخ) مع طفل «شاهد»
يجب أن يبقى سليمًا.

## التراجع (Rollback)

- **الواجهة:** `git revert` لدمج التغيير المسبب للمشكلة في PR
  جديد؛ الدمج يعيد نشر النسخة السليمة على GitHub Pages.
  على التجربة: checkout لآخر commit سليم ثم deploy hosting.
- **القواعد:** استعادة النسخة السابقة من سجل قواعد Firebase
  Console، أو deploy من commit سابق. البيانات لا تتأثر.
- **الدوال:** deploy للدالة المسماة فقط من commit سابق.
- بعد أي تراجع: فحص دخان، وتوثيق السبب في Issue.

## ملحوظات

- لا يوجد ملف `firestore.indexes.json` في المستودع بعد؛ نشر
  ملف فهارس ناقص قد يحذف فهارس حية. الفهارس تُنشأ من روابط
  أخطاء `FAILED_PRECONDITION` حتى تُصدَّر فهارس الإنتاج كاملة.
- مفاتيح AI على التجربة قيم وهمية معطلة؛ المساعد الذكي لا
  يعمل على Staging حتى قرار منفصل.

## إشعارات التنبيه من الخادم (FCM)

تذكير فقط وليس جهاز إنذار؛ النص بلا أرقام ولا أسماء. المستلمون: ولي الأمر
ومقدمو الرعاية (viewer/logger). **الطبيب لا يستلم إشعارات.** التفعيل برضا
المستخدم على كل جهاز من لوحة 🔔 في صفحتي الطفل والقياسات.

مكوّناتها: `functions/push-logic.js` (المنطق) و`notifyOutOfRange` (عند تسجيل
قياس) و`notifyReviewDue` (يوميًا 07:00 UTC) و`js/push.js` و`sw.js` وقواعد
`users/{uid}/pushTokens`. حالة الحد في `parents/.../children/.../private/pushState`
(الخادم وحده، لا يصلها أي عميل).

### الإعداد لمرة واحدة لكل بيئة (قبل التفعيل)

1. Firebase Console ← Project settings ← Cloud Messaging ← Web Push certificates
   ← Generate key pair، وانسخ المفتاح **العام**.
2. ضعه في `js/env-config.js` (`STAGING_VAPID_KEY` للتجربة، و`PRODUCTION_VAPID_KEY`
   للإنتاج لاحقًا). فارغ = الميزة معطلة على هذه البيئة وتظهر رسالة توضح ذلك.

### النشر على التجربة أولًا

```
npx -y firebase-tools@latest deploy --only firestore:rules --project aseel-staging
npx -y firebase-tools@latest deploy --only firestore:indexes --project aseel-staging
npx -y firebase-tools@latest deploy --only functions:notifyOutOfRange,functions:notifyReviewDue --project aseel-staging
npx -y firebase-tools@latest deploy --only hosting --project aseel-staging
```

عند `firestore:indexes` قد يسأل الـCLI عن فهارس موجودة في المشروع وليست في الملف:
**أجب لا (لا تحذف شيئًا)**. الإضافة الوحيدة المطلوبة فهرس المجموعات
`children.settingsReviewDate` (تعديل `fieldOverrides` في `firestore.indexes.json`).

### فحص الدخان (بيانات وهمية فقط)

1. فعّل الإشعارات من 🔔 على جهازين: حساب ولي أمر وحساب شريك (viewer).
2. سجّل قياسًا خارج المدى من الولي: يصل إشعار الشريك فقط (من سجّل لا يُنبَّه).
3. سجّل قياسًا آخر خلال ساعتين: لا إشعار جديد (الحد).
4. اربط طبيبًا بموافقة مفعّلة: الطبيب لا يصله شيء.
5. أوقف الإشعارات من 🔔: لا يصل شيء، ورمز الجهاز يُحذف.
6. ضع `settingsReviewDate` لغد/اليوم لطفل وهمي وشغّل `notifyReviewDue` من Console
   (Cloud Scheduler ← Force run): يصل تذكير المراجعة مرة واحدة.

### التراجع

`firebase functions:delete notifyOutOfRange notifyReviewDue --project <المشروع>`
ثم إعادة نشر hosting من commit سابق. الرموز المخزنة تبقى خاملة ولا تؤثر على البيانات.

### الهبوط الحاد (أقل من 3.0 mmol/L)

- قراءة أقل من 3.0 mmol/L تُرسل إشعارًا عاجلًا فورًا لولي الأمر والمشرفين (**حتى صاحب القراءة**، فهو من عليه القياس أو التصحيح).
- يتخطى ساعات الهدوء وحد الساعتين، ويتبع اختيار «قراءة خارج المدى» في الجهاز.
- تذكير كل 15 دقيقة (دالة `severeLowReminders` تُفحص كل دقيقة) بحد أقصى 8 تذكيرات بعد الأول، ثم يتوقف. أي حالة أقدم من 3 ساعات تُقفل.
- تُقفل الحالة بقياس أحدث غير حاد (3.0 أو أعلى) أو بتسجيل علاج هبوط. قياس حاد جديد يفتح حالة جديدة.
- الحالات في مجموعة `severeEpisodes` للخادم فقط (لا قواعد تسمح للعميل بها)، وفيها معرّفات فقط بلا قيم. وثيقة واحدة لكل طفل يُكتب فوقها عند كل هبوط حاد جديد، وتُحذف بعد 90 يومًا من قفلها (انظر «تنظيف سجلات الطوارئ»).
- نص الإشعار بلا أرقام ولا جرعات. **الصياغة تحتاج مراجعة الدكتور قبل الإنتاج.**
- نشر الدالة الجديدة: `firebase deploy --only functions:notifyOutOfRange,functions:severeLowReminders --project aseel-staging`.

### تذكير جرعة الإنسولين طويل المفعول (الترسيبا)

- **التوقيت:** خانة «توقيت جرعة القاعدي» في إعدادات الطفل (ولي الأمر) وصفحة الدكتور (`basalTime` بصيغة HH:MM، ويُكتب أيضًا في `insulin.basalTime`). الدكتور مسموح له بتعديله في القواعد (`doctorFieldsOnly`).
- **المنطق:** دالة `basalReminders` تُفحص كل دقيقة. بعد الموعد بـ10 دقائق ولم تُسجَّل جرعة اليوم (`basalLogs/{التاريخ}.taken`)، تُرسل تذكيرًا ثم كل 5 دقائق، بحد أقصى 12 تذكيرًا (ساعة)، وتتوقف فور التسجيل أو بعد ساعتين.
- **المستلمون:** ولي الأمر والمشرفون (بدون الطبيب). يحترم ساعات الهدوء. تفضيل «تذكير جرعة الإنسولين طويل المفعول» في لوحة 🔔 (مفعّل افتراضيًا للتوكنات القديمة).
- **التوقيت المحلي:** ثابت `Asia/Kuwait` حاليًا (لا توجد منطقة زمنية محفوظة على الطفل).
- **الحالات:** مجموعة `basalEpisodes` للخادم فقط (وثيقة لكل طفل في اليوم، معرّفات فقط). تُحذف تلقائيًا بعد 30 يومًا من قفلها (دالة `cleanupEpisodes`، انظر «تنظيف سجلات الطوارئ»).
- **النشر:** فهرس collection-group جديد على `children.basalTime` + القواعد + الدالة:
  `firebase deploy --only firestore:rules,firestore:indexes,functions:basalReminders --project aseel-staging`. الصياغة يراجعها الدكتور قبل الإنتاج.

### تنظيف سجلات الطوارئ

- الدالة `cleanupEpisodes` يوميًا 03:30 بتوقيت الكويت (00:30 UTC).
- تحذف وثائق `basalEpisodes` المقفولة منذ أكثر من **30 يومًا**، و`severeEpisodes` المقفولة منذ أكثر من **90 يومًا**. المدتان في `EPISODE_RETENTION_MS` داخل `functions/push-logic.js`.
- **لا تلمس أي وثيقة مفتوحة** (`open: true`) ولا وثيقة بلا وقت قفل صالح. تحذف على دفعات (400 وثيقة)، وتسجل أعدادًا فقط في السجل.
- تنظّف أيضًا سجلات الأطفال المحذوفين (تُقفل بسبب `child-missing`).
- النشر: `firebase deploy --only functions:cleanupEpisodes --project aseel-staging`. لا تعديل في القواعد ولا الفهارس (استعلام بحقل واحد).

### تذكير زيارة الدكتور والتحاليل الدورية

- الدالة `notifyVisitsAndLabsDue` يوميًا 09:00 بتوقيت الكويت (06:00 UTC).
- **الزيارة:** `visits.followUpDate` (موعد المتابعة القادمة) = غدًا ⇒ تذكير قبلها بيوم.
- **التحاليل:** السكر التراكمي كل 90 يومًا (3 أشهر، مثل صفحة التحاليل)، والغدة والقمح والكلى والدهون والعين والأسنان كل 365 يومًا، والتذكير **قبل الاستحقاق بشهر** (مرة واحدة لكل دورة؛ المفتاح `تصنيف:تاريخ آخر فحص`). لا فحص مسجّلًا ⇒ لا تذكير (الدكتور يحدد البداية). يعوّض تعثر تشغيل يومين.
- يتبع خيار "مواعيد المراجعة والزيارة والتحاليل" (`review`) وساعات الهدوء. الطبيب والأدمن لا يستلمان.
- فهارس: استثناءات حقل collection-group على `visits.followUpDate` و`labs.date` (في `firestore.indexes.json`)، تحتاج دقائق للبناء بعد النشر.
- النشر على التجربة: `firebase deploy --only firestore:indexes,functions:notifyVisitsAndLabsDue --project aseel-staging`. **النصان يحتاجان مراجعة الدكتور قبل الإنتاج.** 

## المكتبات الخارجية وسياسة الأمان (CSP)
- كل صفحة تحمل `Content-Security-Policy` في وسم `<meta>`: السكربتات من الموقع نفسه ومن Firebase/Google (gstatic وrecaptcha) فقط، والأنماط من الموقع وخطوط Google فقط، **بلا `unsafe-inline`** للسكربت أو الأنماط.
- مكتبات الواجهة (Chart.js وjsPDF وautotable وJsBarcode وqrcodejs وbidi-js وxlsx وhtml2pdf) **تُخدَّم من مجلد `vendor/`** بإصدارات مثبتة وقيمة `integrity`، ولا يُحمَّل شيء من أي CDN. التفاصيل وطريقة التحديث في `vendor/README.md`.
- ممنوع إضافة `style="..."` أو `onclick="..."` أو حقن عنصر `<style>` من الجافاسكريبت؛ استخدمي صنفاً في ملف CSS. اختبارات `tests/csp.test.mjs` تفشل إذا حدث.
- بعد أي تغيير في ملفات ثابتة ارفعي `VERSION` في `sw.js` حتى تتحدّث النسخ المخزّنة عند المستخدمين.
