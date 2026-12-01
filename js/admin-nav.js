// UI only: shared admin navigation for admin pages that have no nav. Adds links only; no auth or data.
(function(){
  if (document.querySelector('.admin-nav') || document.getElementById('adminSharedNav')) return;
  var here = (location.pathname.split('/').pop() || '').toLowerCase();
  var links = [['admin.html','الرئيسية'],['admin.html#doctorsPanel','الأطباء'],['food-items.html','مكتبة الطعام'],['admin-import.html','استيراد USDA']];
  var nav = document.createElement('nav');
  nav.id = 'adminSharedNav';
  nav.setAttribute('dir','rtl');
  nav.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:10px 16px;background:#0f172a;border-bottom:1px solid #1e293b;font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif';
  links.forEach(function(l){
    var a = document.createElement('a');
    a.href = l[0]; a.textContent = l[1];
    var on = here === l[0].split('#')[0] && l[0].indexOf('#') < 0;
    a.style.cssText = 'padding:6px 14px;border-radius:999px;font-size:14px;text-decoration:none;font-weight:600;border:1px solid #334155;' + (on ? 'background:#2563eb;color:#fff;border-color:#2563eb' : 'background:transparent;color:#cbd5e1');
    nav.appendChild(a);
  });
  function add(){ document.body.insertBefore(nav, document.body.firstChild); }
  if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
})();
