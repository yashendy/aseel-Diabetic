"use strict";

/**
 * اختيار باكت التخزين من إعدادات المشروع الحالي نفسه (#85 شريحة 1).
 *
 * قبل كده كان اسم باكت الإنتاج مكتوبًا ثابتًا في دوال الحذف، فلو اتنشر
 * نفس الكود على مشروع تجربة (Staging) كانت الدوال هتحاول توصل لباكت
 * الإنتاج. دلوقتي الباكت بييجي من بيئة النشر الحالية، بالترتيب:
 *   1. متغير بيئة صريح STORAGE_BUCKET (لو مضبوط عند النشر).
 *   2. storageBucket داخل FIREBASE_CONFIG (بيضبطه Firebase تلقائيًا
 *      عند نشر الدوال على المشروع).
 *   3. اشتقاق من معرّف المشروع الحالي (GCLOUD_PROJECT) بصيغة
 *      <project>.firebasestorage.app — وهي صيغة باكت الإنتاج الحالي.
 * لو مفيش أي مصدر، بنرمي خطأ واضح بدل ما نخمن باكت مشروع تاني:
 * الفشل الصريح أأمن من لمس بيانات مشروع غير المقصود.
 * لا أسرار هنا؛ اسم الباكت إعداد نشر مش سر.
 */

function clean(value) {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function bucketFromFirebaseConfig(raw) {
  const text = clean(raw);
  if (!text) return null;
  try {
    const parsed = JSON.parse(text);
    return clean(parsed && parsed.storageBucket);
  } catch {
    return null; // إعداد تالف: نكمل للمصدر اللي بعده بدل ما ننهار
  }
}

function resolveStorageBucket(env = process.env) {
  const explicit = clean(env && env.STORAGE_BUCKET);
  if (explicit) return explicit;

  const fromConfig = bucketFromFirebaseConfig(env && env.FIREBASE_CONFIG);
  if (fromConfig) return fromConfig;

  const projectId =
    clean(env && env.GCLOUD_PROJECT) || clean(env && env.GOOGLE_CLOUD_PROJECT);
  if (projectId) return `${projectId}.firebasestorage.app`;

  throw new Error(
    "storage bucket unknown: set STORAGE_BUCKET or deploy via Firebase " +
      "(FIREBASE_CONFIG/GCLOUD_PROJECT missing)"
  );
}

module.exports = { resolveStorageBucket };
