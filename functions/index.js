"use strict";

/**
 * أصيل — Cloud Functions
 * ------------------------------------------------------------------
 * syncDoctorPatientIndex:
 *   كلما تغيّرت وثيقة طفل  parents/{parentId}/children/{childId}
 *   تحافظ الدالة على فهرس مرضى الطبيب:
 *     doctors/{doctorId}/patients/{childId}
 *   والفهرس للقائمة فقط؛ صلاحية الوصول لبيانات الطفل تأتي من وثيقة الطفل نفسها.
 *   الواجهة لا تكتب في الفهرس (القواعد الجديدة ستمنع ذلك)، والدالة وحدها تكتب.
 *
 * askGemini:
 *   وكيل آمن لاستدعاء Gemini. المفتاح محفوظ في Secret Manager ولا يصل للمتصفح.
 *   يتحقق من تسجيل الدخول، ويقيّد حجم الطلب، ويطبّق حدّاً لكل مستخدم (ساعة/يوم).
 *
 * ملاحظة خصوصية: لا نسجّل أسماء الأطفال ولا نصوص المحادثات في السجلات.
 */

const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const { setGlobalOptions } = require("firebase-functions/v2");
const logger = require("firebase-functions/logger");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");
const { getAuth } = require("firebase-admin/auth");

const {
  doctorOf,
  buildIndexEntry,
  isApprovedDoctor,
  sameEntry,
} = require("./logic");
const {
  AiInputError, AiQuotaError, validateInput, nextUsage, nextGlobal, globalDocId, callGemini,
  isAiUserAllowed, isInternalAiUid, guardReply, searchDocId, searchAllowed,
} = require("./gemini");
const { searchUsda, cleanQuery } = require("./usda");
const { resolveStorageBucket } = require("./storage-bucket");
const { deleteChildCascade, DeleteChildError } = require("./delete-child");
const { deleteParentAccount } = require("./delete-account");
const { deleteDoctorAccount } = require("./delete-doctor-account");
const { matchTopic, searchPubMed } = require("./pubmed");

// المفتاح: firebase functions:secrets:set GEMINI_API_KEY
const GEMINI_API_KEY = defineSecret("GEMINI_API_KEY");
// firebase functions:secrets:set USDA_API_KEY / NCBI_API_KEY
const USDA_API_KEY = defineSecret("USDA_API_KEY");
const NCBI_API_KEY = defineSecret("NCBI_API_KEY");

initializeApp();
const db = getFirestore();

// باكت المشروع الحالي من إعدادات النشر، لا اسم ثابت (#85 شريحة 1):
// نفس الكود على مشروع تجربة يلمس باكت التجربة فقط، أبدًا باكت الإنتاج.
const currentBucket = () => getStorage().bucket(resolveStorageBucket());

// eur3 (أوروبا متعددة المناطق) ⇒ europe-west1
setGlobalOptions({ region: "europe-west1", maxInstances: 5 });

const patientRef = (doctorId, childId) =>
  db.doc(`doctors/${doctorId}/patients/${childId}`);

exports.syncDoctorPatientIndex = onDocumentWritten(
  "parents/{parentId}/children/{childId}",
  async (event) => {
    const { parentId, childId } = event.params;
    const change = event.data;
    if (!change) return;

    const before = change.before && change.before.exists ? change.before.data() : null;
    const after = change.after && change.after.exists ? change.after.data() : null;

    const prevDoctor = doctorOf(before);
    const nextDoctor = doctorOf(after);

    // 1) تغيّر الطبيب أو أُلغي الربط أو حُذف الطفل ⇒ نحذف الفهرس القديم
    if (prevDoctor && prevDoctor !== nextDoctor) {
      await patientRef(prevDoctor, childId).delete();
      logger.info("index removed", { doctorId: prevDoctor, childId });
    }

    // لا يوجد طبيب مرتبط حالياً
    if (!nextDoctor || !after) return;

    const ref = patientRef(nextDoctor, childId);

    // 2) لا نفهرس إلا طبيباً معتمداً (القواعد تشترط الشيء نفسه عند القراءة)
    const userSnap = await db.doc(`users/${nextDoctor}`).get();
    if (!isApprovedDoctor(userSnap.exists ? userSnap.data() : null)) {
      await ref.delete();
      logger.warn("doctor not approved, index skipped", { doctorId: nextDoctor, childId });
      return;
    }

    // 3) ننشئ/نحدّث الفهرس فقط عند وجود فرق (يصلح الفهرس تلقائياً عند أي حفظ للطفل)
    const wanted = buildIndexEntry({ parentId, childId, child: after });
    const snap = await ref.get();
    if (snap.exists && sameEntry(snap.data(), wanted)) return;

    const payload = { ...wanted, updatedAt: FieldValue.serverTimestamp() };
    if (!snap.exists) payload.linkedAt = FieldValue.serverTimestamp();

    await ref.set(payload, { merge: true });
    logger.info("index written", {
      doctorId: nextDoctor,
      childId,
      consent: wanted.consent,
      created: !snap.exists,
    });
  }
);

// ─────────────────────────────────────────────────────────────────────
// askGemini — وكيل Gemini
//   الطلب: { feature, systemInstruction, contents:[{role, parts:[{text}]}], temperature?, maxOutputTokens? }
//   الردّ: { text, model }
// ─────────────────────────────────────────────────────────────────────
exports.askGemini = onCall(
  { secrets: [GEMINI_API_KEY, NCBI_API_KEY], timeoutSeconds: 60, memory: "256MiB", maxInstances: 10, enforceAppCheck: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "يجب تسجيل الدخول لاستخدام المساعد الذكي.");
    }
    const uid = request.auth.uid;

    // مستخدم مسجّل في المنصة فقط
    const userSnap = await db.doc(`users/${uid}`).get();
    if (!userSnap.exists) {
      throw new HttpsError("permission-denied", "الحساب غير مسجّل في المنصة.");
    }
    // ولي أمر أو أدمن أو طبيب معتمد فقط (طبيب بانتظار الاعتماد أو دور غير معروف: مرفوض)
    if (!isAiUserAllowed(userSnap.data())) {
      throw new HttpsError("permission-denied", "الحساب غير مفعّل لاستخدام المساعد الذكي.");
    }

    let input;
    try {
      input = validateInput(request.data);
    } catch (e) {
      if (e instanceof AiInputError) throw new HttpsError("invalid-argument", e.message);
      throw e;
    }
    // مساعد صفحة الطفل: داخلي فقط (انظر INTERNAL_AI_UIDS في gemini.js)
    if (input.feature === "child_assistant" && !isInternalAiUid(uid)) {
      throw new HttpsError("permission-denied", "هذه الميزة غير متاحة حالياً.");
    }

    // حدّ الاستخدام لكل مستخدم (معاملة على aiUsage/{uid}؛ العملاء لا يصلون لهذه المجموعة)
    try {
      const usageRef = db.doc(`aiUsage/${uid}`);
      const globalRef = db.doc(`aiUsage/${globalDocId(new Date())}`);
      await db.runTransaction(async (tx) => {
        const [snap, gsnap] = await Promise.all([tx.get(usageRef), tx.get(globalRef)]);
        const now = new Date();
        // الاثنان يُحسبان أو لا شيء: رصيد المستخدم ثم الرصيد اليومي المشترك
        const u = nextUsage(snap.exists ? snap.data() : {}, now);
        const gl = nextGlobal(gsnap.exists ? gsnap.data() : {}, now);
        tx.set(usageRef, u);
        tx.set(globalRef, gl);
      });
    } catch (e) {
      if (e instanceof AiQuotaError) {
        if (e.window === "global") {
          throw new HttpsError("resource-exhausted", "المساعد الذكي وصل للحد اليومي المشترك. يرجع يشتغل غداً بإذن الله.");
        }
        throw new HttpsError("resource-exhausted", "تجاوزت الحد المسموح من الأسئلة حالياً. حاول لاحقاً.");
      }
      logger.error("quota check failed", { uid, message: e && e.message });
      throw new HttpsError("internal", "تعذّر التحقق من الحد المسموح.");
    }

    // البحث على الإنترنت: يُفعَّل فقط للميزات المسموحة وطالما العدّاد الشهري العام أقل من الحد.
    // لو تعذّرت قراءة العدّاد يُمنع البحث (المساعد يجاوب بدونه) كي لا نقترب من الحد المجاني.
    const searchRef = db.doc(`aiUsage/${searchDocId(new Date())}`);
    if (input.canSearch) {
      try {
        const s = await searchRef.get();
        input = { ...input, search: searchAllowed(s.exists ? Number(s.data().count) || 0 : 0) };
      } catch (e) {
        logger.warn("search counter read failed, search off", { message: e && e.message });
      }
    }

    const result = await callGemini({ apiKey: String(GEMINI_API_KEY.value() || "").trim(), input });
    const searchQueries = result.searchQueries || 0;
    if (searchQueries > 0) {
      try {
        await searchRef.set({ count: FieldValue.increment(searchQueries), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      } catch (e) {
        logger.error("search counter write failed", { message: e && e.message });
      }
    }
    if (!result.text) {
      logger.warn("gemini unavailable", { uid, feature: input.feature, status: result.status });
      throw new HttpsError("unavailable", "المساعد الذكي غير متاح الآن.");
    }

    // فلتر جرعات الأنسولين على الخادم (يعمل حتى لو تجاوز المتصفح قواعده)
    const guarded = guardReply(result.text, input.feature);
    if (guarded.blocked) logger.warn("gemini reply blocked by dose filter", { uid, feature: input.feature });

    logger.info("gemini ok", {
      uid,
      feature: input.feature,
      model: result.model,
      tokens: result.usage ? result.usage.totalTokenCount : null,
      searchQueries,
    });

    // مراجع PubMed: محادثة ولي الأمر + حسابات داخلية فقط. الموضوع يُطابَق محلياً من آخر رسالة،
    // ولا يخرج لـ NCBI إلا استعلام ثابت من قائمة مواضيع (لا نص مستخدم ولا بيانات طفل).
    // الروابط تُعاد للواجهة فقط ولا تُمرَّر للنموذج. أي فشل = ردّ بلا مراجع.
    let references = [];
    if (input.feature === "parent_chat" && isInternalAiUid(uid) && !guarded.blocked) {
      try {
        const last = input.contents[input.contents.length - 1];
        const topic = matchTopic(last && last.parts && last.parts[0] && last.parts[0].text);
        if (topic) references = await searchPubMed({ apiKey: String(NCBI_API_KEY.value() || "").trim(), topic });
      } catch (e) {
        logger.warn("pubmed failed", { message: e && e.message });
      }
    }
    return { text: guarded.text, model: result.model, searched: searchQueries > 0, references };
  }
);

// ─────────────────────────────────────────────────────────────────────
// searchUsdaFood — بحث USDA FoodData Central (أدمن فقط)
//   الطلب: { query }   الردّ: { candidates:[...], totalHits }
//   مرشّحات للمراجعة فقط؛ لا كتابة في المكتبة. المفتاح لا يصل للمتصفح.
// ─────────────────────────────────────────────────────────────────────
exports.searchUsdaFood = onCall(
  { secrets: [USDA_API_KEY], timeoutSeconds: 30, memory: "256MiB", maxInstances: 3, enforceAppCheck: true },
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "يجب تسجيل الدخول.");
    const uid = request.auth.uid;
    const userSnap = await db.doc(`users/${uid}`).get();
    if (!userSnap.exists || userSnap.data().role !== "admin") {
      throw new HttpsError("permission-denied", "للأدمن فقط.");
    }
    const q = cleanQuery(request.data && request.data.query);
    if (!q) throw new HttpsError("invalid-argument", "اكتب اسم الصنف (حرفان على الأقل).");

    // حدّ بسيط لحماية الحصة: 60 بحث/ساعة لكل أدمن
    try {
      const ref = db.doc(`aiUsage/usda_${uid}`);
      const hourKey = new Date().toISOString().slice(0, 13);
      await db.runTransaction(async (tx) => {
        const s = await tx.get(ref);
        const d = s.exists ? s.data() : {};
        const count = d.hourKey === hourKey ? (d.count || 0) : 0;
        if (count >= 60) throw new HttpsError("resource-exhausted", "كثرة بحث، حاول بعد قليل.");
        tx.set(ref, { hourKey, count: count + 1 });
      });
    } catch (e) {
      if (e instanceof HttpsError) throw e;
      logger.error("usda quota failed", { message: e && e.message });
      throw new HttpsError("internal", "تعذّر التحقق من الحد.");
    }

    const r = await searchUsda({ apiKey: String(USDA_API_KEY.value() || "").trim(), query: q });
    if (r.error) {
      logger.warn("usda search failed", { error: r.error });
      throw new HttpsError("unavailable", "خدمة USDA غير متاحة الآن.");
    }
    logger.info("usda ok", { count: r.candidates.length });
    return { candidates: r.candidates, totalHits: r.totalHits };
  }
);

// ─────────────────────────────────────────────────────────────────────
// deleteChild — حذف طفل حذفًا متسلسلًا كاملًا (#84 شريحة 1)
//   الطلب: { childId }   الردّ: { deleted, resumed, counts }
//   الملكية من uid الطالب نفسه؛ لا واجهة بعد (شريحة 2). حذف فوري نهائي
//   بعد تأكيد الواجهة بكتابة الاسم. لا أسماء ولا بيانات صحية في السجلات.
// ─────────────────────────────────────────────────────────────────────
exports.deleteChild = onCall(
  { timeoutSeconds: 540, memory: "512MiB", maxInstances: 3, enforceAppCheck: true },
  async (request) => {
    try {
      const result = await deleteChildCascade(
        {
          db,
          bucket: currentBucket(),
          serverTimestamp: () => FieldValue.serverTimestamp(),
        },
        { uid: request.auth ? request.auth.uid : null, data: request.data || {} }
      );
      logger.info("child deleted", { resumed: result.resumed, counts: result.counts });
      return result;
    } catch (e) {
      if (e instanceof DeleteChildError) throw new HttpsError(e.code, e.message);
      logger.error(`deleteChild failed: ${e && e.message}`);
      throw new HttpsError("internal", "تعذّر إتمام الحذف. أعد المحاولة وسيكمل من حيث توقف.");
    }
  }
);

// ─────────────────────────────────────────────────────────────────────
// deleteAccount — حذف حساب ولي الأمر كاملًا (#84 شريحة 3)
//   بلا معاملات من العميل؛ uid من الجلسة، وإعادة مصادقة حديثة (auth_time
//   خلال 10 دقائق) شرط خادمي. الأطفال ثم بيانات الحساب ثم Auth أخيرًا.
// ─────────────────────────────────────────────────────────────────────
exports.deleteAccount = onCall(
  { timeoutSeconds: 540, memory: "512MiB", maxInstances: 3, enforceAppCheck: true },
  async (request) => {
    try {
      const result = await deleteParentAccount(
        {
          db,
          bucket: currentBucket(),
          authAdmin: getAuth(),
          serverTimestamp: () => FieldValue.serverTimestamp(),
          deleteField: () => FieldValue.delete(),
        },
        {
          uid: request.auth ? request.auth.uid : null,
          authTime: request.auth && request.auth.token ? request.auth.token.auth_time : null,
        }
      );
      logger.info("parent account deleted", { counts: result.counts });
      return result;
    } catch (e) {
      if (e instanceof DeleteChildError) throw new HttpsError(e.code, e.message);
      logger.error(`deleteAccount failed: ${e && e.message}`);
      throw new HttpsError("internal", "تعذّر إتمام حذف الحساب. أعد المحاولة وسيكمل من حيث توقف.");
    }
  }
);

// ─────────────────────────────────────────────────────────────────────
// deleteDoctorAccount — حذف حساب الطبيب (#84 شريحة 4)
//   بلا معاملات من العميل؛ uid من الجلسة، وإعادة مصادقة حديثة شرط خادمي.
//   ينزع الربط من الأطفال ولا يمس سجلاتهم؛ Auth أخيرًا.
// ─────────────────────────────────────────────────────────────────────
exports.deleteDoctorAccount = onCall(
  { timeoutSeconds: 540, memory: "512MiB", maxInstances: 3, enforceAppCheck: true },
  async (request) => {
    try {
      const result = await deleteDoctorAccount(
        {
          db,
          authAdmin: getAuth(),
          serverTimestamp: () => FieldValue.serverTimestamp(),
          deleteField: () => FieldValue.delete(),
        },
        {
          uid: request.auth ? request.auth.uid : null,
          authTime: request.auth && request.auth.token ? request.auth.token.auth_time : null,
        }
      );
      logger.info("doctor account deleted", { counts: result.counts });
      return result;
    } catch (e) {
      if (e instanceof DeleteChildError) throw new HttpsError(e.code, e.message);
      logger.error(`deleteDoctorAccount failed: ${e && e.message}`);
      throw new HttpsError("internal", "تعذّر إتمام حذف الحساب. أعد المحاولة وسيكمل من حيث توقف.");
    }
  }
);
