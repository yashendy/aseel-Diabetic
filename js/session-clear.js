// js/session-clear.js
// يمسح معرّفات الجلسة والكاش المرتبط بالمستخدم عند تسجيل الخروج.
// لا يمسح بيانات الأسرة المحلية (schoolCard:<id> وفضّلات الأغذية والوجبات الجاهزة) لأنها نسخة الجهاز الوحيدة.
export function clearSessionData() {
  try {
    ['selectedParentId', 'selectedChildId', 'lastChildId'].forEach(k => localStorage.removeItem(k));
    const drop = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith('basal_') || k.startsWith('aseelAlerts:') || k.startsWith('aseelAlertsState:'))) drop.push(k);
    }
    drop.forEach(k => localStorage.removeItem(k));
    sessionStorage.clear();
  } catch (e) { /* التخزين محجوب */ }
}
