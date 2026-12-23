// js/caregiver-ui.js: دعوة شريك، قبول الكود، وقائمة الأطفال المشاركين معي (parent.html)
import { auth, db } from './firebase-config.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import {
  collection, getDocs, query, where, doc, getDoc, setDoc, updateDoc, writeBatch,
  serverTimestamp, Timestamp, arrayUnion, arrayRemove, deleteField, deleteDoc
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { esc } from './food-utils.js';

const $ = id => document.getElementById(id);
const ROLE_AR = { viewer: 'مشاهد', logger: 'مسجّل' };
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
let me = null, myKids = [];

function genCode() {
  const b = new Uint8Array(8); crypto.getRandomValues(b);
  let s = ''; for (const x of b) s += ALPHA[x % ALPHA.length];
  return 'CARE-' + s;
}
const kidName = k => k.identity?.name || k.name || 'الطفل';
const myName = () => me.displayName || (me.email ? me.email.split('@')[0] : 'ولي الأمر');
const show = (id, on) => $(id)?.classList.toggle('hidden', !on);
function msg(id, t, bad) { const e = $(id); if (!e) return; e.textContent = t; e.classList.remove('hidden'); e.style.color = bad ? '#b91c1c' : ''; }

async function loadMyKids() {
  const s = await getDocs(collection(db, `parents/${me.uid}/children`));
  myKids = s.docs.map(d => ({ id: d.id, ...d.data() }));
}

async function renderShare() {
  const k = myKids.find(x => x.id === $('shareKid').value);
  const box = $('shareList'); box.innerHTML = '';
  if (!k) return;
  const fresh = await getDoc(doc(db, `parents/${me.uid}/children/${k.id}`));
  const cg = fresh.data()?.caregivers || {};
  const rows = Object.entries(cg).map(([uid, c]) => {
    const cur = c.role === 'logger' ? 'logger' : 'viewer';
    return `<div class="ub0ee5d82"><span>${esc(c.name || 'شريك')}</span>` +
      `<select class="roleSel" data-uid="${esc(uid)}" data-cur="${cur}" aria-label="الصلاحية">` +
      `<option value="viewer"${cur === 'viewer' ? ' selected' : ''}>${ROLE_AR.viewer}</option>` +
      `<option value="logger"${cur === 'logger' ? ' selected' : ''}>${ROLE_AR.logger}</option></select>` +
      `<button class="btn ghost rev" data-uid="${esc(uid)}">سحب الوصول</button></div>`;
  });
  const inv = await getDocs(query(collection(db, 'caregiverInvites'), where('parentId', '==', me.uid)));
  const pend = inv.docs.filter(d => d.data().childId === k.id && !d.data().used && d.data().expiresAt?.toMillis() > Date.now());
  const prow = pend.map(d => `<div class="ub0ee5d82"><span dir="ltr">${esc(d.id)}</span><span>${esc(ROLE_AR[d.data().role] || '')}</span><button class="btn ghost can" data-id="${esc(d.id)}">إلغاء</button></div>`);
  box.innerHTML = `<div class="muted ub493c786">الشركاء الحاليون (${rows.length}/5):</div>${rows.join('') || '<div class="tiny">لا يوجد</div>'}` +
    `<div class="muted uc8bdf9ed">دعوات لم تُستخدم بعد:</div>${prow.join('') || '<div class="tiny">لا يوجد</div>'}`;
  // تغيير صلاحية شريك موجود (مشاهد <-> مسجّل): ولي الأمر فقط، والقواعد تمنع أي شريك من رفع صلاحيته
  box.querySelectorAll('.roleSel').forEach(sel => sel.onchange = async () => {
    const next = sel.value === 'logger' ? 'logger' : 'viewer', prev = sel.dataset.cur;
    if (next === prev) return;
    const ask = next === 'logger'
      ? 'السماح لهذا الشريك بتسجيل قياسات ووجبات وجرعات للطفل؟'
      : 'تحويل هذا الشريك إلى مشاهدة فقط؟ لن يستطيع إضافة أو تعديل أو حذف أي سجل بعد الآن.';
    if (!confirm(ask)) { sel.value = prev; return; }
    sel.disabled = true;
    try {
      await updateDoc(doc(db, `parents/${me.uid}/children/${k.id}`), { ['caregivers.' + sel.dataset.uid + '.role']: next });
      msg('shareMsg', 'تم تغيير الصلاحية.', false);
      renderShare();
    } catch (e) {
      console.error(e); sel.value = prev; sel.disabled = false;
      msg('shareMsg', 'تعذر تغيير الصلاحية.', true);
    }
  });
  box.querySelectorAll('.rev').forEach(b => b.onclick = async () => {
    if (!confirm('سحب وصول هذا الشريك؟')) return;
    try { await updateDoc(doc(db, `parents/${me.uid}/children/${k.id}`), { ['caregivers.' + b.dataset.uid]: deleteField() }); renderShare(); }
    catch (e) { console.error(e); msg('shareMsg', 'تعذر سحب الوصول.', true); }
  });
  box.querySelectorAll('.can').forEach(b => b.onclick = async () => {
    try { await deleteDoc(doc(db, 'caregiverInvites', b.dataset.id)); renderShare(); }
    catch (e) { console.error(e); msg('shareMsg', 'تعذر إلغاء الدعوة.', true); }
  });
}

async function openShare() {
  await loadMyKids();
  $('shareKid').innerHTML = myKids.map(k => `<option value="${esc(k.id)}">${esc(kidName(k))}</option>`).join('');
  $('shareCode').textContent = ''; show('shareMsg', false);
  show('shareDlg', true);
  if (myKids.length) renderShare(); else msg('shareMsg', 'أضف طفلاً أولاً.', true);
}

async function createInvite() {
  const k = myKids.find(x => x.id === $('shareKid').value);
  if (!k) return;
  const code = genCode();
  try {
    await setDoc(doc(db, 'caregiverInvites', code), {
      parentId: me.uid, childId: k.id, role: $('shareRole').value,
      inviterName: myName().slice(0, 80), childName: kidName(k).slice(0, 80),
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + 71 * 3600 * 1000),
      used: false
    });
    $('shareCode').textContent = code;
    msg('shareMsg', 'الكود صالح 72 ساعة تقريباً ويُستخدم مرة واحدة. أرسله للشريك بنفسك.');
    renderShare();
  } catch (e) { console.error(e); msg('shareMsg', 'تعذر إنشاء الدعوة (ربما وصلت للحد الأقصى).', true); }
}

let pendingInvite = null;
async function previewCode() {
  const code = $('joinCode').value.trim().toUpperCase();
  pendingInvite = null; show('joinGo', false);
  if (!/^CARE-[A-HJ-NP-Z2-9]{8}$/.test(code)) { msg('joinMsg', 'صيغة الكود غير صحيحة.', true); return; }
  try {
    const s = await getDoc(doc(db, 'caregiverInvites', code));
    const d = s.exists() ? s.data() : null;
    if (!d || d.used || !d.expiresAt || d.expiresAt.toMillis() < Date.now()) { msg('joinMsg', 'الكود غير صحيح أو منتهي أو مستخدم.', true); return; }
    if (d.parentId === me.uid) { msg('joinMsg', 'هذا كود لطفلك أنت.', true); return; }
    pendingInvite = { code, ...d };
    msg('joinMsg', `دعوة من ${d.inviterName || 'ولي أمر'} لمتابعة ${d.childName || 'طفل'} بصلاحية ${ROLE_AR[d.role]}. اضغط قبول للتأكيد.`);
    show('joinGo', true);
  } catch (e) { console.error(e); msg('joinMsg', 'تعذر التحقق من الكود.', true); }
}

async function acceptInvite() {
  const d = pendingInvite; if (!d) return;
  try {
    const b = writeBatch(db);
    b.update(doc(db, 'caregiverInvites', d.code), { used: true, redeemedBy: me.uid, redeemedAt: serverTimestamp() });
    b.update(doc(db, `parents/${d.parentId}/children/${d.childId}`), {
      ['caregivers.' + me.uid]: { role: d.role, name: myName().slice(0, 80), addedAt: serverTimestamp(), inviteCode: d.code }
    });
    b.set(doc(db, 'users', me.uid), { sharedChildren: arrayUnion({ parentId: d.parentId, childId: d.childId }) }, { merge: true });
    await b.commit();
    msg('joinMsg', 'تم الانضمام ✔️'); show('joinGo', false); pendingInvite = null;
    loadShared();
  } catch (e) { console.error(e); msg('joinMsg', 'تعذر قبول الدعوة (قد تكون وصلت للحد الأقصى أو انتهت).', true); }
}

async function loadShared() {
  const sec = $('sharedSection'); if (!sec) return;
  let list = [];
  try { list = (await getDoc(doc(db, 'users', me.uid))).data()?.sharedChildren || []; } catch (e) { return; }
  const ok = [];
  for (const x of list) {
    try {
      const s = await getDoc(doc(db, `parents/${x.parentId}/children/${x.childId}`));
      const c = s.exists() ? s.data() : null;
      const cg = c?.caregivers?.[me.uid];
      if (cg) ok.push({ ...x, name: c.identity?.name || c.name || 'الطفل', role: cg.role });
      else await updateDoc(doc(db, 'users', me.uid), { sharedChildren: arrayRemove(x) }).catch(() => {});
    } catch (e) {
      await updateDoc(doc(db, 'users', me.uid), { sharedChildren: arrayRemove(x) }).catch(() => {});
    }
  }
  sec.classList.toggle('hidden', !ok.length);
  $('sharedGrid').innerHTML = ok.map(x => {
    const q = `?child=${encodeURIComponent(x.childId)}&parentId=${encodeURIComponent(x.parentId)}`;
    return `<div class="kid-card"><h3>${esc(x.name)}</h3><span class="kc-meta">صلاحيتك: ${esc(ROLE_AR[x.role] || '')}</span>
      <div class="kc-actions"><a class="btn primary" href="measurements.html${q}">القياسات</a><a class="btn secondary" href="meals.html${q}">الوجبات</a><a class="btn secondary" href="reports.html${q}">التقارير</a>
      <button class="btn ghost leave" data-p="${esc(x.parentId)}" data-c="${esc(x.childId)}">خروج</button></div></div>`;
  }).join('');
  $('sharedGrid').querySelectorAll('.leave').forEach(b => b.onclick = async () => {
    if (!confirm('الخروج من متابعة هذا الطفل؟')) return;
    try {
      await updateDoc(doc(db, `parents/${b.dataset.p}/children/${b.dataset.c}`), { ['caregivers.' + me.uid]: deleteField() });
      await updateDoc(doc(db, 'users', me.uid), { sharedChildren: arrayRemove({ parentId: b.dataset.p, childId: b.dataset.c }) });
      loadShared();
    } catch (e) { console.error(e); alert('تعذر الخروج.'); }
  });
}

onAuthStateChanged(auth, u => {
  if (!u) return;
  me = u;
  $('openShareDlg')?.addEventListener('click', openShare);
  $('shareClose')?.addEventListener('click', () => show('shareDlg', false));
  $('shareKid')?.addEventListener('change', renderShare);
  $('shareMake')?.addEventListener('click', createInvite);
  $('openJoinDlg')?.addEventListener('click', () => { $('joinCode').value = ''; show('joinMsg', false); show('joinGo', false); show('joinDlg', true); });
  $('joinClose')?.addEventListener('click', () => show('joinDlg', false));
  $('joinCheck')?.addEventListener('click', previewCode);
  $('joinGo')?.addEventListener('click', acceptInvite);
  loadShared();
});
