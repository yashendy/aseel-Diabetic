// js/pwa.js — install prompt + service worker registration (static files only).
import './footer.js?v=1';
if (/\/(child|measurements)\.html$/.test(location.pathname)) import('./alerts.js?v=2').catch(() => {});
const root = new URL('../', import.meta.url);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const APPLE_ICON = new URL('icons/apple-touch-icon.png', root).href;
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
