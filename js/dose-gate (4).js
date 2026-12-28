// js/dose-gate.js
// بوابة التوثيق قبل حساب جرعة الأنسولين.
// القاعدة: أي صنف في الوجبة ليس موثّقًا (verified !== true) يوقف الملء التلقائي
// لخانة الجرعة، لأن قيمه الغذائية لم تُراجَع بعد. الصنف بلا حقل التوثيق
// (تقدير الذكاء الاصطناعي مثلًا) يُعدّ غير موثّق.
// الوحدة نقية بلا أي استيراد، عشان تتختبر لوحدها.

/** حالة توثيق مكوّنات الوجبة: هل فيها صنف غير موثّق، وأسماء الأصناف غير الموثّقة بلا تكرار. */
export function mealVerification(items) {
  const list = Array.isArray(items) ? items : [];
  const unverified = [];
  for (const it of list) {
    if (!it || it.verified === true) continue;
    const name = String(it.name == null ? '' : it.name).trim() || 'صنف بدون اسم';
    if (!unverified.includes(name)) unverified.push(name);
  }
  return { hasUnverified: unverified.length > 0, unverified, count: list.length };
}
