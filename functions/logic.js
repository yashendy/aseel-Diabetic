"use strict";

/**
 * منطق فهرس مرضى الطبيب (دوال نقية بدون اتصال بقاعدة البيانات).
 * القواعد هنا مطابقة لمنطق firestore.rules الحالي:
 *  - الطبيب المرتبط = assignedDoctor أو assignedDoctorInfo.uid
 *  - الموافقة تعتبر مفعّلة ما لم تكن false صراحةً أو خريطة فيها doctor == false
 */

function cleanId(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

// معرّف الطبيب المرتبط بالطفل (أو null)
function doctorOf(child) {
  if (!child) return null;
  return (
    cleanId(child.assignedDoctor) ||
    cleanId(child.assignedDoctorInfo && child.assignedDoctorInfo.uid)
  );
}

// هل مشاركة البيانات مع الطبيب مفعّلة؟
function consentActive(child) {
  if (!child) return false;
  // موافقة صريحة (opt-in): true أو {doctor: true} فقط
  const v = child.sharingConsent;
  if (v === true) return true;
  return !!(v && typeof v === "object" && v.doctor === true);
}

// اسم الطفل (يُستخدم فقط عند تفعيل الموافقة)
function childNameOf(child) {
  const n = child && (child.name || (child.identity && child.identity.name));
  return typeof n === "string" && n.trim() ? n.trim() : null;
}

// الطبيب المعتمد: دوره doctor وتمت الموافقة عليه
function isApprovedDoctor(user) {
  return !!user && user.role === "doctor" && user.isApproved === true;
}

// وثيقة الفهرس المطلوبة. parentId يؤخذ من مسار الوثيقة وليس من محتواها.
function buildIndexEntry({ parentId, childId, child }) {
  const consent = consentActive(child);
  return {
    childId,
    parentId,
    consent,
    childName: consent ? childNameOf(child) : null,
  };
}

// هل وثيقة الفهرس الموجودة مطابقة للمطلوب؟ (لتجنّب كتابة بلا داعٍ)
function sameEntry(existing, wanted) {
  if (!existing) return false;
  return (
    existing.childId === wanted.childId &&
    existing.parentId === wanted.parentId &&
    existing.consent === wanted.consent &&
    (existing.childName ?? null) === (wanted.childName ?? null)
  );
}

module.exports = {
  doctorOf,
  consentActive,
  childNameOf,
  isApprovedDoctor,
  buildIndexEntry,
  sameEntry,
};
