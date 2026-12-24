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
 * notifyOutOfRange / notifyReviewDue:
 *   إشعارات تنبيه (تذكير فقط) لولي الأمر ومقدمي الرعاية، حتى والتطبيق مقفول.
 *   الطبيب لا يستلم أبدًا. النص بلا أرقام ولا أسماء (functions/push-logic.js).
 *
 * ملاحظة خصوصية: لا نسجّل أسماء الأطفال ولا نصوص المحادثات في السجلات.
 */

const { onDocumentWritten, onDocumentCreated } = require("firebase-functions/v2/firestore");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const { setGlobalOptions } = require("firebase-functions/v2");
const logger = require("firebase-functions/logger");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");
const { getAuth } = require("firebase-admin/auth");
const { getMessaging } = require("firebase-admin/messaging");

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
const push = require("./push-logic");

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

// ─────────────────────────────────────────────────────────────────────
// إشعارات التنبيه (FCM). تذكير فقط وليس جهاز إنذار.
//   رموز الأجهزة: users/{uid}/pushTokens/{id} (يكتبها صاحبها بموافقته على جهازه)
//   حالة الحد: parents/{pid}/children/{cid}/private/pushState (الخادم وحده)
// ─────────────────────────────────────────────────────────────────────

// يحجز الإرسال بمعاملة لمنع التكرار؛ يرجع true لو يجوز الإرسال الآن
async function claimPush(stateRef, kind, key, nowMs) {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(stateRef);
    const s = snap.exists ? snap.data() : {};
    if (kind === "out") {
      if (!push.capAllows(s.lastOut, nowMs)) return false;
      tx.set(stateRef, { ...s, lastOut: nowMs });
      return true;
    }
    const field = kind === "visit" || kind === "lab" ? kind : "review";
    const map = { ...(s[field] || {}) };
    if (map[key]) return false;
    map[key] = nowMs;
    const keep = Object.keys(map).sort().slice(-12); // حالة صغيرة
    tx.set(stateRef, { ...s, [field]: Object.fromEntries(keep.map((k) => [k, map[k]])) });
    return true;
  });
}

// أجهزة المستلمين التي فعّلت هذا النوع وخارج ساعات الهدوء
async function pushTargets(uids, kind, nowMs) {
  const targets = [];
  for (const uid of uids) {
    const snap = await db.collection(`users/${uid}/pushTokens`).get();
    snap.forEach((d) => {
      const t = d.data();
      if (push.tokenWants(t, kind, nowMs)) targets.push({ ref: d.ref, token: t.token });
    });
  }
  return targets;
}

// بيانات فقط (النوع والوسم)؛ الـ Service Worker يبني النص الآمن محليًا
async function sendPush(targets, kind) {
  let sent = 0, removed = 0;
  for (let i = 0; i < targets.length; i += 500) {
    const chunk = targets.slice(i, i + 500);
    const res = await getMessaging().sendEachForMulticast({
      tokens: chunk.map((t) => t.token),
      data: { type: kind, tag: `aseel-${kind}` },
      webpush: { headers: { Urgency: "high", TTL: "3600" } },
    });
    for (let j = 0; j < res.responses.length; j++) {
      const r = res.responses[j];
      if (r.success) { sent++; continue; }
      if (push.isDeadTokenError(r.error && r.error.code)) {
        await chunk[j].ref.delete().catch(() => {});
        removed++;
      }
    }
  }
  return { sent, removed };
}

// حالة هبوط حاد مفتوحة (للخادم فقط: لا قواعد تسمح للعميل بها، فهي مرفوضة افتراضيًا)
const episodeRef = (parentId, childId) => db.doc(`severeEpisodes/${parentId}__${childId}`);

async function sendSevere(parentId, childId) {
  const childSnap = await db.doc(`parents/${parentId}/children/${childId}`).get();
  if (!childSnap.exists) return null;
  // الجميع يستلم (حتى صاحب القراءة): هو من عليه القياس أو التصحيح
  const uids = push.recipientsOf(parentId, childSnap.data(), null);
  const targets = await pushTargets(uids, "severe", Date.now());
  if (!targets.length) return { sent: 0, removed: 0, recipients: uids.length };
  return sendPush(targets, "severe");
}

exports.notifyOutOfRange = onDocumentCreated(
  "parents/{parentId}/children/{childId}/measurements/{measurementId}",
  async (event) => {
    const m = event.data && event.data.data();
    const nowMs = Date.now();
    const { parentId, childId } = event.params;
    const epRef = episodeRef(parentId, childId);

    // 1) قياس/علاج أحدث يقفل حالة الهبوط الحاد المفتوحة
    const epSnap = await epRef.get();
    if (epSnap.exists && epSnap.data().open === true &&
        push.closesSevere(m, epSnap.data().readingMs)) {
      await epRef.set({ open: false, closedMs: nowMs, closedBy: "reading" }, { merge: true });
      logger.info("severe closed by newer reading");
    }

    // 2) هبوط حاد جديد: تنبيه فوري ثم تذكير كل 15 دقيقة (يتخطى ساعات الهدوء وحد الساعتين)
    if (push.isSevereLow(m, nowMs)) {
      await epRef.set({
        parentId, childId, open: true, openedMs: nowMs, readingMs: push.whenMs(m),
        lastSentMs: nowMs, reminders: 0,
      });
      const r = await sendSevere(parentId, childId);
      // حتى لا يلحقه تنبيه "خارج المدى" العادي مباشرة
      await db.doc(`parents/${parentId}/children/${childId}/private/pushState`)
        .set({ lastOut: nowMs }, { merge: true });
      logger.info("severe alert sent", r);
      return;
    }

    if (!push.shouldAlertOut(m, nowMs)) { logger.info("out skipped: not alertable"); return; }

    const childRef = db.doc(`parents/${parentId}/children/${childId}`);
    const childSnap = await childRef.get();
    if (!childSnap.exists) { logger.info("out skipped: child missing"); return; }

    const uids = push.recipientsOf(parentId, childSnap.data(), m.createdBy);
    const targets = await pushTargets(uids, "out", nowMs);
    if (!targets.length) { logger.info("out skipped: no recipients with tokens", { recipients: uids.length }); return; }

    const ok = await claimPush(childRef.collection("private").doc("pushState"), "out", "", nowMs);
    if (!ok) { logger.info("out alert capped"); return; }

    const r = await sendPush(targets, "out");
    logger.info("out alert sent", r); // بلا معرّفات ولا قيم
  }
);

// تذكير الهبوط الحاد كل 15 دقيقة (يُفحص كل دقيقة) حتى قياس/تصحيح أو 8 تذكيرات
exports.severeLowReminders = onSchedule(
  { schedule: "every 1 minutes", timeZone: "UTC", timeoutSeconds: 120, memory: "256MiB" },
  async () => {
    const snap = await db.collection("severeEpisodes").where("open", "==", true).limit(200).get();
    let sent = 0, closed = 0;
    for (const d of snap.docs) {
      const nowMs = Date.now();
      // حجز ذرّي: لا يُرسل تذكير مرتين لو تداخل تشغيلان
      const step = await db.runTransaction(async (tx) => {
        const cur = await tx.get(d.ref);
        const ep = cur.exists ? cur.data() : null;
        const st = push.severeStep(ep, nowMs);
        if (st === "send") tx.update(d.ref, { lastSentMs: nowMs, reminders: (ep.reminders || 0) + 1 });
        else if (st === "close") tx.update(d.ref, { open: false, closedMs: nowMs, closedBy: "limit" });
        return { st, ep };
      });
      if (step.st === "close") { closed++; continue; }
      if (step.st !== "send") continue;
      const r = await sendSevere(step.ep.parentId, step.ep.childId);
      if (r === null) { await d.ref.update({ open: false, closedMs: nowMs, closedBy: "child-missing" }); closed++; continue; }
      sent++;
    }
    logger.info("severe reminders tick", { open: snap.size, sent, closed });
  }
);

// تذكير الجرعة القاعدية: بعد الموعد بـ10 دقائق ثم كل 5 دقائق لحد التسجيل (12 تذكيرًا كحد أقصى)
const basalTaken = async (parentId, childId, date) => {
  const s = await db.doc(`parents/${parentId}/children/${childId}/basalLogs/${date}`).get();
  return s.exists && s.data().taken === true;
};

async function sendBasal(parentId, childId, kind = "basal") {
  const childSnap = await db.doc(`parents/${parentId}/children/${childId}`).get();
  if (!childSnap.exists) return null;
  const uids = push.recipientsOf(parentId, childSnap.data(), null);
  const targets = await pushTargets(uids, kind, Date.now());
  return targets.length ? sendPush(targets, kind) : { sent: 0, removed: 0, recipients: uids.length };
}

// تأكيد تسجيل الجرعة: يصل للجميع (بمن فيهم من سجّل) عند أول تسجيل لجرعة اليوم
exports.notifyBasalLogged = onDocumentWritten(
  "parents/{parentId}/children/{childId}/basalLogs/{date}",
  async (event) => {
    const before = event.data && event.data.before && event.data.before.exists ? event.data.before.data() : null;
    const after = event.data && event.data.after && event.data.after.exists ? event.data.after.data() : null;
    const { parentId, childId, date } = event.params;
    if (!push.shouldConfirmBasal(before, after, date, Date.now(), push.BASAL_TZ)) return;
    const r = await sendBasal(parentId, childId, "basalDone");
    logger.info("basal logged confirmation", { sent: r ? r.sent : 0, removed: r ? r.removed : 0 });
  }
);

exports.basalReminders = onSchedule(
  { schedule: "every 1 minutes", timeZone: "UTC", timeoutSeconds: 120, memory: "256MiB" },
  async () => {
    const nowMs = Date.now();
    // 1) فتح حالات الأطفال الذين بلغ موعد جرعتهم + 10 دقائق ولم تُسجَّل جرعة اليوم
    const win = push.basalWindow(nowMs, push.BASAL_TZ);
    const times = [...new Set(win.map((w) => w.hhmm))];
    const snap = await db.collectionGroup("children").where("basalTime", "in", times).get();
    let opened = 0;
    for (const d of snap.docs) {
      if (!d.ref.parent.parent) continue;
      const w = win.find((x) => x.hhmm === push.cleanBasalTime(d.data().basalTime));
      if (!w) continue;
      const parentId = d.ref.parent.parent.id, childId = d.id;
      if (await basalTaken(parentId, childId, w.date)) continue;
      try {
        await db.doc(`basalEpisodes/${w.date}__${parentId}__${childId}`).create({
          parentId, childId, date: w.date, open: true, openedMs: nowMs, lastSentMs: 0, reminders: 0,
        });
        opened++;
      } catch (e) { /* الحالة موجودة أصلًا: لا تُفتح مرتين */ }
    }
    // 2) إرسال/إقفال الحالات المفتوحة
    const open = await db.collection("basalEpisodes").where("open", "==", true).limit(200).get();
    let sent = 0, closed = 0;
    for (const d of open.docs) {
      const ep0 = d.data();
      const taken = await basalTaken(ep0.parentId, ep0.childId, ep0.date);
      const step = await db.runTransaction(async (tx) => {
        const cur = await tx.get(d.ref);
        const ep = cur.exists ? cur.data() : null;
        const st = push.basalStep(ep, taken, nowMs);
        if (st === "send") tx.update(d.ref, { lastSentMs: nowMs, reminders: (ep.reminders || 0) + 1 });
        else if (st === "close") tx.update(d.ref, { open: false, closedMs: nowMs, closedBy: taken ? "logged" : "limit" });
        return st;
      });
      if (step === "close") { closed++; continue; }
      if (step !== "send") continue;
      const r = await sendBasal(ep0.parentId, ep0.childId);
      if (r === null) { await d.ref.update({ open: false, closedMs: nowMs, closedBy: "child-missing" }); closed++; continue; }
      sent++;
    }
    logger.info("basal reminders tick", { matched: snap.size, opened, open: open.size, sent, closed });
  }
);

// تنظيف يومي لسجلات الطوارئ المقفولة القديمة (للخادم فقط). لا يلمس أي سجل مفتوح، ويحذف على دفعات
async function purgeExpiredEpisodes(name, nowMs) {
  const keep = push.EPISODE_RETENTION_MS[name];
  const cutoff = nowMs - keep;
  let deleted = 0;
  for (let round = 0; round < 20; round++) {
    // closedMs لا يوجد إلا بعد القفل، فالمفتوح لا يظهر في هذا الاستعلام أصلًا
    const snap = await db.collection(name).where("closedMs", "<", cutoff).limit(400).get();
    if (snap.empty) break;
    const batch = db.batch();
    let n = 0;
    for (const d of snap.docs) {
      if (!push.episodeExpired(name, d.data(), nowMs)) continue; // حماية ثانية قبل الحذف
      batch.delete(d.ref);
      n++;
    }
    if (!n) break;
    await batch.commit();
    deleted += n;
    if (snap.size < 400) break;
  }
  return deleted;
}

// يوميًا 00:30 UTC = 03:30 بتوقيت الكويت
exports.cleanupEpisodes = onSchedule(
  { schedule: "30 0 * * *", timeZone: "UTC", timeoutSeconds: 300, memory: "256MiB" },
  async () => {
    const nowMs = Date.now();
    const severe = await purgeExpiredEpisodes("severeEpisodes", nowMs);
    const basal = await purgeExpiredEpisodes("basalEpisodes", nowMs);
    logger.info("episodes cleanup", { severe, basal }); // أعداد فقط
  }
);

// يوميًا 07:00 UTC = 10:00 بتوقيت الكويت (نفس "من 10:00" في js/alerts.js)
// تذكير زيارة الدكتور (قبل موعد المتابعة بيوم) والتحاليل الدورية (قبل الاستحقاق بشهر)، 09:00 بتوقيت الكويت
exports.notifyVisitsAndLabsDue = onSchedule(
  { schedule: "0 6 * * *", timeZone: "UTC", timeoutSeconds: 300, memory: "256MiB" },
  async () => {
    const nowMs = Date.now();
    const today = push.localDate(nowMs, push.BASAL_TZ);
    const tomorrow = push.addDays(today, 1);
    let visitsSent = 0;
    let labsSent = 0;

    // 1) زيارات: موعد المتابعة القادمة = غدًا
    const visits = await db.collectionGroup("visits").where("followUpDate", "==", tomorrow).get();
    const seenVisitChildren = new Set();
    for (const v of visits.docs) {
      const childRef = v.ref.parent.parent;
      if (!childRef || !childRef.parent.parent || seenVisitChildren.has(childRef.path)) continue;
      seenVisitChildren.add(childRef.path);
      const parentId = childRef.parent.parent.id;
      const child = (await childRef.get()).data();
      if (!child) continue;
      const targets = await pushTargets(push.recipientsOf(parentId, child, null), "visit", nowMs);
      if (!targets.length) continue;
      if (!(await claimPush(childRef.collection("private").doc("pushState"), "visit", tomorrow, nowMs))) continue;
      visitsSent += (await sendPush(targets, "visit")).sent;
    }

    // 2) تحاليل: أطفال لهم فحص تاريخه ضمن نافذة التذكير، ثم نتأكد أنه الأحدث لتصنيفه
    const dates = push.labQueryDates(today);
    const hits = new Map();
    for (let i = 0; i < dates.length; i += 30) {
      const snap = await db.collectionGroup("labs").where("date", "in", dates.slice(i, i + 30)).get();
      snap.docs.forEach((d) => { if (d.ref.parent.parent) hits.set(d.ref.parent.parent.path, d.ref.parent.parent); });
    }
    for (const childRef of hits.values()) {
      if (!childRef.parent.parent) continue;
      const parentId = childRef.parent.parent.id;
      const labs = (await childRef.collection("labs").get()).docs.map((x) => x.data());
      const due = push.labsDueToday(push.latestLabDates(labs), today);
      if (!due.length) continue;
      const child = (await childRef.get()).data();
      if (!child) continue;
      const targets = await pushTargets(push.recipientsOf(parentId, child, null), "lab", nowMs);
      if (!targets.length) continue;
      const stateRef = childRef.collection("private").doc("pushState");
      let fresh = false;
      for (const item of due) {
        if (await claimPush(stateRef, "lab", item.key, nowMs)) fresh = true;
      }
      if (fresh) labsSent += (await sendPush(targets, "lab")).sent;
    }
    logger.info("visit/lab reminders done", { visits: visits.size, labChildren: hits.size, visitsSent, labsSent });
  }
);

exports.notifyReviewDue = onSchedule(
  { schedule: "0 7 * * *", timeZone: "UTC", timeoutSeconds: 300, memory: "256MiB" },
  async () => {
    const nowMs = Date.now();
    const today = new Date(nowMs).toISOString().slice(0, 10);
    const tomorrow = push.addDays(today, 1);
    const snap = await db.collectionGroup("children")
      .where("settingsReviewDate", "in", [today, tomorrow]).get();
    let sentTotal = 0;
    for (const d of snap.docs) {
      const child = d.data();
      const kind = push.reviewKind(child.settingsReviewDate, today);
      if (!kind || !d.ref.parent.parent) continue;
      const parentId = d.ref.parent.parent.id;
      const targets = await pushTargets(push.recipientsOf(parentId, child, null), "review", nowMs);
      if (!targets.length) continue;
      const key = `${child.settingsReviewDate}:${kind}`;
      if (!(await claimPush(d.ref.collection("private").doc("pushState"), "review", key, nowMs))) continue;
      sentTotal += (await sendPush(targets, "review")).sent;
    }
    logger.info("review reminders done", { children: snap.size, sent: sentTotal });
  }
);
