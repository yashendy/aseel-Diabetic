import { app, auth, db } from './firebase-config.js';
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import { clearSessionData } from './session-clear.js';
import { civilRef, legacyCivil } from './civil-id.js';
import { getDoc as getDocCivil } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { collection, collectionGroup, query, where, getDocs, getDoc, doc, setDoc, updateDoc, deleteDoc, deleteField, serverTimestamp, orderBy, limit } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-functions.js";

const $ = id => document.getElementById(id);
let CURRENT_ADMIN = null;
let ALL_DOCTORS_APPROVED = [];   
let ALL_DOCTORS_PENDING = [];
let ALL_CHILDREN = [];  
let DOCTOR_PATIENT_COUNTS = {};
let ACTIVE_CHILD_FILTER = 'all';

// الموافقة صريحة (opt-in): مفعّلة فقط إذا كانت true أو sharingConsent.doctor === true
// (نفس منطق قواعد Firestore والـ Cloud Function)
function consentActive(child) {
  const v = child?.sharingConsent;
  if (v === true) return true;
  return !!(v && typeof v === 'object' && v.doctor === true);
}

// --- نظام اللايت/دارك مود ---
const themeBtn = $('themeToggle');
const currentTheme = localStorage.getItem('adminTheme') || 'dark';
if (currentTheme === 'light') document.documentElement.setAttribute('data-theme', 'light');
if (themeBtn) themeBtn.textContent = currentTheme === 'light' ? '🌙' : '🌞';

if (themeBtn) {
  themeBtn.onclick = () => {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    if (isLight) {
      document.documentElement.removeAttribute('data-theme');
      localStorage.setItem('adminTheme', 'dark');
      themeBtn.textContent = '🌞';
    } else {
      document.documentElement.setAttribute('data-theme', 'light');
      localStorage.setItem('adminTheme', 'light');
      themeBtn.textContent = '🌙';
    }
  };
}

// دالة منع أكواد الاختراق (Security)
function escapeHtml(s) { 
  return (s ?? '').toString().replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])); 
}

/* 1. التحقق من صلاحيات الأدمن */
onAuthStateChanged(auth, async (user) => {
  if (!user) { location.href = 'index.html'; return; }
  
  $('loader').classList.remove('hidden');
  
  try {
    const uSnap = await getDoc(doc(db, 'users', user.uid));
    const role = uSnap.exists() ? (uSnap.data()?.role) : null;
    
    if (role !== 'admin') {
      alert('🚫 تم الرفض: هذه الصفحة مخصصة للإدارة العليا فقط.');
      location.href = 'index.html';
      return;
    }

    CURRENT_ADMIN = user;
    if ($('adminName')) $('adminName').textContent = user.displayName || user.email || 'Admin';
    
    await loadLists();
    wireEvents();
  } catch (err) {
    console.error("Authentication Error:", err);
  } finally {
    $('loader').classList.add('hidden');
  }
});

/* 2. ربط الأحداث */
function wireEvents() {
  if ($('btnSignOut')) $('btnSignOut').onclick = () => (clearSessionData(), signOut(auth));
  if ($('btnRefreshLists')) $('btnRefreshLists').onclick = loadLists;
  if ($('btnOpenAssign')) $('btnOpenAssign').onclick = openAssignModal;
  if ($('btnCloseModal')) $('btnCloseModal').onclick = closeAssignModal;
  if ($('btnCancelAssign')) $('btnCancelAssign').onclick = closeAssignModal;
  if ($('btnAssign')) $('btnAssign').onclick = assignNow;
  if ($('childSearch')) $('childSearch').oninput = filterChildrenTable;
  if ($('doctorSearch')) $('doctorSearch').oninput = filterDoctorsTable;

  // فلاتر جدول الأطفال
  const filterWrap = $('childrenFilterChips');
  if (filterWrap) {
    filterWrap.onclick = e => {
      const btn = e.target.closest('.chip-btn');
      if (!btn) return;
      filterWrap.querySelectorAll('.chip-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      ACTIVE_CHILD_FILTER = btn.dataset.filter || 'all';
      filterChildrenTable();
    };
  }
}

/* 3. تحميل قواعد البيانات */
async function loadLists() {
  $('loader').classList.remove('hidden');
  await Promise.all([loadDoctors(), loadChildren(), loadFoodStats(), loadDietitians()]);
  loadSuggestions();
  
  if ($('doctorsApproved')) $('doctorsApproved').textContent = ALL_DOCTORS_APPROVED.length;
  if ($('doctorsPending')) $('doctorsPending').textContent = ALL_DOCTORS_PENDING.length;
  if ($('childrenCount')) $('childrenCount').textContent = ALL_CHILDREN.length;
  
  $('loader').classList.add('hidden');
}

/* اقتراحات المساعد (تُكتب من المستخدمين وتُقرأ هنا فقط؛ لا يُرسل شيء خارج المنصة) */
async function loadSuggestions() {
  const list = $('sugList'); const cnt = $('sugCount');
  if (!list) return;
  try {
    const snap = await getDocs(query(collection(db, 'admin', 'global', 'featureSuggestions'), orderBy('createdAt', 'desc'), limit(50)));
    list.innerHTML = '';
    let pending = 0;
    if (snap.empty) {
      const e = document.createElement('div'); e.style.cssText = 'color:var(--muted);font-size:13px;padding:8px;';
      e.textContent = 'لا توجد اقتراحات حتى الآن.'; list.appendChild(e);
    }
    snap.forEach(d => {
      const x = d.data();
      if (x.status === 'pending') pending++;
      const row = document.createElement('div');
      row.style.cssText = 'padding:12px;border:1px solid rgba(148,163,184,.3);border-radius:12px;';
      const t = document.createElement('div'); t.style.cssText = 'font-size:14px;line-height:1.7;white-space:pre-wrap;';
      t.textContent = x.text || '';
      const meta = document.createElement('div'); meta.style.cssText = 'font-size:12px;color:var(--muted);margin-top:6px;';
      const when = x.createdAt && x.createdAt.toDate ? x.createdAt.toDate().toLocaleString('ar-EG') : '';
      meta.textContent = `${x.status === 'pending' ? 'جديد' : 'تمت المراجعة'} • ${x.page || ''} • ${when}`;
      const acts = document.createElement('div'); acts.style.cssText = 'display:flex;gap:8px;margin-top:8px;';
      if (x.status === 'pending') {
        const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'btn ghost'; ok.textContent = 'تمت المراجعة';
        ok.onclick = async () => { ok.disabled = true; await updateDoc(d.ref, { status: 'reviewed', reviewedAt: serverTimestamp() }); loadSuggestions(); };
        acts.appendChild(ok);
      }
      const del = document.createElement('button'); del.type = 'button'; del.className = 'btn ghost'; del.textContent = 'حذف';
      del.onclick = async () => { if (!confirm('حذف هذا الاقتراح؟')) return; await deleteDoc(d.ref); loadSuggestions(); };
      acts.appendChild(del);
      row.append(t, meta, acts); list.appendChild(row);
    });
    if (cnt) cnt.textContent = pending ? `${pending} جديد` : '0 جديد';
  } catch (err) {
    console.warn('suggestions load failed:', err?.code || err);
    if (cnt) cnt.textContent = 'تعذر التحميل';
  }
}

/* إحصائيات مكتبة الأطعمة والطلبات المعلقة */
async function loadFoodStats() {
  try {
    const reqsQuery = query(collection(db, 'admin', 'global', 'foodRequests'), where('status', '==', 'pending'));
    const reqsSnap = await getDocs(reqsQuery);
    const count = reqsSnap.size;

    const navBadge = $('navReqBadge');
    const pendingBadge = $('pendingReqBadge');
    const pendingCount = $('pendingReqCount');

    if (count > 0) {
      if (navBadge) { navBadge.textContent = count; navBadge.classList.remove('hidden'); }
      if (pendingBadge) pendingBadge.classList.remove('hidden');
      if (pendingCount) pendingCount.textContent = count;
    } else {
      if (navBadge) navBadge.classList.add('hidden');
      if (pendingBadge) pendingBadge.classList.add('hidden');
    }

    const foodsSnap = await getDocs(collection(db, 'admin', 'global', 'foodItems'));
    if ($('foodItemsCount')) $('foodItemsCount').textContent = `${foodsSnap.size} صنف`;
  } catch (err) {
    console.warn("تعذر جلب إحصائيات مكتبة الطعام:", err);
  }
}

/* جلب الأطباء مع إضافة المركز */
async function loadDoctors() {
  ALL_DOCTORS_APPROVED = []; 
  ALL_DOCTORS_PENDING = [];
  try {
    // الأطباء المعتمدون (doctor) + الأطباء بانتظار الاعتماد (doctor-pending: حسابات سجّلت من register.html)
    const qy = query(collection(db, 'users'), where('role', 'in', ['doctor', 'doctor-pending']));
    const snap = await getDocs(qy);
    snap.forEach(s => {
      const d = s.data();
      const docData = { 
        uid: s.id, 
        name: d.displayName || d.name || 'طبيب', 
        email: d.email || '—', 
        center: d.center || d.clinic || d.email || 'عيادة عامة', 
        isApproved: d.isApproved 
      };
      
      if (d.isApproved === true) ALL_DOCTORS_APPROVED.push(docData);
      else ALL_DOCTORS_PENDING.push(docData);
    });
    renderPendingDoctors();
    renderApprovedDoctors(ALL_DOCTORS_APPROVED);
  } catch (e) {
    console.error("Error loading doctors:", e);
  }
}

/* أخصائيو التغذية: دور مستقل يعتمده الأدمن (لا يدخل في قوائم الأطباء ولا في إسناد الأطفال) */
async function loadDietitians() {
  const tbody = $('dietitiansTbody');
  if (!tbody) return;
  try {
    const snap = await getDocs(query(collection(db, 'users'), where('role', 'in', ['dietitian', 'dietitian-pending'])));
    const rows = [];
    snap.forEach(s => {
      const d = s.data();
      rows.push({ uid: s.id, name: d.displayName || d.name || 'أخصائي تغذية', email: d.email || '—', approved: d.role === 'dietitian' && d.isApproved === true, rejected: d.status === 'rejected' });
    });
    const apprN = rows.filter(r => r.approved).length;
    // المرفوض لا يُحسب «بانتظار»
    const pendN = rows.filter(r => !r.approved && !r.rejected).length;
    if ($('dietitiansApproved')) $('dietitiansApproved').textContent = apprN;
    if ($('dietitiansPending')) $('dietitiansPending').textContent = pendN;
    tbody.innerHTML = '';
    if (!rows.length) { tbody.innerHTML = '<tr><td colspan="4" class="u40925688">لا يوجد أخصائيو تغذية.</td></tr>'; return; }
    rows.forEach(r => {
      const tr = document.createElement('tr');
      const badge = r.approved ? '<span class="badge ok">معتمد</span>' : (r.rejected ? '<span class="badge">مرفوض</span>' : '<span class="badge warn">جديد</span>');
      tr.innerHTML = `
        <td><div class="u043cdaec">${escapeHtml(r.name)}</div></td>
        <td>${escapeHtml(r.email)}</td>
        <td>${badge}</td>
        <td class="u539b047e">
          ${r.approved
            ? '<button class="btn-sm btn-danger-outline u79b9b3bc" data-act="revoke">⛔ إلغاء الاعتماد</button>'
            : '<button class="btn primary btn-sm" data-act="approve">✅ اعتماد</button> <button class="btn-sm btn-danger-outline u79b9b3bc" data-act="reject">❌ رفض</button>'}
        </td>`;
      // لا onclick مضمّن: بيانات المستخدم لا تدخل أبداً في سياق JavaScript
      tr.querySelector('[data-act="approve"]')?.addEventListener('click', () => window.approveDietitian(r.uid, r.name));
      tr.querySelector('[data-act="reject"]')?.addEventListener('click', () => window.setDietitianState(r.uid, r.name, 'reject'));
      tr.querySelector('[data-act="revoke"]')?.addEventListener('click', () => window.setDietitianState(r.uid, r.name, 'revoke'));
      tbody.appendChild(tr);
    });
  } catch (e) {
    console.error('Error loading dietitians:', e);
  }
}

window.approveDietitian = async function(uid, name) {
  if (!confirm(`اعتماد "${name}" كأخصائي تغذية؟\nسيتمكن من تعديل مكتبة الأصناف مباشرة ومعالجة اقتراحات أولياء الأمور، ولن يرى أي بيانات أطفال.`)) return;
  $('loader').classList.remove('hidden');
  try {
    await updateDoc(doc(db, 'users', uid), { role: 'dietitian', isApproved: true, status: 'approved', updatedAt: serverTimestamp() });
    alert('تم الاعتماد بنجاح ✅');
    await loadDietitians();
  } catch (e) { console.error(e); alert('حدث خطأ: ' + e.message); }
  finally { $('loader').classList.add('hidden'); }
};

window.setDietitianState = async function(uid, name, kind) {
  const revoke = kind === 'revoke';
  if (!confirm(revoke ? `إلغاء اعتماد "${name}"؟ لن يتمكن من تعديل المكتبة.` : `رفض طلب "${name}"؟`)) return;
  $('loader').classList.remove('hidden');
  try {
    // الإلغاء يُرجع الدور إلى dietitian-pending حتى يسقط أي امتياز فوراً
    await updateDoc(doc(db, 'users', uid), revoke
      ? { role: 'dietitian-pending', isApproved: false, status: 'revoked', updatedAt: serverTimestamp() }
      : { isApproved: false, status: 'rejected', updatedAt: serverTimestamp() });
    await loadDietitians();
  } catch (e) { console.error(e); alert('حدث خطأ: ' + e.message); }
  finally { $('loader').classList.add('hidden'); }
};

/* جلب الأطفال وربطهم بالأطباء (مع دعم المسار المباشر كخطة بديلة لحصانة الصلاحيات) */
async function loadChildren() {
  try {
    let docsList = [];
    
    // 1. المحاولة الأولى: عبر collectionGroup
    try {
      const qy = query(collectionGroup(db, 'children'));
      const snap = await getDocs(qy);
      snap.forEach(s => docsList.push(s));
    } catch (cgErr) {
      console.warn("تعذر الجلب عبر collectionGroup (بسبب قيود القواعد أو الفهرس)، التبديل التلقائي للمسار المباشر للأسر:", cgErr);
      
      // 2. المحاولة البديلة: جلب حسابات المستخدمين/الأسر وفحص أطفال كل أسرة مباشرة
      const usersSnap = await getDocs(collection(db, 'users'));
      const parentDocs = usersSnap.docs.filter(u => {
        const r = u.data()?.role;
        return r === 'parent' || !r || r === 'user';
      });

      await Promise.all(parentDocs.map(async pDoc => {
        try {
          const cSnap = await getDocs(collection(db, 'parents', pDoc.id, 'children'));
          cSnap.docs.forEach(cd => {
            cd._parentData = pDoc.data();
            docsList.push(cd);
          });
        } catch (cErr) {
          console.warn(`فحص أطفال الأسرة ${pDoc.id}:`, cErr);
        }
      }));
    }

    ALL_CHILDREN = [];
    DOCTOR_PATIENT_COUNTS = {};

    const doctorMap = {};
    ALL_DOCTORS_APPROVED.forEach(d => { doctorMap[d.uid] = d; });

    let assignedCount = 0;

    docsList.forEach(s => {
      const parts = s.ref.path.split('/');
      const parentId = parts[1], childId = parts[3];
      const d = s.data();
      const parentUser = s._parentData || {};
      const parentName = d?.parentName || parentUser?.name || parentUser?.displayName || parentUser?.email || parentId;
      const consent = consentActive(d);

      const docUid = d?.assignedDoctor || null;
      let docName = d?.assignedDoctorInfo?.name || null;
      let docCenter = d?.assignedDoctorInfo?.center || null;

      if (docUid) {
        assignedCount++;
        DOCTOR_PATIENT_COUNTS[docUid] = (DOCTOR_PATIENT_COUNTS[docUid] || 0) + 1;
        if (!docName && doctorMap[docUid]) {
          docName = doctorMap[docUid].name;
          docCenter = doctorMap[docUid].center;
        }
      }

      ALL_CHILDREN.push({ 
        parentId, 
        childId, 
        name: d?.name || '—', 
        civilId: legacyCivil(d),
        parentPhone: String(d?.emergencyContact?.phone || '').trim(),
        parentName: parentName, 
        assignedDoctor: docUid,
        assignedDoctorName: docName,
        assignedDoctorCenter: docCenter,
        consent: !!consent 
      });
    });

    // الرقم المدني من الوثيقة الخاصة (يتغلّب على الحقل القديم إن وُجد)
    await Promise.all(ALL_CHILDREN.map(async c => {
      try {
        const s = await getDocCivil(civilRef(db, c.parentId, c.childId));
        if (s.exists()) c.civilId = String(s.data().civilId || '').trim();
      } catch (e) { /* يبقى الحقل القديم إن وُجد */ }
    }));

    // تحديث العدادات الإجمالية
    if ($('assignedChildrenCount')) $('assignedChildrenCount').textContent = assignedCount;
    if ($('childrenHint')) $('childrenHint').textContent = ALL_CHILDREN.length;

    // تحديث أرقام الفلاتر
    const countAll = ALL_CHILDREN.length;
    const countUnassigned = ALL_CHILDREN.filter(c => !c.assignedDoctor).length;
    const countAssigned = assignedCount;
    const countNoConsent = ALL_CHILDREN.filter(c => !c.consent).length;

    if ($('countAll')) $('countAll').textContent = countAll;
    if ($('countUnassigned')) $('countUnassigned').textContent = countUnassigned;
    if ($('countAssigned')) $('countAssigned').textContent = countAssigned;
    if ($('countNoConsent')) $('countNoConsent').textContent = countNoConsent;

    // إعادة رسم جدول الأطباء لتحديث عداد المرضى لكل طبيب
    renderApprovedDoctors(ALL_DOCTORS_APPROVED);

    // تطبيق الفلتر الحالي على جدول الأطفال
    filterChildrenTable();
  } catch (e) {
    console.error("Error loading children:", e);
    if ($('childrenTbody')) $('childrenTbody').innerHTML = `<tr><td colspan="3" class="uf981571f">لا توجد بيانات أطفال متاحة حالياً.</td></tr>`;
  }
}

/* 4. البحث والفلترة داخل الجداول */
function filterChildrenTable() {
  const search = ($('childSearch').value || '').trim().toLowerCase();
  
  let list = ALL_CHILDREN;

  if (ACTIVE_CHILD_FILTER === 'unassigned') {
    list = list.filter(c => !c.assignedDoctor);
  } else if (ACTIVE_CHILD_FILTER === 'assigned') {
    list = list.filter(c => !!c.assignedDoctor);
  } else if (ACTIVE_CHILD_FILTER === 'noconsent') {
    list = list.filter(c => !c.consent);
  }

  if (search) {
    list = list.filter(c => 
      (c.name || '').toLowerCase().includes(search) || 
      (c.parentName || '').toLowerCase().includes(search) ||
      (c.assignedDoctorName || '').toLowerCase().includes(search)
    );
  }

  renderChildrenTable(list);
}

function filterDoctorsTable() {
  const t = ($('doctorSearch').value || '').trim().toLowerCase();
  renderApprovedDoctors(ALL_DOCTORS_APPROVED.filter(d => (d.name || '').toLowerCase().includes(t) || (d.email || '').toLowerCase().includes(t) || (d.center || '').toLowerCase().includes(t)));
}

/* 5. رسم الجداول */
function renderPendingDoctors() {
  const tbody = $('pendingDoctorsTbody'); 
  if (!tbody) return;
  tbody.innerHTML = '';
  if (!ALL_DOCTORS_PENDING.length) { 
    tbody.innerHTML = `<tr><td colspan="4" class="u40925688">لا يوجد أطباء بانتظار الاعتماد.</td></tr>`; 
    return; 
  }
  
  ALL_DOCTORS_PENDING.forEach(d => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>
        <div class="u043cdaec">${escapeHtml(d.name || '—')}</div>
        <div class="u7459e625">🏥 ${escapeHtml(d.center)}</div>
      </td>
      <td>${escapeHtml(d.email)}</td>
      <td><span class="badge warn">جديد</span></td>
      <td class="u539b047e">
        <button class="btn primary btn-sm" data-act="approve">✅ اعتماد</button>
        <button class="btn-sm btn-danger-outline u79b9b3bc" data-act="reject">❌ رفض</button>
      </td>`;
    // لا onclick مضمّن: بيانات الطبيب لا تدخل أبداً في سياق JavaScript
    tr.querySelector('[data-act="approve"]').addEventListener('click', () => window.approveDoctor(d.uid));
    tr.querySelector('[data-act="reject"]').addEventListener('click', () => window.rejectDoctor(d.uid, d.name));
    tbody.appendChild(tr);
  });
}

function renderApprovedDoctors(list) {
  const tbody = $('doctorsTbody'); 
  if (!tbody) return;
  tbody.innerHTML = '';
  if (!list.length) { 
    tbody.innerHTML = `<tr><td colspan="2" class="u40925688">لا يوجد أطباء معتمدين.</td></tr>`; 
    return; 
  }
  
  for (const d of list) {
    const patientCount = DOCTOR_PATIENT_COUNTS[d.uid] || 0;
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>
        <div class="ub93b8ba4">
          <span>${escapeHtml(d.name)}</span>
          <button type="button" class="btn-sm btn-danger-outline" title="إلغاء اعتماد الطبيب" data-act="revoke">إلغاء الاعتماد</button>
        </div>
        <div class="uef2d7f37">🏥 ${escapeHtml(d.center)}</div>
        <div class="udf5d8519">👶 المرضى المسندين: <b>${patientCount}</b></div>
      </td>
      <td class="uf6e3cddb">
        <input type="radio" name="doctorPick" value="${escapeHtml(d.uid)}" data-name="${escapeHtml(d.name||'')}" data-email="${escapeHtml(d.email||'')}" class="ud1abbd74">
      </td>
    `;
    tr.querySelector('[data-act="revoke"]').addEventListener('click', () => window.revokeDoctorApproval(d.uid, d.name));
    tbody.appendChild(tr);
  }
}

// الرقم المدني: مُقنَّع افتراضياً (آخر 4 أرقام) مع زر إظهار
function maskCivil(v) { return v.length > 4 ? '•'.repeat(v.length - 4) + v.slice(-4) : v; }
function toggleCivil(btn) {
  const span = btn.parentElement.querySelector('.civil-val');
  const full = span.dataset.civil;
  const show = span.dataset.shown !== '1';
  span.dataset.shown = show ? '1' : '0';
  span.textContent = show ? full : maskCivil(full);
  btn.textContent = show ? 'إخفاء' : 'إظهار';
};

function renderChildrenTable(list) {
  const tbody = $('childrenTbody'); 
  if (!tbody) return;
  tbody.innerHTML = '';
  if (!list.length) { 
    tbody.innerHTML = `<tr><td colspan="3" class="u56fbea67">لا توجد بيانات مطابقة للفلتر المحدد.</td></tr>`; 
    return; 
  }
  
  for (const c of list) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>
        <div class="ube4c256e">${escapeHtml(c.name)}</div>
        <div class="uac677e03">ولي الأمر: ${escapeHtml(c.parentName || 'غير مسجل')}${c.parentPhone ? ` — 📞 <span dir="ltr">${escapeHtml(c.parentPhone)}</span>` : ''}</div>
        ${c.civilId ? `<div class="u71ea53f2">
          <span>🪪 الرقم المدني:</span>
          <span class="civil-val u30e3917d" dir="ltr" data-civil="${escapeHtml(c.civilId)}" data-shown="0">${escapeHtml(maskCivil(c.civilId))}</span>
          <button type="button" class="btn-sm" data-act="toggle-civil">إظهار</button>
        </div>` : ''}
        ${c.assignedDoctor ? `
          <div class="ud9e7d21f">
            <span>👨‍⚕️ <b>${escapeHtml(c.assignedDoctorName || 'طبيب مسند')}</b></span>
            <button type="button" class="btn-sm btn-danger-outline" data-act="unassign">فك الارتباط ✕</button>
          </div>
        ` : `<div class="u7deabcd4">⏳ لم يتم إسناد طبيب بعد</div>`}
      </td>
      <td>
        <div class="u0c997b87">
          ${c.consent ? '<span class="badge">✅ مُصرّح بالمشاركة</span>' : '<span class="badge err">❌ غير مُصرّح</span>'}
          ${c.assignedDoctor ? `<span class="badge ue35629f1">🔗 مسند</span>` : '<span class="badge warn">حُر</span>'}
        </div>
      </td>
      <td class="uf6e3cddb">
        <input type="radio" name="childPick" value="${escapeHtml(`${c.parentId}|${c.childId}`)}" data-name="${escapeHtml(c.name||'')}" class="ud1abbd74">
      </td>
    `;
    tr.querySelector('[data-act="toggle-civil"]')?.addEventListener('click', (e) => toggleCivil(e.currentTarget));
    const unBtn = tr.querySelector('[data-act="unassign"]');
    if (unBtn) unBtn.addEventListener('click', () => window.unassignDoctor(c.parentId, c.childId, c.name));
    tbody.appendChild(tr);
  }
}

/* 6. منطق الاعتماد والإسناد وفك الارتباط */
window.approveDoctor = async function(uid) {
  if (!confirm('هل أنت متأكد من اعتماد هذا الطبيب؟')) return;
  $('loader').classList.remove('hidden');
  try {
    // الاعتماد = isApproved + تحويل الدور من doctor-pending إلى doctor (المستخدم نفسه لا يستطيع تغيير دوره)
    await updateDoc(doc(db, 'users', uid), { role: 'doctor', isApproved: true, status: 'approved', updatedAt: serverTimestamp() });
    alert('تم الاعتماد بنجاح! ✅');
    await loadLists();
  } catch (e) { 
    console.error(e); 
    alert('حدث خطأ: ' + e.message); 
  } finally {
    $('loader').classList.add('hidden');
  }
};

window.rejectDoctor = async function(uid, doctorName) {
  if (!confirm(`هل تريد رفض طلب الطبيب "${doctorName}"؟`)) return;
  $('loader').classList.remove('hidden');
  try {
    await updateDoc(doc(db, 'users', uid), { isApproved: false, status: 'rejected', updatedAt: serverTimestamp() });
    alert(`تم رفض طلب الطبيب "${doctorName}".`);
    await loadLists();
  } catch (e) {
    console.error(e);
    alert('حدث خطأ: ' + e.message);
  } finally {
    $('loader').classList.add('hidden');
  }
};

window.revokeDoctorApproval = async function(uid, doctorName) {
  if (!confirm(`هل أنت متأكد من إلغاء اعتماد الطبيب "${doctorName}"؟\nلن يتمكن الطبيب من الوصول لبيانات الأطفال حتى يعاد اعتماده.`)) return;
  $('loader').classList.remove('hidden');
  try {
    await updateDoc(doc(db, 'users', uid), { isApproved: false, updatedAt: serverTimestamp() });
    alert(`تم إلغاء اعتماد الطبيب "${doctorName}".`);
    await loadLists();
  } catch (e) {
    console.error("Revoke error:", e);
    alert("حدث خطأ أثناء إلغاء الاعتماد: " + e.message);
  } finally {
    $('loader').classList.add('hidden');
  }
};

window.unassignDoctor = async function(parentId, childId, childName) {
  if (!confirm(`هل أنت متأكد من فك ارتباط الطفل "${childName}" بالطبيب المعالج؟\nسيتم إلغاء وصول الطبيب لسجلات المريض.`)) return;
  $('loader').classList.remove('hidden');
  try {
    const ref = doc(db, `parents/${parentId}/children/${childId}`);
    await updateDoc(ref, {
      assignedDoctor: deleteField(),
      assignedDoctorInfo: deleteField(),
      sharingConsent: { doctor: false },
      shareDoctor: deleteField(),      // حقل قديم لم يعد يُستخدم
      updatedAt: serverTimestamp()
    });
    alert(`تم فك الارتباط للطفل "${childName}" بنجاح! ✅`);
    await loadLists();
  } catch (e) {
    console.error("Unassign error:", e);
    alert("تعذر فك الارتباط: " + e.message);
  } finally {
    $('loader').classList.add('hidden');
  }
};

function openAssignModal() {
  const childSel = document.querySelector('input[name="childPick"]:checked');
  const docSel   = document.querySelector('input[name="doctorPick"]:checked');

  if (!childSel || !docSel) { alert('⚠️ الرجاء تحديد طفل وطبيب من الجداول أولاً.'); return; }

  $('childSelect').innerHTML = ''; $('doctorSelect').innerHTML = '';

  const [parentId, childId] = childSel.value.split('|');
  const childName = childSel.dataset.name || '';
  const doctorUid = docSel.value;
  const doctorName = docSel.dataset.name || '';
  const doctorEmail = docSel.dataset.email || '';

  const cOpt = document.createElement('option');
  cOpt.value = `${parentId}|${childId}`; cOpt.textContent = childName;
  $('childSelect').appendChild(cOpt);
  const dOpt = document.createElement('option');
  dOpt.value = doctorUid; dOpt.dataset.name = doctorName; dOpt.dataset.email = doctorEmail;
  dOpt.textContent = `${doctorName} (${doctorEmail})`;
  $('doctorSelect').appendChild(dOpt);

  $('modalStatus').textContent = '';
  $('assignModal').classList.remove('hidden');
}

function closeAssignModal() { $('assignModal').classList.add('hidden'); }

async function assignNow() {
  const [parentId, childId] = $('childSelect').value.split('|');
  const dSel = $('doctorSelect');
  const doctorUid = dSel.value;
  const doctorName = dSel.selectedOptions[0]?.dataset.name || '';
  const doctorEmail = dSel.selectedOptions[0]?.dataset.email || '';

  try {
    $('btnAssign').disabled = true; $('btnAssign').textContent = "جاري الاعتماد...";
    const ref = doc(db, `parents/${parentId}/children/${childId}`);

    await updateDoc(ref, {
      assignedDoctor: doctorUid,
      assignedDoctorInfo: { uid: doctorUid, name: doctorName || null, email: doctorEmail || null },
      parentId: parentId,
      shareDoctor: deleteField(),      // حقل قديم لم يعد يُستخدم
      updatedAt: serverTimestamp()
    });

    // فهرس مرضى الطبيب (doctors/{id}/patients/{childId}) تنشئه وتحدّثه Cloud Function تلقائياً،
    // ولا يُكتب من الواجهة (القواعد الجديدة تمنع ذلك).

    $('modalStatus').style.color = "var(--success)";
    $('modalStatus').textContent = '✅ تم ربط الطبيب بالمريض بنجاح!';
    setTimeout(() => { closeAssignModal(); loadLists(); }, 1500);
  } catch (e) {
    console.error(e);
    $('modalStatus').style.color = "var(--danger)";
    $('modalStatus').textContent = '❌ تعذّر الإسناد. تحقّق من الصلاحيات والاتصال.';
  } finally {
    $('btnAssign').disabled = false; $('btnAssign').textContent = "✅ اعتماد الإسناد الآن";
  }
}

/* ========================================================= */
/* المساعد الذكي (Gemini): يعمل عبر الدالة الآمنة askGemini                 */
/* المفتاح محفوظ في Secret Manager على الخادم، ولا يُدخل ولا يُخزَّن من المتصفح */
/* ========================================================= */
const globalKeyInput = $('globalGeminiKeyInput');
const btnSaveGlobalAiKey = $('btnSaveGlobalAiKey');
const btnTestGlobalAiKey = $('btnTestGlobalAiKey');
const aiGlobalKeyMsg = $('aiGlobalKeyMsg');
const aiGlobalStatusBadge = $('aiGlobalStatusBadge');
const askGemini = httpsCallable(getFunctions(app, 'europe-west1'), 'askGemini', { timeout: 25000 });

// تنظيف أي مفتاح قديم مخزّن في هذا المتصفح
try { localStorage.removeItem('aseel_gemini_key'); } catch (e) {}

// إخفاء إدخال المفتاح وزر الحفظ (لم يعودا مستخدمين)
if (globalKeyInput && globalKeyInput.parentElement) globalKeyInput.parentElement.style.display = 'none';
if (btnSaveGlobalAiKey) btnSaveGlobalAiKey.style.display = 'none';
const aiSection = aiGlobalStatusBadge ? aiGlobalStatusBadge.closest('section') : null;
const aiHint = aiSection ? aiSection.querySelector('p') : null;
if (aiHint) {
  aiHint.innerHTML = 'المساعد الذكي يعمل عبر دالة آمنة على خادم المنصة، ومفتاح <b>Google Gemini</b> محفوظ هناك ولا يصل لأي متصفح. ' +
    'لتغيير المفتاح استخدم الأمر <code dir="ltr">firebase functions:secrets:set GEMINI_API_KEY</code> ثم أعد نشر الدوال. ' +
    'اضغط <b>فحص الاتصال</b> للتأكد أن المساعد يعمل.';
}

function setAiBadge(text, color, bg) {
  if (!aiGlobalStatusBadge) return;
  aiGlobalStatusBadge.textContent = text;
  aiGlobalStatusBadge.style.color = color;
  aiGlobalStatusBadge.style.background = bg;
}

async function loadGlobalAiSettings() {
  setAiBadge('🔒 المفتاح محفوظ على الخادم', '#a78bfa', 'rgba(139, 92, 246, 0.2)');
}
loadGlobalAiSettings();

if (btnTestGlobalAiKey) {
  btnTestGlobalAiKey.textContent = 'فحص الاتصال ⚡';
  btnTestGlobalAiKey.onclick = async () => {
    btnTestGlobalAiKey.disabled = true;
    if (aiGlobalKeyMsg) {
      aiGlobalKeyMsg.style.color = '#818cf8';
      aiGlobalKeyMsg.textContent = '⏳ جاري الاتصال بالمساعد الذكي عبر الخادم...';
    }
    try {
      const out = await askGemini({
        feature: 'parent_chat',
        systemInstruction: '',
        contents: [{ role: 'user', parts: [{ text: 'قل: جاهز' }] }],
        temperature: 0,
        maxOutputTokens: 50
      });
      const reply = (out?.data?.text || '').trim() || 'جاهز';
      if (aiGlobalKeyMsg) {
        aiGlobalKeyMsg.style.color = 'var(--success)';
        aiGlobalKeyMsg.textContent = `⚡ الاتصال ناجح (النموذج: ${out?.data?.model || '—'}). الرد: "${reply}"`;
      }
      setAiBadge('✅ مفعل ويعمل للجميع', '#4ade80', 'rgba(74, 222, 128, 0.15)');
    } catch (e) {
      const code = String(e?.code || '').replace('functions/', '');
      const messages = {
        'not-found': '❌ الدالة askGemini غير منشورة بعد. انشرها بالأمر: firebase deploy --only functions',
        'unavailable': '⏳ المساعد الذكي غير متاح الآن (تحقق من صحة مفتاح Gemini في Secret Manager أو من ضغط خوادم Google). المحرك المحلي المدمج يعمل كبديل.',
        'resource-exhausted': '⚠️ تجاوزت الحد المسموح من الطلبات (40 في الساعة). حاول لاحقاً.',
        'unauthenticated': '❌ يجب تسجيل الدخول.',
        'permission-denied': '❌ هذا الحساب غير مسجّل في المنصة.',
        'deadline-exceeded': '❌ انتهت مهلة الاتصال، يرجى المحاولة مرة أخرى.'
      };
      if (aiGlobalKeyMsg) {
        aiGlobalKeyMsg.style.color = code === 'resource-exhausted' ? 'var(--warn)' : 'var(--danger)';
        aiGlobalKeyMsg.textContent = messages[code] || `❌ تعذر الاتصال: ${e?.message || code || 'خطأ غير معروف'}`;
      }
      setAiBadge('⚠️ غير متاح (المحرك المحلي نشط)', '#fbbf24', 'rgba(251, 191, 36, 0.15)');
    }
    btnTestGlobalAiKey.disabled = false;
  };
}
