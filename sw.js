// Aseel service worker. Caches static app files only (HTML/CSS/JS/images from this site).
// Never caches Firebase, Google, or any other-origin request, so no child/health data is stored by it.
// To ship an update, bump VERSION: old caches are deleted on activate.
const VERSION = 'aseel-static-v31';
const OFFLINE_URL = 'offline.html';
const PRECACHE = ['offline.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('aseel-static-') && k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function cacheKey(url, isNav) {
  // HTML pages are keyed by path only, so query strings (child ids) are never stored.
  return isNav ? new Request(url.origin + url.pathname) : new Request(url.href);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;           // Firebase/Google/etc: untouched
  const scopePath = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scopePath)) return;
  const isNav = req.mode === 'navigate';
  const key = cacheKey(url, isNav);
  e.respondWith((async () => {
    try {
      const res = await fetch(req);                           // network first: updates reach users right away
      if (res && res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(VERSION).then(c => c.put(key, copy)).catch(() => {});
      }
      return res;
    } catch (err) {
      const hit = await caches.match(key);
      if (hit) return hit;
      if (isNav) return (await caches.match(OFFLINE_URL)) || Response.error();
      return Response.error();
    }
  })());
});

// ---- إشعارات التنبيه من الخادم (FCM). تذكير فقط، بيانات الرسالة: النوع فقط ----
// النص يُبنى هنا محليًا: بلا أرقام سكر ولا جرعات ولا أسماء. نفس نصوص js/alerts.js.
const PUSH_TEXT = {
  out: 'تنبيه من أسيل: في قراءة جديدة خارج المدى. افتح المنصة للتفاصيل. للطوارئ 112.',
  severe: 'تنبيه عاجل من أسيل: قراءة منخفضة جدًا. قيسوا تاني أو اتبعوا خطة الدكتور. للطوارئ 112.',
  visit: 'تذكير من أسيل: موعد زيارة الدكتور بكرة. للطوارئ 112.',
  lab: 'تذكير من أسيل: موعد التحاليل الدورية قرب. اتواصلوا مع الدكتور. للطوارئ 112.',
  basalDone: 'أسيل: اتسجّلت جرعة الإنسولين طويل المفعول لليوم ✅. للطوارئ 112.',
  basal: 'تذكير من أسيل: موعد جرعة الإنسولين طويل المفعول عدّى. لو اتاخدت سجّلوها في أسيل، ولو لأ اتبعوا خطة الدكتور. للطوارئ 112.',
  review: 'تذكير من أسيل: موعد مراجعة إعدادات الجرعات مع الدكتور قرب. ما تغيّرش أي إعداد من غير الدكتور. للطوارئ 112.',
};
const PUSH_GENERIC = 'تنبيه من أسيل. افتح المنصة للتفاصيل. للطوارئ 112.';

self.addEventListener('push', e => {
  let d = {};
  try { const p = e.data ? e.data.json() : {}; d = (p && p.data) || p || {}; } catch (err) { d = {}; }
  const type = d.type === 'out' || d.type === 'review' || d.type === 'severe' || d.type === 'basal' || d.type === 'basalDone' || d.type === 'visit' || d.type === 'lab' ? d.type : '';
  // نفس وسم alerts.js داخل الصفحة: الإشعاران يحلان محل بعض فلا يتكرران
  e.waitUntil(self.registration.showNotification('أسيل', {
    body: PUSH_TEXT[type] || PUSH_GENERIC,
    tag: 'aseel-' + (type || 'push'),
    lang: 'ar',
    dir: 'rtl',
    icon: new URL('icons/icon-192.png', self.registration.scope).href,
    // الهبوط الحاد يتكرر بنفس الوسم: renotify ليهتز/يرنّ كل مرة، ويبقى ظاهرًا لحد التفاعل
    ...(type === 'severe' ? { renotify: true, requireInteraction: true } : {}),
    ...(type === 'basal' ? { renotify: true } : {}), // كل تذكير يهتز رغم تطابق الوسم
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const home = new URL('parent.html', self.registration.scope).href;
  e.waitUntil((async () => {
    const all = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    const mine = all.find(c => c.url.startsWith(self.registration.scope));
    if (mine && 'focus' in mine) return mine.focus();
    return clients.openWindow(home);
  })());
});
