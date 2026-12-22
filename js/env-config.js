// js/env-config.js — اختيار بيئة Firebase حسب اسم المضيف (#85 شريحة 1)
// وحدة نقية بلا أي استيراد، عشان تتختبر لوحدها.
// القاعدة الحاكمة: أي مضيف غير مضيفَي التجربة المعرفين هنا = إنتاج،
// بنفس الإعدادات الحالية حرفيًا. الشريحة خاملة تمامًا على مضيف الإنتاج.

// مضيفا بيئة التجربة (Staging). غيّرهما هنا بس لو اسم المشروع اختلف.
export const STAGING_HOSTNAMES = Object.freeze([
  'aseel-staging.web.app',
  'aseel-staging.firebaseapp.com',
]);

// إعدادات الإنتاج الحالية كما هي (مشروع sugar-kids-tracker).
export const PRODUCTION_FIREBASE_CONFIG = Object.freeze({
  apiKey: "AIzaSyBs6rFN0JH26Yz9tiGdBcFK8ULZ2zeXiq4",
  authDomain: "sugar-kids-tracker.firebaseapp.com",
  projectId: "sugar-kids-tracker",
  storageBucket: "sugar-kids-tracker.firebasestorage.app",
  messagingSenderId: "251830888114",
  appId: "1:251830888114:web:a20716d3d4ad86a6724bab",
  measurementId: "G-L7YGX3PHLB"
});

// مفتاح reCAPTCHA Enterprise للإنتاج (Site Key).
export const PRODUCTION_APP_CHECK_SITE_KEY = "6LeLoBYuAAAAAIb-j99hHQTUeEVUPJVYmbmu-mvY";

// إعدادات التجربة: placeholders صريحة غير سرية، لن تعمل حتى يملأها
// ياسر من Firebase Console بعد إنشاء مشروع التجربة (شريحة 2 من #85).
// بلا measurementId: لا Analytics في بيئة التجربة.
export const STAGING_FIREBASE_CONFIG = Object.freeze({
  apiKey: "AIzaSyBFegtkEbyrsMi3BBWu8-D0UikRZt7TzlM",
  authDomain: "aseel-staging.firebaseapp.com",
  projectId: "aseel-staging",
  storageBucket: "aseel-staging.firebasestorage.app",
  messagingSenderId: "1069832960804",
  appId: "1:1069832960804:web:2174802e034b606645d1b1",
});

// App Check في التجربة بتوكن تصحيح لجهاز ياسر (شريحة 2)، لا بمفتاح الإنتاج.
// فارغ = لا تهيئة App Check على مضيف التجربة حتى يُضبط هناك.
export const STAGING_APP_CHECK_SITE_KEY = "6Le2RkwuAAAAAKxDs6uw-I3DtrW2i8rpm9am72R5";

// مفتاح VAPID العام لإشعارات الويب (Firebase Console ← Cloud Messaging ← Web Push certificates).
// مفتاح عام غير سري. فارغ = الإشعارات من الخادم غير مفعّلة على هذه البيئة.
export const PRODUCTION_VAPID_KEY = "BJfivfNqjiZXpaTOv4vxFVYpBiokUYqqWllBsTTFrskv4vQeAlF4Q0QVEGxUAKOFUDpC_pDBk9wb1ufRrQhpaxc";
export const STAGING_VAPID_KEY = "BK4c2whOlt2PPfyj-OGbT1I0Dft8JYN3JDgyjQDd-JrvNWMqUbmrddPWumNHHaHMOpdOKzqJpdkIyJu4ec8WU48";

export function isStagingHostname(hostname) {
  return STAGING_HOSTNAMES.includes(String(hostname || '').toLowerCase());
}

// يرجع { name, isStaging, firebaseConfig, appCheckSiteKey }
export function selectEnvironment(hostname) {
  if (isStagingHostname(hostname)) {
    return {
      name: 'staging',
      isStaging: true,
      firebaseConfig: STAGING_FIREBASE_CONFIG,
      appCheckSiteKey: STAGING_APP_CHECK_SITE_KEY,
      vapidKey: STAGING_VAPID_KEY,
    };
  }
  return {
    name: 'production',
    isStaging: false,
    firebaseConfig: PRODUCTION_FIREBASE_CONFIG,
    appCheckSiteKey: PRODUCTION_APP_CHECK_SITE_KEY,
    vapidKey: PRODUCTION_VAPID_KEY,
  };
}
