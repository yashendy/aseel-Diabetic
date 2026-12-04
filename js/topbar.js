// js/topbar.js — adds the standard parent topbar to pages that have none (child-edit, add-child).
// UI only: it picks links by page, does no permission logic; each page keeps its own guard.
import { auth, db } from './firebase-config.js';
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import { clearSessionData } from './session-clear.js';
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";

const page = location.pathname.split('/').pop().replace('.html', '');
if (!document.querySelector('.main-topbar') && !document.querySelector('link[href*="topbar.css"]')) {
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../css/topbar.css?v=1', import.meta.url).href;
  document.head.appendChild(l);
}

function age(bd) {
  if (!bd) return '';
  const b = new Date(bd), t = new Date();
  let a = t.getFullYear() - b.getFullYear();
  const m = t.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && t.getDate() < b.getDate())) a--;
  return isNaN(a) ? '' : a;
}

function pill(href, text, active) {
  const a = document.createElement('a');
  a.className = 'nav-pill' + (active ? ' active' : '');
  a.href = href;
  a.textContent = text;
  return a;
}

onAuthStateChanged(auth, async (user) => {
  if (!user || document.querySelector('.main-topbar')) return;
  const q = new URLSearchParams(location.search);
  const childId = q.get('child') || q.get('id') || localStorage.getItem('selectedChildId') || localStorage.getItem('lastChildId') || '';
  const parentId = q.get('parentId') || '';
  const isChildPage = page === 'child-edit' && childId;

  let title = 'مرحباً بك', meta = 'لوحة تحكم الأسرة 👨‍👩‍👧‍👦', initial = 'أ';
  if (isChildPage) {
    try {
      const snap = await getDoc(doc(db, `parents/${parentId || user.uid}/children/${childId}`));
      if (snap.exists()) {
        const c = snap.data();
        title = c.name || (c.identity && c.identity.name) || 'الطفل';
        const g = c.gender === 'male' ? 'ذكر' : (c.gender === 'female' ? 'أنثى' : '');
        meta = [g, age(c.birthDate) !== '' ? age(c.birthDate) + ' سنة' : ''].filter(Boolean).join(' • ') || '—';
        initial = title.charAt(0);
      }
    } catch (e) {}
  } else if (page === 'add-child') {
    title = 'إضافة طفل جديد';
  }

  const bar = document.createElement('header');
  bar.className = 'main-topbar no-print';
  const right = document.createElement('div'); right.className = 'topbar-right';
  const av = document.createElement('div'); av.className = 'top-avatar'; av.textContent = initial;
  const info = document.createElement('div'); info.className = 'top-info';
  const h = document.createElement('h3'); h.textContent = title;
  const sp = document.createElement('span'); sp.className = 'muted tiny'; sp.textContent = meta;
  info.append(h, sp); right.append(av, info);

  const nav = document.createElement('nav'); nav.className = 'topbar-nav';
  if (isChildPage) {
    const s = `?child=${encodeURIComponent(childId)}` + (parentId ? `&parentId=${encodeURIComponent(parentId)}` : '');
    nav.append(
      pill('child.html' + s, '🏠 الرئيسية'),
      pill('measurements.html' + s, '📊 القياسات'),
      pill('meals.html' + s, '🍽️ الوجبات'),
      pill('reports.html' + s, '📈 التقارير'),
      pill('labs.html' + s, '🔬 التحاليل'),
      pill('visits.html' + s, '🩺 الزيارات'),
      pill('#', '⚙️ الإعدادات', true)
    );
  } else {
    nav.append(pill('parent.html', '👨‍👩‍👧‍👦 أطفالي'), pill('#', '➕ إضافة طفل', page === 'add-child'));
  }

  const left = document.createElement('div'); left.className = 'topbar-left';
  const out = document.createElement('button'); out.className = 'btn-logout-outline'; out.textContent = '↪ خروج';
  out.onclick = async () => { try { await (clearSessionData(), signOut(auth)); } catch (e) {} location.href = 'index.html'; };
  left.appendChild(out);

  bar.append(right, nav, left);
  document.body.insertBefore(bar, document.body.firstChild);
});
