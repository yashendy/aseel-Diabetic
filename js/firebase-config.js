// js/firebase-config.js — نسخة نهائية مع تهيئة فورية لـ App Check واتصال Firestore مستقر
import { initializeApp, getApp, getApps } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-app.js";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-app-check.js";
import { getAuth, connectAuthEmulator } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import { initializeFirestore, getFirestore, connectFirestoreEmulator, persistentLocalCache, persistentMultipleTabManager } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-storage.js";

// اختيار البيئة حسب المضيف (#85 شريحة 1): مضيفا التجربة فقط يختاران
// إعدادات Staging، وأي مضيف آخر — الإنتاج وlocalhost وأي مجهول — يختار
// إعدادات الإنتاج الحالية حرفيًا. خامل تمامًا على مضيف الإنتاج.
import { selectEnvironment, EMULATOR_HOSTS } from './env-config.js?v=2';

// علامة الـ emulator تأتي من localStorage (يضعها الاختبار فقط) وتُحترم على localhost فقط.
let emulatorFlag = '';
try { emulatorFlag = localStorage.getItem('aseelEmulator') || ''; } catch (e) { /* بلا تخزين = إنتاج */ }
const environment = selectEnvironment(
  typeof location !== 'undefined' ? location.hostname : '',
  emulatorFlag
);
export const isStagingEnvironment = environment.isStaging;
const APP_CHECK_SITE_KEY = environment.appCheckSiteKey;
const firebaseConfig = environment.firebaseConfig;

// على مضيف التجربة فقط: شريط واضح + منع فهرسة. لا يظهر شيء على الإنتاج.
if (environment.isStaging && typeof document !== 'undefined') {
  const meta = document.createElement('meta');
  meta.name = 'robots';
  meta.content = 'noindex, nofollow';
  document.head?.appendChild(meta);
  const showBanner = () => {
    if (document.getElementById('stagingBanner')) return;
    const banner = document.createElement('div');
    banner.id = 'stagingBanner';
    banner.textContent = 'بيئة تجربة — بيانات وهمية';
    banner.setAttribute('role', 'note');
    banner.style.cssText = 'position:fixed;inset-inline:0;bottom:0;z-index:9999;' +
      'background:#b45309;color:#fff;text-align:center;padding:6px 12px;' +
      'font:600 14px/1.4 system-ui,sans-serif;pointer-events:none';
    document.body?.appendChild(banner);
  };
  if (document.body) showBanner();
  else document.addEventListener('DOMContentLoaded', showBanner, { once: true });
}

// 1. تهيئة تطبيق Firebase أولاً
export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

// 2. تهيئة App Check فوراً قبل استدعاء Auth و Firestore
export let appCheck = null;
if (APP_CHECK_SITE_KEY && APP_CHECK_SITE_KEY.trim() !== "") {
  try {
    appCheck = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(APP_CHECK_SITE_KEY),
      isTokenAutoRefreshEnabled: true
    });
    console.log("App Check initialized successfully with reCAPTCHA Enterprise.");
  } catch (error) {
    console.warn("App Check failed to initialize, continuing without it:", error);
  }
}

// 3. تهيئة باقي خدمات Firebase بعد ربط الحماية (مع دعم Long Polling للشبكات البطيئة)
export const auth = getAuth(app);
if (environment.isEmulator) connectAuthEmulator(auth, EMULATOR_HOSTS.auth, { disableWarnings: true });

let firestoreInstance;
try {
  firestoreInstance = initializeFirestore(app, {
    experimentalAutoDetectLongPolling: true,
    // تخزين محلي دائم: القياس المسجل دون اتصال يبقى على الجهاز
    // ويُزامَن تلقائيًا عند عودة الشبكة بدل أن يضيع بإغلاق التبويب.
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
  });
} catch (e) {
  firestoreInstance = getFirestore(app);
}
if (environment.isEmulator) connectFirestoreEmulator(firestoreInstance, EMULATOR_HOSTS.firestoreHost, EMULATOR_HOSTS.firestorePort);
export const db = firestoreInstance;

export const storage = getStorage(app);

// PWA: install prompt + service worker (static files only)
import './pwa.js?v=7';
