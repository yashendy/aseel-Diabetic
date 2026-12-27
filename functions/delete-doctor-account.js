"use strict";

/**
 * حذف حساب الطبيب (#84 شريحة 4) — منطق قابل للاختبار بتبعيات محقونة.
 *
 * الترتيب: نزع الربط من كل طفل مرتبط ← فهرس المرضى وأكواد الربط ←
 * دعوات شريك رعاية باسمه ونزع دوره عند أسر أخرى ← طلبات/اقتراحات باسمه ←
 * aiUsage الخاصة ← وثيقتا doctors وusers ← سجل تدقيق ← Auth أخيرًا تمامًا.
 * كل خطوة idempotent: إعادة الاستدعاء بعد انقطاع تكمل ما تبقى.
 *
 * قرار التصميم (يحتاج تأكيد ياسر قبل الدمج): تحاليل/زيارات/طلبات تحاليل
 * وملاحظات بروتوكول كتبها الطبيب داخل ملف الطفل تبقى جزءًا من سجل الطفل
 * الصحي عند أسرته، ولا تُحذف بيانات طفل بقرار طبيب. يُنزع الربط فقط،
 * ويبقى createdByUid/orderedByDoctorId كمعرف تاريخي لا يدل على شخص بعد
 * حذف الحساب. لا حذف لأي قياس/تحليل/زيارة داخل سجل طفل هنا إطلاقًا.
 *
 * الملكية: uid من الطالب نفسه فقط، بلا معامل من العميل. الحساب يجب أن
 * يكون طبيبًا (doctor أو doctor-pending) أو أخصائي تغذية (dietitian أو
 * dietitian-pending)؛ غيره مرفوض. خطوات الربط بالأطفال لا تجد شيئًا لأخصائي
 * التغذية فتمرّ بلا أثر؛ ما كتبه في مكتبة الأصناف يبقى (createdBy/updatedBy
 * وسجل التعديل) لأن المكتبة عامة. إعادة مصادقة
 * حديثة إلزامية: auth_time خلال 10 دقائق.
 *
 * اعتماد فهارس: استعلاما collection-group على children.assignedDoctor
 * وchildren.assignedDoctorInfo.uid — فهرساهما موجودان حيًا (لقطة ياسر
 * 2026-12-17 لصفحة فهارس Firestore). بدونهما يفشل الاستعلام بخطأ
 * FAILED_PRECONDITION واضح بدل حذف ناقص صامت.
 */

const crypto = require("node:crypto");
const { DeleteChildError } = require("./delete-child");
const { doctorOf } = require("./logic");
const { MAX_AUTH_AGE_SECONDS } = require("./delete-account");

function hashUid(uid) {
  return crypto.createHash("sha256").update(`doctor-account/${uid}`).digest("hex");
}

async function deleteQueryDocs(db, query) {
  const snap = await query.get();
  for (let i = 0; i < snap.docs.length; i += 450) {
    const batch = db.batch();
    snap.docs.slice(i, i + 450).forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
  return snap.docs.length;
}

function normalizedRole(data) {
  const raw = String((data && (data.role || data.rule)) || "").toLowerCase();
  return raw === "doctors" ? "doctor" : raw;
}

/**
 * @param {{db:object, authAdmin:object, serverTimestamp:Function,
 *          deleteField:Function, now:Function}} deps
 * @param {{uid:string|null, authTime:number|null}} req  authTime بالثواني
 */
async function deleteDoctorAccount(deps, { uid, authTime }) {
  const { db, authAdmin, serverTimestamp, deleteField } = deps;
  const now = deps.now || (() => Date.now());
  if (!uid) throw new DeleteChildError("unauthenticated", "يجب تسجيل الدخول.");
  if (!authTime || now() / 1000 - authTime > MAX_AUTH_AGE_SECONDS) {
    throw new DeleteChildError(
      "failed-precondition",
      "لأمان حسابك، أعد إدخال كلمة السر ثم حاول حذف الحساب من جديد."
    );
  }

  const jobRef = db.doc(`deletionJobs/${hashUid(uid)}`);

  // تحقق أن الحساب طبيب فعلًا. غياب وثيقة users مع وجود مهمة حذف جارية
  // يعني استئنافًا بعد حذف الوثائق وقبل حذف Auth، فيُسمح بالإكمال.
  const userSnap = await db.doc(`users/${uid}`).get();
  if (userSnap.exists) {
    const role = normalizedRole(userSnap.data() || {});
    if (!["doctor", "doctor-pending", "dietitian", "dietitian-pending"].includes(role)) {
      throw new DeleteChildError("permission-denied", "حذف هذا النوع من الحسابات غير متاح من هنا.");
    }
  } else if (!(await jobRef.get()).exists
    && !(await db.doc(`deletionAudit/${hashUid(uid)}`).get()).exists) {
    throw new DeleteChildError("permission-denied", "حذف هذا النوع من الحسابات غير متاح من هنا.");
  }

  await jobRef.set(
    { type: "doctor-account", status: "running", startedAt: serverTimestamp() },
    { merge: true }
  );

  const counts = { unlinkedChildren: 0, patientIndex: 0, linkCodes: 0, links: 0, caregiverLinks: 0 };

  // 1) نزع الربط من كل طفل مرتبط: بحثان collection-group (assignedDoctor
  //    وassignedDoctorInfo.uid) + فهرس المرضى كمصدر ثالث، مع إزالة التكرار
  //    والتحقق أن الطفل ما زال مرتبطًا بهذا الطبيب قبل لمسه. سجلات الطفل
  //    الفرعية لا تُلمس إطلاقًا.
  const childRefs = new Map();
  const collect = (snap) => snap.docs.forEach((d) => childRefs.set(d.ref.path, d.ref));
  collect(await db.collectionGroup("children").where("assignedDoctor", "==", uid).get());
  collect(await db.collectionGroup("children").where("assignedDoctorInfo.uid", "==", uid).get());
  const indexSnap = await db.collection(`doctors/${uid}/patients`).get();
  for (const entry of indexSnap.docs) {
    const e = entry.data() || {};
    if (e.parentId) {
      const path = `parents/${e.parentId}/children/${e.childId || entry.ref.id}`;
      if (!childRefs.has(path)) childRefs.set(path, db.doc(path));
    }
  }
  for (const ref of childRefs.values()) {
    const snap = await ref.get();
    if (!snap.exists || doctorOf(snap.data() || {}) !== uid) continue;
    await ref.update({
      assignedDoctor: null,
      assignedDoctorInfo: null,
      linkCode: null,
      sharingConsent: { doctor: false },
    });
    counts.unlinkedChildren += 1;
  }

  // 2) فهرس المرضى كله (فيه أسماء أطفال عند تفعيل الموافقة)
  counts.patientIndex = await deleteQueryDocs(db, db.collection(`doctors/${uid}/patients`));

  // 3) أكواد الربط الخاصة به (فيها اسمه ومركزه)
  counts.linkCodes = await deleteQueryDocs(db, db.collection("linkCodes").where("doctorId", "==", uid));

  // 4) إن كان شريك رعاية عند أسر أخرى: نزع مفتاحه من وثائق أطفالهم عبر
  //    دعواته المستلمة، ثم حذف الدعوات المستلمة باسمه (نفس قيد شريحة 3)
  const redeemed = await db.collection("caregiverInvites").where("redeemedBy", "==", uid).get();
  const seen = new Set();
  for (const inv of redeemed.docs) {
    const d = inv.data() || {};
    if (!d.parentId || !d.childId) continue;
    const key = `${d.parentId}/${d.childId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const ref = db.doc(`parents/${d.parentId}/children/${d.childId}`);
    const snap = await ref.get();
    if (snap.exists && (snap.data() || {}).caregivers && snap.data().caregivers[uid]) {
      await ref.update({ [`caregivers.${uid}`]: deleteField() });
      counts.caregiverLinks += 1;
    }
  }
  counts.links += await deleteQueryDocs(db, db.collection("caregiverInvites").where("redeemedBy", "==", uid));

  // 5) طلبات أغذية/اقتراحات باسمه
  for (const name of ["foodRequests", "featureSuggestions"]) {
    counts.links += await deleteQueryDocs(
      db, db.collection(`admin/global/${name}`).where("requestedByUid", "==", uid));
  }

  // 6) حصص الذكاء الاصطناعي الخاصة به (العالمية المجمعة تبقى)
  await db.doc(`aiUsage/${uid}`).delete();
  await db.doc(`aiUsage/usda_${uid}`).delete();

  // 7) وثيقتا doctors (بأي مجموعات فرعية متبقية) وusers
  const doctorRef = db.doc(`doctors/${uid}`);
  for (const col of await doctorRef.listCollections()) {
    await db.recursiveDelete(col);
  }
  await doctorRef.delete();
  await db.doc(`users/${uid}`).delete();

  // سجل تدقيق بلا اسم ولا uid صريح ولا بيانات صحية
  await db.doc(`deletionAudit/${hashUid(uid)}`).set({
    type: "doctor-account",
    deletedAt: serverTimestamp(),
    counts,
  });
  await jobRef.delete();

  // 8) حساب Auth أخيرًا تمامًا؛ غيابه يعني اكتمل حذف سابق
  try {
    await authAdmin.deleteUser(uid);
  } catch (e) {
    if (!e || e.code !== "auth/user-not-found") throw e;
  }

  return { deleted: true, counts };
}

module.exports = { deleteDoctorAccount };
