// js/push-core.js — منطق نقي لإشعارات التنبيه من الخادم (بلا استيراد، يُختبر لوحده).
// تذكير فقط وليس جهاز إنذار. الطبيب لا يستلم إشعارات.

export const HHMM = /^([01]?\d|2[0-3]):[0-5]\d$/;

export function cleanHHMM(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  return HHMM.test(s) ? s : '';
}

// مفتاح المنطقة الزمنية للجهاز (نفس منطق alerts.js: Asia/Kuwait لو غير صالحة)
export function deviceZone(Intl_ = (typeof Intl !== 'undefined' ? Intl : null)) {
  try {
    const z = Intl_.DateTimeFormat().resolvedOptions().timeZone;
    if (z && z.length <= 64) { new Intl_.DateTimeFormat('en-CA', { timeZone: z }); return z; }
  } catch (e) { /* fall through */ }
  return 'Asia/Kuwait';
}

// وثيقة الرمز كما تقبلها firestore.rules (الحقول المسموحة فقط).
// updatedAt يضيفه المستدعي بـ serverTimestamp().
export function buildTokenDoc(token, prefs, tz) {
  const p = prefs || {};
  const d = {
    token: String(token || ''),
    out: p.out !== false,
    review: p.review !== false,
    basal: p.basal !== false,
    tz: tz || 'Asia/Kuwait',
  };
  const qf = cleanHHMM(p.quietFrom), qt = cleanHHMM(p.quietTo);
  if (qf && qt) { d.quietFrom = qf; d.quietTo = qt; }
  return d;
}

// معرّف وثيقة ثابت للرمز (لا نضع الرمز نفسه في المسار)
export async function tokenIdFor(token, subtle = (typeof crypto !== 'undefined' ? crypto.subtle : null)) {
  if (!subtle) throw new Error('no-crypto');
  const buf = await subtle.digest('SHA-256', new TextEncoder().encode(String(token)));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
}

// هل يدعم هذا المتصفح الإشعارات من الخادم؟ (آيفون يتطلب تثبيت التطبيق على الشاشة الرئيسية)
export function pushSupport(env) {
  const e = env || {};
  if (!e.hasServiceWorker) return { ok: false, why: 'المتصفح ده لا يدعم الإشعارات من الخادم.' };
  if (!e.hasPushManager || !e.hasNotification) {
    return { ok: false, why: e.isIos && !e.standalone
      ? 'على الآيفون: ثبّت أسيل على الشاشة الرئيسية الأول، وبعدين فعّل الإشعارات.'
      : 'المتصفح ده لا يدعم الإشعارات من الخادم.' };
  }
  if (e.permission === 'denied') return { ok: false, why: 'الإشعارات محظورة من إعدادات المتصفح.' };
  if (!e.vapidKey) return { ok: false, why: 'الإشعارات من الخادم لسه غير مفعّلة على هذه البيئة.' };
  return { ok: true, why: '' };
}
