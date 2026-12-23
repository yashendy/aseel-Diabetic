// js/caregiver.js: وضع الشريك (مشاهد/مسجل) ووسم "سجّل بواسطة"
import { auth, db } from './firebase-config.js';
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";

export function stamp(extra) {
  const u = auth.currentUser;
  if (!u) return extra || {};
  const nm = u.displayName || (u.email ? u.email.split('@')[0] : '') || 'مستخدم';
  return { ...(extra || {}), createdBy: u.uid, createdByName: nm.slice(0, 80) };
}

export async function careRole(parentId, childId) {
  const u = auth.currentUser;
  if (!u || !parentId || !childId || parentId === u.uid) return null;
  try {
    const s = await getDoc(doc(db, `parents/${parentId}/children/${childId}`));
    const r = s.exists() ? s.data()?.caregivers?.[u.uid]?.role : null;
    return (r === 'viewer' || r === 'logger') ? r : null;
  } catch (e) { return null; }
}

function paint(role, parentId, childId) {
  const $ = id => document.getElementById(id);
  const q = `?child=${encodeURIComponent(childId)}&parentId=${encodeURIComponent(parentId)}`;
  const dn = $('doctorNav'); if (dn) { dn.classList.add('hidden'); dn.style.display = 'none'; }
  const pn = $('parentNav'); if (pn) { pn.classList.remove('hidden'); pn.style.display = 'flex'; }
  ['navHome', 'navLabs', 'navVisits'].forEach(i => { const el = $(i); if (el) { el.classList.add('hidden'); el.style.display = 'none'; } });
  $('navMeas')?.setAttribute('href', `measurements.html${q}`);
  $('navMeals')?.setAttribute('href', `meals.html${q}`);
  $('navReports')?.setAttribute('href', `reports.html${q}`);
  const b = $('backBtn');
  if (b) { b.textContent = '🏠 رجوع لصفحتي'; b.onclick = () => { location.href = 'parent.html'; }; }
  const br = $('breadRootLink'); if (br) { br.textContent = 'الأطفال المشاركون معي'; br.href = 'parent.html'; }
  $('breadChildName')?.removeAttribute('href');
  $('doctorQuickBanner')?.classList.add('hidden');
  if (role === 'viewer') {
    const MARK = ['🩸 تسجيل', '💉 جرعة بدون','💉 جرعة القاعدي', '🧮', '🍱 مطبخ'];
    document.querySelectorAll('section').forEach(s => {
      const h = s.querySelector('h2,h3');
      if (h && MARK.some(m => h.textContent.includes(m))) s.style.display = 'none';
    });
  }
  if (!$('careBanner')) {
    const d = document.createElement('div');
    d.id = 'careBanner';
    d.style.cssText = 'background:#eef2ff;color:#3730a3;padding:8px 14px;text-align:center;font-weight:bold;font-size:14px';
    d.textContent = role === 'viewer' ? '👁️ أنت تتابع بصلاحية مشاهدة فقط' : '✍️ أنت تتابع بصلاحية تسجيل: يمكنك إضافة قياسات ووجبات وجرعات';
    document.body.insertBefore(d, document.body.firstChild);
  }
}

export function applyFollowerUI(role, parentId, childId) {
  window.__careRole = role;
  paint(role, parentId, childId);
  setTimeout(() => paint(role, parentId, childId), 0);
  setTimeout(() => paint(role, parentId, childId), 1200);
}

export async function initFollower(parentId, childId) {
  const r = await careRole(parentId, childId);
  if (r) applyFollowerUI(r, parentId, childId);
  return r;
}
