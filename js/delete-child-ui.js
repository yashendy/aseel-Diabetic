// js/delete-child-ui.js — منطق نقي لواجهة تأكيد حذف الطفل (#84 شريحة 2)
// بلا DOM وبلا Firebase حتى يُختبر محليًا. لا أسماء في أي سجل.

// تطبيع خفيف: قصّ الطرفين وتوحيد المسافات الداخلية فقط.
// لا نتجاهل اختلاف الحروف أو الهمزات: التأكيد بكتابة الاسم كما هو.
export function normalizeChildName(v) {
  return String(v || '').trim().replace(/\s+/g, ' ');
}

export function childNameMatches(typed, actual) {
  const a = normalizeChildName(actual);
  return a.length > 0 && normalizeChildName(typed) === a;
}

// رسائل عربية واضحة حسب كود خطأ الدالة؛ إعادة المحاولة آمنة دائمًا
// لأن deleteChild تكمل من حيث وقفت (idempotent).
export function deleteChildErrorMessage(code) {
  switch (String(code || '')) {
    case 'functions/unauthenticated':
    case 'unauthenticated':
      return 'انتهت جلسة تسجيل الدخول. سجّل دخولك من جديد ثم أعد المحاولة.';
    case 'functions/permission-denied':
    case 'permission-denied':
      return 'لا يمكنك حذف هذا الطفل من هذا الحساب. الحذف متاح لولي الأمر المالك فقط.';
    case 'functions/not-found':
    case 'not-found':
      return 'الطفل غير موجود أصلًا، ربما حُذف من قبل. حدّث صفحة الأطفال للتأكد.';
    case 'functions/invalid-argument':
    case 'invalid-argument':
      return 'تعذّر تنفيذ الحذف بسبب بيانات غير صالحة. حدّث الصفحة وأعد المحاولة.';
    case 'functions/unavailable':
    case 'functions/deadline-exceeded':
    case 'unavailable':
    case 'deadline-exceeded':
      return 'تعذّر الاتصال بالخادم. تحقق من الإنترنت ثم أعد المحاولة، وسيكمل الحذف من حيث توقف.';
    default:
      return 'تعذّر إتمام الحذف. أعد المحاولة وسيكمل من حيث توقف، وإن تكرر الخطأ تواصل مع إدارة المنصة.';
  }
}
