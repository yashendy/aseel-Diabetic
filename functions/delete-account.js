"use strict";

/**
 * حذف حساب ولي الأمر كاملًا (#84 شريحة 3) — منطق قابل للاختبار بتبعيات محقونة.
 *
 * الترتيب: كل الأطفال (deleteChildCascade) ← دعوات شريك الرعاية الصادرة
 * والمستلمة ← نزع دور شريك الرعاية عند أسر أخرى ← طلبات/اقتراحات باسمه ←
 * aiUsage ← وثيقتا parents وusers ← حساب Auth أخيرًا تمامًا.
 * كل خطوة idempotent: إعادة الاستدعاء بعد انقطاع تكمل ما تبقى.
 *
 * الملكية: uid من الطالب نفسه فقط، بلا معامل من العميل. حسابات الطبيب
 * والأدمن مرفوضة هنا (حذف الطبيب شريحة 4). إعادة مصادقة حديثة إلزامية:
 * auth_time خلال 10 دقائق.
 *
 * ما يبقى عمدًا: سجل تدقيق بلا اسم ولا uid صريح ولا بيانات صحية،
 * وعدّادات aiUsage العالمية المجمعة بلا uid.
 */

const crypto = require("node:crypto");
const { deleteChildCascade, DeleteChildError } = require("./delete-child");

const MAX_AUTH_AGE_SECONDS = 10 * 60;

function hashUid(uid) {
  return crypto.createHash("sha256").update(`parent-account/${uid}`).digest("hex");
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

/**
 * @param {{db:object, bucket:object, authAdmin:object, serverTimestamp:Function,
 *          deleteField:Function, now:Function}} deps
 * @param {{uid:string|null, authTime:number|null}} req  authTime بالثواني
 */
async function deleteParentAccount(deps, { uid, authTime }) {
  const { db, bucket, authAdmin, serverTimestamp, deleteField } = deps;
  const now = deps.now || (() => Date.now());
  if (!uid) throw new DeleteChildError("unauthenticated", "يجب تسجيل الدخول.");
  if (!authTime || now() / 1000 - authTime > MAX_AUTH_AGE_SECONDS) {
    throw new DeleteChildError(
      "failed-precondition",
      "لأمان حسابك، أعد إدخال كلمة السر ثم حاول حذف الحساب من جديد."
    );
  }

  // رفض أدوار أخرى: حذف الطبيب شريحة لاحقة بمنطق مختلف، والأدمن لا يحذف نفسه هنا.
  const userSnap = await db.doc(`users/${uid}`).get();
  const role = userSnap.exists
    ? String((userSnap.data() || {}).role || (userSnap.data() || {}).rule || "parent").toLowerCase()
    : "parent";
  if (role !== "parent") {
    throw new DeleteChildError("permission-denied", "حذف هذا النوع من الحسابات غير متاح من هنا.");
  }

  const jobRef = db.doc(`deletionJobs/${hashUid(uid)}`);
  await jobRef.set(
    { type: "parent-account", status: "running", startedAt: serverTimestamp() },
    { merge: true }
  );

  const counts = { children: 0, files: 0, subcollectionDocs: 0, links: 0, caregiverLinks: 0 };

  // 1) كل الأطفال بحذف متسلسل كامل
  const kidsSnap = await db.collection(`parents/${uid}/children`).get();
  for (const kid of kidsSnap.docs) {
    const r = await deleteChildCascade(
      { db, bucket, serverTimestamp },
      { uid, data: { childId: kid.ref.id } }
    );
    counts.children += 1;
    counts.files += r.counts.files;
    counts.subcollectionDocs += r.counts.subcollectionDocs;
    counts.links += r.counts.links;
  }

  // 2) نزع دوره كشريك رعاية من وثائق أطفال أسر أخرى، عبر دعواته المستلمة
  //    (استعلام collection-group على caregivers.<uid>.role يحتاج فهرسًا لكل uid،
  //    فالدعوات هي المصدر العملي؛ إن حذفها ولي الأمر من قبل يبقى المفتاح معطلًا
  //    بحذف Auth ولا يمنح أي وصول)
  const redeemed = await db.collection("caregiverInvites").where("redeemedBy", "==", uid).get();
  const seen = new Set();
  for (const inv of redeemed.docs) {
    const d = inv.data() || {};
    if (!d.parentId || !d.childId || d.parentId === uid) continue;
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

  // 3) دعوات شريك الرعاية: الصادرة منه والمستلمة باسمه
  counts.links += await deleteQueryDocs(db, db.collection("caregiverInvites").where("parentId", "==", uid));
  counts.links += await deleteQueryDocs(db, db.collection("caregiverInvites").where("redeemedBy", "==", uid));

  // 4) طلبات أغذية/اقتراحات باسمه
  for (const name of ["foodRequests", "featureSuggestions"]) {
    counts.links += await deleteQueryDocs(
      db, db.collection(`admin/global/${name}`).where("requestedByUid", "==", uid));
  }

  // 5) حصص الذكاء الاصطناعي الخاصة به (العالمية المجمعة تبقى)
  await db.doc(`aiUsage/${uid}`).delete();
  await db.doc(`aiUsage/usda_${uid}`).delete();

  // 6) وثيقتا parents (بأي مجموعات فرعية متبقية) وusers
  const parentRef = db.doc(`parents/${uid}`);
  for (const col of await parentRef.listCollections()) {
    await db.recursiveDelete(col);
  }
  await parentRef.delete();
  // رموز أجهزة الإشعارات (مجموعة فرعية لا تُحذف بحذف وثيقة users)
  await db.recursiveDelete(db.collection(`users/${uid}/pushTokens`));
  await db.doc(`users/${uid}`).delete();

  // سجل تدقيق بلا اسم ولا uid صريح ولا بيانات صحية
  await db.doc(`deletionAudit/${hashUid(uid)}`).set({
    type: "parent-account",
    deletedAt: serverTimestamp(),
    counts,
  });
  await jobRef.delete();

  // 7) حساب Auth أخيرًا تمامًا؛ غيابه يعني اكتمل حذف سابق
  try {
    await authAdmin.deleteUser(uid);
  } catch (e) {
    if (!e || e.code !== "auth/user-not-found") throw e;
  }

  return { deleted: true, counts };
}

module.exports = { deleteParentAccount, MAX_AUTH_AGE_SECONDS };
