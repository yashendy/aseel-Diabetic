# db-schema: مسارات Firestore وStorage الفعلية

مصدر هذا الملف: كود `js/` و`functions/` وملفا القواعد في المستودع (`firestore.rules`, `storage.rules`)، كما هي على `main`.
**القواعد الحية في Firebase Console هي المرجع.** هذا الملف لم يُطابَق مع الـ Console نفسه، فراجع المالك قبل الاعتماد عليه في تغيير القواعد.
حقول البروتوكول العلاجي موصوفة في `docs/protocol-schema.md` (المصدر: `js/child-protocol.js`). هنا أسماء المسارات وأهم الحقول وصلاحيات الوصول فقط.

> ملاحظة: النسخة السابقة من هذا الملف وصفت مجموعات `children` و`meals` و`visits` و`food_items` على أنها مجموعات من المستوى الأعلى. هذا غير صحيح. بيانات الطفل كلها تحت `parents/{parentId}/children/{childId}`.

## خريطة المسارات

| المسار | المحتوى |
|---|---|
| `users/{uid}` | حساب المستخدم والدور |
| `parents/{parentId}/children/{childId}` | وثيقة الطفل (الملف الطبي والبروتوكول) |
| `parents/{parentId}/children/{childId}/measurements/{id}` | قياسات السكر والجرعات |
| `.../meals/{id}` | وجبات مسجلة |
| `.../presetMeals/{id}` | وجبات جاهزة محفوظة |
| `.../basalLogs/{yyyy-mm-dd}` | تسجيل الجرعة القاعدية اليومية |
| `.../labs/{id}` | التحاليل |
| `.../visits/{id}` | الزيارات الطبية والمرفقات |
| `.../lab_orders/{id}` | طلبات التحاليل |
| `.../regimen_history/{id}` | سجل تغييرات البروتوكول |
| `doctors/{doctorId}/patients/{childId}` | فهرس مرضى الطبيب (للقائمة فقط) |
| `linkCodes/{DOC-XXXXXXXX}` | أكواد ربط الطبيب بالطفل |
| `admin/global/foodItems/{id}` | مكتبة الأغذية |
| `admin/global/settings/{docId}` | إعدادات عامة (مثل `categories`) |
| `admin/global/foodRequests/{id}` | طلبات إضافة أصناف |
| `admin/global/featureSuggestions/{id}` | اقتراحات من المساعد للإدارة |
| `aiUsage/{uid}` | عدّاد استخدام المساعد الذكي (تكتبه الدالة فقط، لا قاعدة للعملاء عليه) |

أي مسار غير مذكور في القواعد مقفول.

## users/{uid}

الحقول: `uid`, `email`, `name`, `displayName`, `phone`, `role`, `createdAt`، و`isApproved` للطبيب بعد اعتماد الإدارة.

- `role`: `parent`, `doctor-pending` (بعد التسجيل كطبيب), `doctor` (بعد الاعتماد), `admin`.
- القراءة: صاحب الحساب أو الأدمن. الإنشاء: صاحب الحساب بدور `parent` أو `doctor-pending` فقط (`isApproved` false، بلا `status`). التعديل لا يغيّر `role` و`isApproved` و`status` إلا الأدمن.

## parents/{parentId}/children/{childId}

`parentId` هو uid ولي الأمر. الحقول الأساسية: `name`, `gender`, `birthDate`, `identity{name,gender,dob}`, `medical_history{diagnosisDate,comorbidities}`, `injection_map`, `protocolVersion` (حاليًا 2), `createdAt`, `updatedAt`، بالإضافة إلى حقول البروتوكول (`cf`, `cr`, `glucose_limits`, `insulin`, `basalDose`, `maxDose`, `insulinStep`, `diaHours`, `hypoCarbs`, `netCarbRule`, `glucoseUnit` ... انظر `protocol-schema.md`) و`weight`, `height`, `vitals`, `settingsReviewDate`, `doctor_note`, `pending_lab_order`, `lastMedicalUpdate`.
حقول الربط: `assignedDoctor` (uid) و`assignedDoctorInfo{uid,...}` و`sharingConsent` (قيمة منطقية أو خريطة `{doctor: bool}`، والافتراضي مفعّل).

| العملية | من يملكها |
|---|---|
| قراءة | الأسرة (ولي الأمر والأدمن)، أو طبيب `doctorCanView`: معتمد + مرتبط بالطفل + موافقة المشاركة فعّالة |
| إنشاء/حذف | الأسرة |
| تعديل | الأسرة، أو الطبيب في الحقول المسموحة فقط (`doctorFieldsOnly` في القواعد: حقول البروتوكول والقياسات الطبية وغيرها، مع التحقق من `glucoseUnit` وصيغة `settingsReviewDate`) |

## المجموعات الفرعية للطفل

القراءة لكل منها: الأسرة أو الطبيب المرتبط (`canReadChild`).

| المجموعة | أهم الحقول | الكتابة |
|---|---|---|
| `measurements` | `value, unit, normalizedValue, value_mgdl, value_mmol, state`, `date, time, when`, `slotKey, slotOrder`, `correctionDose, doseTime, iobUsed, cfUsed, targetUsed`, `hypoTreatment, notes`, `createdAt` (وسجلات `doseOnly` لجرعات بدون قراءة) | إنشاء: الأسرة والطبيب المرتبط. تعديل/حذف: الأسرة |
| `meals` | وجبات مسجلة (انظر `js/meals.js`) | الأسرة |
| `presetMeals` | `name, items[], totalCarbs, totalCalories, createdAt` | الأسرة |
| `basalLogs/{yyyy-mm-dd}` | تسجيل يومي للقاعدي | الأسرة |
| `labs` | نتائج التحاليل ومرفقاتها | إنشاء/تعديل: الأسرة والطبيب المرتبط. حذف: الأسرة |
| `visits` | `date, time, type, doctorName, reason, summary, recommendations, longActingChange, mealDosesChange, labsRequested[], followUpDate, applied, weight, height, bmi, bloodPressure`, المرفقات، `updatedAt` | إنشاء/تعديل: الأسرة والطبيب المرتبط. حذف: الأسرة |
| `lab_orders` | طلبات تحاليل من الطبيب | إنشاء: الأسرة والطبيب المرتبط. تعديل/حذف: الأسرة |
| `regimen_history` | سجل تغيير البروتوكول: `at, by, byRole, byName, changes` | إنشاء: الطبيب المرتبط أو الأدمن أو ولي الأمر (بصفة parent). تعديل/حذف: الأدمن فقط |

## doctors/{doctorId}/patients/{childId}

فهرس لقائمة مرضى الطبيب. تكتبه الدالة `syncDoctorPatientIndex` وحدها (الكتابة من المتصفح ممنوعة)، والطبيب المعتمد صاحب الفهرس يقرأه. صلاحية الوصول لبيانات الطفل نفسها تأتي من وثيقة الطفل وليس من الفهرس.

## linkCodes/{DOC-XXXXXXXX}

الكود: `DOC-` + 8 رموز من `A-HJ-NP-Z2-9`. الحقول: `doctorId, doctorName, doctorCenter, used, createdAt, expiresAt` ثم عند الاستخدام `usedAt, parentId`.

- إنشاء: طبيب معتمد، وصلاحية الكود حتى 72 ساعة. تحديد بأقصى عدد أكواد غير مستخدمة لكل طبيب في الواجهة (`MAX_ACTIVE_LINK_CODES` في `js/app-consts.js`).
- قراءة كود بعينه (`get`): أي مسجّل دخول. القائمة: صاحب الكود أو الأدمن.
- استخدام الكود: ولي الأمر يغيّر `used` إلى true فقط مع `usedAt` و`parentId`، ولو لم تنته صلاحيته.
- حذف: صاحب الكود أو الأدمن.

## admin/global/*

- `foodItems`: قراءة لأي مسجّل، كتابة للأدمن.
- `settings/{docId}`: قراءة لأي مسجّل ما عدا `ai` (للأدمن فقط)، كتابة للأدمن.
- `foodRequests`: أي مسجّل ينشئ طلبًا بحالة `pending` (الحقول المسموحة: `name, category, notes, per100, status, requestedByUid, requestedByName, childId, createdAt`)، القراءة والتعديل للأدمن.
- `featureSuggestions`: إنشاء بحالة `pending` (`text` حتى 500 حرف، `page, status, requestedByUid, createdAt`)، القراءة والتعديل للأدمن.

## Cloud Functions (europe-west1)

- `syncDoctorPatientIndex`: تُشغَّل عند أي كتابة على `parents/{parentId}/children/{childId}` وتحدّث `doctors/{doctorId}/patients/{childId}`.
- `askGemini` (callable): تتطلب تسجيل الدخول ووجود `users/{uid}`، وتحدّ الاستخدام لكل مستخدم عبر `aiUsage/{uid}`.

## Storage

حد الملف 15MB، والأنواع المسموحة: PNG, JPEG, WEBP, GIF, HEIC/HEIF وPDF (SVG مرفوض).

| المسار | قراءة | رفع | حذف |
|---|---|---|---|
| `parents/{parentId}/children/{childId}/**` (مرفقات الزيارات والتحاليل) | الأسرة أو الطبيب المرتبط | الأسرة أو الطبيب المرتبط | الأسرة فقط |
| `visits/{parentId}/{childId}/**` و`labs/{parentId}/{childId}/**` (مسارات قديمة) | نفس ما سبق | نفس ما سبق | الأسرة فقط |
| `food-items/**` | أي مسجّل | الأدمن | الأدمن |

أي مسار آخر مقفول.
