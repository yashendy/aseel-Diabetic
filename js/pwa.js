// js/pwa.js — install prompt + service worker registration (static files only).
import './footer.js?v=1';
if (/\/(child|measurements)\.html$/.test(location.pathname)) import('./alerts.js?v=1').catch(() => {});
const root = new URL('../', import.meta.url);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const APPLE_ICON = 'data:image/png;base64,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';
function addHead(tag, attrs) {
  if (document.querySelector(`${tag}[rel="${attrs.rel}"]`) && tag === 'link') return;
  const el = document.createElement(tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  document.head.appendChild(el);
}
addHead('link', { rel: 'manifest', href: new URL('manifest.webmanifest', root).href });
addHead('link', { rel: 'apple-touch-icon', href: APPLE_ICON });
if (!document.querySelector('meta[name="theme-color"]')) addHead('meta', { name: 'theme-color', content: '#2563eb' });
if (!document.querySelector('meta[name="apple-mobile-web-app-capable"]')) addHead('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' });

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(new URL('sw.js', root).href, { scope: root.pathname, updateViaCache: 'none' })
      .then(reg => { try { reg.update(); } catch (e) {} })
      .catch(() => {});
  });
}

/* ---- offline bar ---- */
function offlineBar() {
  let bar = document.getElementById('pwaOffline');
  const show = !navigator.onLine;
  if (show && !bar) {
    bar = document.createElement('div');
    bar.id = 'pwaOffline';
    bar.textContent = '📡 أنت غير متصل بالإنترنت. القراءات والتسجيل محتاجين اتصال.';
    bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:#b45309;color:#fff;text-align:center;padding:6px 10px;font:14px Segoe UI,Tahoma,Arial';
    document.body.appendChild(bar);
  } else if (!show && bar) bar.remove();
}
addEventListener('online', offlineBar);
addEventListener('offline', offlineBar);
if (document.body) offlineBar(); else addEventListener('DOMContentLoaded', offlineBar);

/* ---- install prompt (shown only when not installed, dismissible, remembered) ---- */
const KEY = 'pwaInstallDismissed';
let deferred = null;
function chip(text, onGo) {
  if (standalone || localStorage.getItem(KEY) || document.getElementById('pwaInstall')) return;
  const box = document.createElement('div');
  box.id = 'pwaInstall';
  box.style.cssText = 'position:fixed;bottom:14px;left:14px;z-index:99998;background:#fff;border:1px solid #cbd5e1;border-radius:12px;box-shadow:0 6px 20px rgba(0,0,0,.15);padding:10px 12px;display:flex;gap:8px;align-items:center;max-width:300px;font:14px Segoe UI,Tahoma,Arial;direction:rtl';
  const span = document.createElement('span');
  span.textContent = text;
  box.appendChild(span);
  if (onGo) {
    const go = document.createElement('button');
    go.textContent = 'تثبيت';
    go.style.cssText = 'background:#2563eb;color:#fff;border:0;border-radius:8px;padding:6px 12px;cursor:pointer';
    go.onclick = async () => { box.remove(); try { deferred.prompt(); await deferred.userChoice; } catch (e) {} deferred = null; };
    box.appendChild(go);
  }
  const x = document.createElement('button');
  x.textContent = '✖';
  x.setAttribute('aria-label', 'إغلاق');
  x.style.cssText = 'background:none;border:0;cursor:pointer;font-size:14px';
  x.onclick = () => { localStorage.setItem(KEY, '1'); box.remove(); };
  box.appendChild(x);
  document.body.appendChild(box);
}
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; chip('📲 ثبّت أسيل على موبايلك', true); });
const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !standalone;
if (ios) addEventListener('load', () => setTimeout(() => chip('📲 للتثبيت: اضغط مشاركة ثم "إضافة إلى الشاشة الرئيسية"', false), 3000));
