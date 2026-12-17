// js/delete-account-ui.js — منطق نقي لواجهة تأكيد حذف حساب ولي الأمر (#84 شريحة 3)
// بلا DOM وبلا Firebase حتى يُختبر محليًا. لا كلمات سر ولا أسماء في أي سجل.

export const DELETE_ACCOUNT_PHRASE = 'حذف حسابي نهائيًا';

export function deleteAccountPhraseMatches(typed) {
  const norm = (v) => String(v || '').trim().replace(/\s+/g, ' ');
  return norm(typed) === DELETE_ACCOUNT_PHRASE;
}

// مفاتيح localStorage الخاصة بالمنصة على هذا الجهاز: تُمسح كلها بعد حذف الحساب
// (بيانات الأسرة المحلية التي تبقى عمدًا بعد الخروج العادي تُحذف هنا لأن الحساب انتهى).
const PLATFORM_KEY_PREFIXES = [
  'schoolCard:', 'preset_meals_', 'fav_foods_', 'basal_',
  'aseelAlerts:', 'aseelAlertsState:',
];
const PLATFORM_KEYS = ['selectedParentId', 'selectedChildId', 'lastChildId'];

export function platformLocalKeys(allKeys) {
  return (allKeys || []).filter((k) =>
    PLATFORM_KEYS.includes(k) || PLATFORM_KEY_PREFIXES.some((p) => String(k).startsWith(p)));
}

export function deleteAccountErrorMessage(code) {
  switch (String(code || '')) {
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'كلمة السر غير صحيحة. لم يُحذف أي شيء.';
    case 'functions/failed-precondition':
    case 'failed-precondition':
      return 'لأمان حسابك، أعد إدخال كلمة السر ثم حاول من جديد.';
    case 'functions/permission-denied':
    case 'permission-denied':
      return 'حذف هذا النوع من الحسابات غير متاح من هنا.';
    case 'functions/unauthenticated':
    case 'unauthenticated':
    case 'auth/requires-recent-login':
      return 'انتهت جلسة تسجيل الدخول. سجّل دخولك من جديد ثم أعد المحاولة.';
    case 'functions/unavailable':
    case 'functions/deadline-exceeded':
    case 'unavailable':
    case 'deadline-exceeded':
      return 'تعذّر الاتصال بالخادم. تحقق من الإنترنت ثم أعد المحاولة، وسيكمل الحذف من حيث توقف.';
    default:
      return 'تعذّر إتمام حذف الحساب. أعد المحاولة وسيكمل من حيث توقف، وإن تكرر الخطأ تواصل مع إدارة المنصة.';
  }
}
