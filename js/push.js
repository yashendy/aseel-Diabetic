// js/push.js — تسجيل جهاز المستخدم لإشعارات التنبيه من الخادم (FCM).
// تذكير فقط، النص بلا أرقام. الطبيب لا يستلم. التفعيل برضا المستخدم على كل جهاز.
import { app, auth, db } from './firebase-config.js';
import { selectEnvironment } from './env-config.js';
import { doc, setDoc, deleteDoc, getDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { buildTokenDoc, tokenIdFor, deviceZone, pushSupport } from './push-core.js';

const MSG_URL = 'https://www.gstatic.com/firebasejs/12.1.0/firebase-messaging.js';
const vapidKey = () => selectEnvironment(location.hostname).vapidKey || '';
const idKey = uid => 'aseelPushId:' + uid;
const getId = uid => { try { return localStorage.getItem(idKey(uid)) || ''; } catch (e) { return ''; } };
const setId = (uid, v) => { try { v ? localStorage.setItem(idKey(uid), v) : localStorage.removeItem(idKey(uid)); } catch (e) {} };

export function support() {
  const ua = navigator.userAgent || '';
  return pushSupport({
    hasServiceWorker: 'serviceWorker' in navigator,
    hasPushManager: 'PushManager' in window,
    hasNotification: typeof Notification !== 'undefined',
    isIos: /iphone|ipad|ipod/i.test(ua),
    standalone: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
    permission: typeof Notification !== 'undefined' ? Notification.permission : 'default',
    vapidKey: vapidKey(),
  });
}

export function isEnabled() {
  const u = auth.currentUser;
  return !!(u && getId(u.uid)) && typeof Notification !== 'undefined' && Notification.permission === 'granted';
}

// يفعّل الإشعارات على هذا الجهاز (أو يحدّث التفضيلات). يرجع { ok, why }.
export async function enable(prefs) {
  const u = auth.currentUser;
  if (!u) return { ok: false, why: 'سجّل الدخول الأول.' };
  const s = support();
  if (!s.ok && !(Notification.permission === 'default' && !/محظورة/.test(s.why) && vapidKey())) return s;
  try {
    let perm = Notification.permission;
    if (perm === 'default') perm = await Notification.requestPermission();
    if (perm !== 'granted') return { ok: false, why: 'لازم توافق على الإشعارات من المتصفح.' };
    const reg = await navigator.serviceWorker.ready;
    const { getMessaging, getToken } = await import(MSG_URL);
    const token = await getToken(getMessaging(app), { vapidKey: vapidKey(), serviceWorkerRegistration: reg });
    if (!token) return { ok: false, why: 'تعذّر تسجيل الجهاز. جرّب تاني.' };
    const id = await tokenIdFor(token);
    await setDoc(doc(db, 'users', u.uid, 'pushTokens', id), { ...buildTokenDoc(token, prefs, deviceZone()), updatedAt: serverTimestamp() });
    setId(u.uid, id);
    return { ok: true, why: '' };
  } catch (e) {
    return { ok: false, why: 'تعذّر تفعيل الإشعارات الآن. جرّب تاني بعد شوية.' };
  }
}

// يحدّث التفضيلات لو الجهاز مفعّل (لا يطلب إذنًا ولا يسجّل جهازًا جديدًا)
export async function syncPrefs(prefs) {
  const u = auth.currentUser;
  if (!u || !isEnabled()) return false;
  try {
    const ref = doc(db, 'users', u.uid, 'pushTokens', getId(u.uid));
    const cur = await getDoc(ref);
    if (!cur.exists()) { setId(u.uid, ''); return false; }
    await setDoc(ref, { ...buildTokenDoc(cur.data().token, prefs, deviceZone()), updatedAt: serverTimestamp() });
    return true;
  } catch (e) { return false; }
}

// يوقف الإشعارات على هذا الجهاز ويحذف رمزه
export async function disable() {
  const u = auth.currentUser;
  if (!u) return;
  const id = getId(u.uid);
  try { if (id) await deleteDoc(doc(db, 'users', u.uid, 'pushTokens', id)); } catch (e) {}
  try { const { getMessaging, deleteToken } = await import(MSG_URL); await deleteToken(getMessaging(app)); } catch (e) {}
  setId(u.uid, '');
}
