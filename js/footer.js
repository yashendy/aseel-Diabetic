// js/footer.js — unified footer for all pages (UI only, no data, same for every role).
(function () {
  if (document.getElementById('appFooter')) return;
  const page = location.pathname.split('/').pop().replace('.html', '') || 'index';
  if (page === 'reports-print') return;                       // print page stays bare
  const authPages = ['index', 'register', 'forgot', 'pending'];
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'css/footer.css?v=1';
  document.head.appendChild(css);
  function add() {
    const f = document.createElement('footer');
    f.id = 'appFooter';
    f.className = 'no-print' + (authPages.includes(page) ? ' ft-fixed' : '');
    const brand = document.createElement('span');
    brand.textContent = 'منصة أسيل لمتابعة السكري';
    const em = document.createElement('span');
    em.className = 'ft-em';
    em.textContent = 'طوارئ: 112';
    const note = document.createElement('span');
    note.textContent = 'المنصة للمتابعة ولا تغني عن الطبيب';
    [brand, em, note].forEach((el, i) => { if (i) f.appendChild(document.createTextNode(' • ')); f.appendChild(el); });
    document.body.appendChild(f);
  }
  if (document.body) add(); else addEventListener('DOMContentLoaded', add);
})();
