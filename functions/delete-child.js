"use strict";

/**
 * حذف طفل حذفًا متسلسلًا كاملًا (#84 شريحة 1) — منطق قابل للاختبار بتبعيات محقونة.
 *
 * الترتيب (خطة #84 قسم 3): مرفقات Storage ← المجموعات الفرعية ← الروابط الخارجية
 * (فهرس الطبيب، دعوات شريك الرعاية، طلبات/اقتراحات تحمل childId) ← وثيقة الطفل.
 * كل خطوة idempotent: إعادة الاستدعاء بعد انقطاع تكمل ما تبقى وتنجح.
 *
 * الملكية: parentId يؤخذ من uid الطالب نفسه، لا من العميل. إن أرسل العميل
 * parentId مختلفًا يُرفض صراحة. لا طبيب ولا شريك رعاية ولا أدمن عبر هذه الدالة.
 *
 * لا تُسجَّل أسماء ولا بيانات صحية: سجل التدقيق فيه نوع الحذف وتوقيته وعدد
 * الوثائق/الملفات وhash أحادي الاتجاه للمعرف فقط.
 */

const crypto = require("node:crypto");
const { doctorOf } = require("./logic");

// المجموعات الفرعية المعروفة (خطة #84 قسم 1)؛ أي مجموعة أخرى مكتشفة بـ
// listCollections تُحذف أيضًا حتى لا يبقى شيء يتيم لو أُضيفت مجموعة مستقبلًا.
const KNOWN_SUBCOLLECTIONS = [
  "measurements", "meals", "presetMeals", "basalLogs", "ketones",
  "labs", "visits", "lab_orders", "regimen_history", "private",
];

class DeleteChildError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // unauthenticated | permission-denied | invalid-argument | not-found
  }
}

function hashId(parentId, childId) {
  return crypto.createHash("sha256").update(`${parentId}/${childId}`).digest("hex");
}

function validChildId(childId) {
  return typeof childId === "string"
    && childId.length >= 1 && childId.length <= 200
    && !childId.includes("/") && childId !== "." && childId !== "..";
}

async function countDocs(colRef) {
  if (typeof colRef.count === "function") {
    const snap = await colRef.count().get();
    return snap.data().count || 0;
  }
  const snap = await colRef.get();
  return snap.size;
}

// حذف وثائق استعلام بدفعات (≤500 عملية في الدفعة)؛ يعيد العدد المحذوف.
async function deleteQueryDocs(db, query, filter) {
  const snap = await query.get();
  const docs = snap.docs.filter((d) => !filter || filter(d.data() || {}));
  for (let i = 0; i < docs.length; i += 450) {
    const batch = db.batch();
    docs.slice(i, i + 450).forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
  return docs.length;
}

/**
 * @param {{db: object, bucket: object, serverTimestamp: Function}} deps
 * @param {{uid: string|null, data: object}} req
 * @returns {Promise<{deleted: true, resumed: boolean, counts: object}>}
 */
async function deleteChildCascade({ db, bucket, serverTimestamp }, { uid, data }) {
  if (!uid) throw new DeleteChildError("unauthenticated", "يجب تسجيل الدخول.");
  const childId = data && data.childId;
  if (!validChildId(childId)) {
    throw new DeleteChildError("invalid-argument", "معرّف الطفل غير صالح.");
  }
  if (data.parentId != null && data.parentId !== uid) {
    throw new DeleteChildError("permission-denied", "لا يمكنك حذف طفل لا تملكه.");
  }
  const parentId = uid;
  const childRef = db.doc(`parents/${parentId}/children/${childId}`);
  const childSnap = await childRef.get();
  const child = childSnap.exists ? childSnap.data() : null;
  const resumed = !childSnap.exists;

  // وثيقة حالة حذف مؤقتة: تتبع التقدم وتمنع تعارض حذفين، وتُحذف عند الاكتمال.
  const jobRef = db.doc(`deletionJobs/${hashId(parentId, childId)}`);
  await jobRef.set(
    { type: "child", status: "running", startedAt: serverTimestamp() },
    { merge: true }
  );

  const counts = { files: 0, subcollectionDocs: 0, links: 0 };

  // 1) مرفقات Storage تحت بادئة الطفل كلها
  const prefix = `parents/${parentId}/children/${childId}/`;
  const [files] = await bucket.getFiles({ prefix });
  counts.files = files.length;
  if (files.length) await bucket.deleteFiles({ prefix });

  // 2) المجموعات الفرعية: المعروفة + أي مكتشفة فعليًا
  const discovered = (await childRef.listCollections()).map((c) => c.id);
  const subcollections = [...new Set([...KNOWN_SUBCOLLECTIONS, ...discovered])];
  for (const name of subcollections) {
    const colRef = childRef.collection(name);
    counts.subcollectionDocs += await countDocs(colRef);
    await db.recursiveDelete(colRef);
  }

  // 3) الروابط الخارجية
  // فهرس الطبيب: من ربط الوثيقة إن وُجدت، وبحث collection-group احتياطيًا
  // (حالة الاستئناف بعد حذف الوثيقة) مع فلترة parentId في الكود.
  const doctorId = doctorOf(child);
  if (doctorId) {
    await db.doc(`doctors/${doctorId}/patients/${childId}`).delete();
    counts.links += 1;
  }
  counts.links += await deleteQueryDocs(
    db,
    db.collectionGroup("patients").where("childId", "==", childId),
    (d) => d.parentId === parentId
  );
  // دعوات شريك الرعاية لهذا الطفل (فيها اسمه): استعلام بـparentId وفلترة childId
  counts.links += await deleteQueryDocs(
    db,
    db.collection("caregiverInvites").where("parentId", "==", parentId),
    (d) => d.childId === childId
  );
  // طلبات أغذية/اقتراحات تحمل childId هذا الطفل (ترجيح الخطة: حذف ما يحمله صراحة)
  for (const name of ["foodRequests", "featureSuggestions"]) {
    counts.links += await deleteQueryDocs(
      db,
      db.collection(`admin/global/${name}`).where("childId", "==", childId),
      (d) => d.requestedByUid == null || d.requestedByUid === parentId
    );
  }

  // طفل غير موجود أصلًا ولا بقايا له: خطأ واضح لا نجاح صامت
  const nothingExisted = resumed
    && counts.files === 0 && counts.subcollectionDocs === 0 && counts.links === 0;
  if (nothingExisted) {
    await jobRef.delete();
    throw new DeleteChildError("not-found", "الطفل غير موجود.");
  }

  // 4) وثيقة الطفل نفسها أخيرًا (حذفها يطلق trigger الفهرس أيضًا، بلا ضرر)
  await childRef.delete();

  // سجل تدقيق بلا اسم ولا uid صريح ولا بيانات صحية
  await db.doc(`deletionAudit/${hashId(parentId, childId)}`).set({
    type: "child",
    deletedAt: serverTimestamp(),
    counts,
    resumed,
  });
  await jobRef.delete();

  return { deleted: true, resumed, counts };
}

module.exports = { deleteChildCascade, DeleteChildError, KNOWN_SUBCOLLECTIONS, validChildId };
