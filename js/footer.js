// js/footer.js — unified footer for all pages (UI only, no data, same for every role).
(function () {
  if (document.getElementById('appFooter')) return;
  // سطر "تحت التدقيق": لإيقافه بدّل true إلى false هنا فقط (سطر واحد).
  const UNDER_REVIEW = true;
  const page = location.pathname.split('/').pop().replace('.html', '') || 'index';
  if (page === 'reports-print') return;                       // print page stays bare
  const authPages = ['index', 'register', 'forgot', 'pending'];
  const css = document.createElement('style');
  css.textContent =
    '#appFooter{direction:rtl;text-align:center;font:12px/1.8 Segoe UI,Tahoma,Arial;color:inherit;opacity:.75;padding:14px 12px;margin-top:24px;border-top:1px solid rgba(128,128,128,.3);background:transparent}' +
    '#appFooter a{color:#2563eb;text-decoration:none}' +
    '#appFooter .ft-em{color:#b91c1c;font-weight:700}' +
    '#appFooter .ft-review{color:#b45309;font-weight:600}' +
    '#appFooter.ft-fixed{position:fixed;left:0;right:0;bottom:0;margin:0;padding:6px 12px;background:rgba(247,248,250,.92);z-index:50}' +
    '@media print{#appFooter{display:none}}';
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
    if (UNDER_REVIEW) {
      note.className = 'ft-review';
      note.textContent = 'المنصة تحت التدقيق وغير معتمدة طبياً، للمتابعة فقط ولا تغني عن الطبيب';
    } else {
      note.textContent = 'المنصة للمتابعة ولا تغني عن الطبيب';
    }
    [brand, em, note].forEach((el, i) => { if (i) f.appendChild(document.createTextNode(' • ')); f.appendChild(el); });
    document.body.appendChild(f);
  }
  if (document.body) add(); else addEventListener('DOMContentLoaded', add);
})();
