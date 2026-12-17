// js/doctor-dashboard.js
import { app, auth, db } from './firebase-config.js';
import { onAuthStateChanged, signOut, EmailAuthProvider, reauthenticateWithCredential } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-functions.js";
import { deleteAccountPhraseMatches, deleteAccountErrorMessage, platformLocalKeys } from './delete-account-ui.js?v=1';
import { clearSessionData } from './session-clear.js';
import {
  collection, getDocs, doc, getDoc, updateDoc, setDoc, addDoc, query, where, orderBy, limit, startAfter, serverTimestamp, deleteField
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { MAX_ACTIVE_LINK_CODES, generateExpiryDate } from './app-consts.js';
import { effectiveUnit, fmtGlucose, normDisplayUnit, mountUnitToggle, saveDisplayPref } from './display-unit.js';
import { buildProtocolPatch, toUpdateData, getProtocol, classifyGlucose, glucoseMgdl, MGDL_PER_MMOL } from './child-protocol.js';

const $ = id => document.getElementById(id);
let currentUser = null;
let currentDoctorData = {};
let patients = [];
let activeFilter = 'all';
let pausedCount = 0;      // عدد الأسر التي أوقفت مشاركة البيانات (لا تظهر بياناتها)
let loadedCodes = [];     // أكواد الربط المحمّلة (لحساب الأكواد النشطة)

function showLoader(show) {
  const el = $('loader');
  if (el) el.classList.toggle('hidden', !show);
}

// دالة حماية النصوص ضد XSS
function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// دالة التاريخ المحلي بصيغة YYYY-MM-DD
function localDateStr(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// دالة التاريخ والوقت المحليين بصيغة YYYY-MM-DD HH:MM:SS (نفس صيغة doctor-child.js)
function localDateTimeStr(dateObj = new Date()) {
  const hh = String(dateObj.getHours()).padStart(2, '0');
  const mm = String(dateObj.getMinutes()).padStart(2, '0');
  const ss = String(dateObj.getSeconds()).padStart(2, '0');
  return `${localDateStr(dateObj)} ${hh}:${mm}:${ss}`;
}

// أحدث قياس جلوكوز حقيقي: تخطّي جرعات بلا قياس بالتصفح الصفحي حتى أول قراءة أو نهاية السجل
const LATEST_PAGE = 20;
async function findLatestRealMeasurement(fetchPage, firstSnap, pageSize = LATEST_PAGE) {
  let snap = firstSnap;
  for (let i = 0; i < 200 && snap && !snap.empty; i++) {
    const hit = snap.docs.find(d => !d.data().doseOnly);
    if (hit) return hit.data();
    if (snap.docs.length < pageSize) return null;
    snap = await fetchPage(snap.docs[snap.docs.length - 1]);
  }
  return null;
}

// --- 1. التحقق من الدخول وصلاحيات الطبيب ---
let displayPref = null; // تفضيل الطبيب لوحدة العرض (عرض فقط)

onAuthStateChanged(auth, async (user) => {
  if (!user) { location.href = "index.html"; return; }
  currentUser = user;

  const userSnap = await getDoc(doc(db, "users", user.uid));

  if (!userSnap.exists() || userSnap.data().role !== 'doctor') {
    alert("حسابك لا يمتلك صلاحيات الطبيب.");
    location.href = "index.html";
    return;
  }

  currentDoctorData = userSnap.data();
  $('doctorAccountDanger')?.classList.remove('hidden');
  displayPref = normDisplayUnit(currentDoctorData.displayGlucoseUnit);
  renderDoctorProfile(currentDoctorData);
  setupProfileModal(currentDoctorData);
  mountUnitToggle(document.querySelector('.doctor-profile'), {
    getUnit: () => displayPref || 'حسب وحدة كل طفل',
    onChange: async (u) => {
      displayPref = u;
      renderPatients();
      try { await saveDisplayPref({ doc, updateDoc }, db, user.uid, u); }
      catch (e) { console.warn('تعذّر حفظ تفضيل الوحدة:', e); }
    }
  });

  // تحميل الأكواد والمرضى بالتوازي لتسريع فتح الصفحة
  await Promise.all([
    loadCodes(),
    loadPatients()
  ]);
  setupEvents();
});

// --- عرض بيانات الطبيب والعيادة ---
function renderDoctorProfile(userData) {
  const name = userData.name || userData.displayName || 'طبيب';
  if ($('doctorName')) $('doctorName').textContent = `د. ${name}`;
  if ($('docCardName')) $('docCardName').textContent = `د. ${name}`;
  if ($('docAvatar')) $('docAvatar').textContent = name.charAt(0);
  if ($('docSpecialty')) $('docSpecialty').textContent = userData.specialty || 'استشاري سكري وغدد صماء أطفال';
  if ($('docCenter')) $('docCenter').textContent = userData.center || userData.clinic || 'عيادة السكري التخصصية';
  if ($('docEmail')) $('docEmail').textContent = userData.email || currentUser.email || '—';
  if ($('docPhone')) $('docPhone').textContent = userData.phone || 'غير مسجل';
  if ($('docPermCode')) $('docPermCode').textContent = userData.doctorCode || '—';
  if ($('docStatusBadge')) {
    $('docStatusBadge').textContent = userData.isApproved ? 'طبيب معتمد ✅' : 'بانتظار الاعتماد ⏳';
    $('docStatusBadge').style.background = userData.isApproved ? '#dcfce7' : '#fef3c7';
    $('docStatusBadge').style.color = userData.isApproved ? '#166534' : '#92400e';
  }
}

// --- نافذة تعديل بيانات الطبيب ---
function setupProfileModal(userData) {
  const modal = $('docProfileModal');
  const btnEdit = $('btnEditDocProfile');
  const btnClose = $('btnCloseDocModal');
  const btnCancel = $('btnCancelDocModal');
  const btnSave = $('btnSaveDocProfile');

  if (btnEdit && modal) {
    btnEdit.onclick = () => {
      if ($('inpDocName')) $('inpDocName').value = userData.name || userData.displayName || '';
      if ($('inpDocSpecialty')) $('inpDocSpecialty').value = userData.specialty || '';
      if ($('inpDocCenter')) $('inpDocCenter').value = userData.center || userData.clinic || '';
      if ($('inpDocPhone')) $('inpDocPhone').value = userData.phone || '';
      modal.classList.remove('hidden');
    };
  }

  const closeModal = () => modal?.classList.add('hidden');
  if (btnClose) btnClose.onclick = closeModal;
  if (btnCancel) btnCancel.onclick = closeModal;

  if (btnSave) {
    btnSave.onclick = async () => {
      const newName = $('inpDocName')?.value?.trim();
      const newSpecialty = $('inpDocSpecialty')?.value?.trim();
      const newCenter = $('inpDocCenter')?.value?.trim();
      const newPhone = $('inpDocPhone')?.value?.trim();

      if (!newName) {
        alert("يرجى إدخال اسم الطبيب");
        return;
      }

      showLoader(true);
      try {
        await updateDoc(doc(db, "users", currentUser.uid), {
          name: newName,
          specialty: newSpecialty || null,
          center: newCenter || null,
          phone: newPhone || null,
          updatedAt: serverTimestamp()
        });

        userData.name = newName;
        userData.specialty = newSpecialty;
        userData.center = newCenter;
        userData.phone = newPhone;
        currentDoctorData = userData;

        renderDoctorProfile(userData);
        closeModal();
        alert("تم تحديث بيانات الطبيب والعيادة بنجاح! ✅");
      } catch (err) {
        console.error("Error updating doctor profile:", err);
        alert("حدث خطأ أثناء حفظ البيانات: " + err.message);
      } finally {
        showLoader(false);
      }
    };
  }
}

// --- 2. إدارة أكواد الربط ---
async function loadCodes() {
  const list = $('codesList');
  if (!list) return;
  list.innerHTML = '<div class="empty">جاري التحميل...</div>';
  try {
    const q = query(collection(db, "linkCodes"), where("doctorId", "==", currentUser.uid), orderBy("createdAt", "desc"));
    const snap = await getDocs(q);
    loadedCodes = [];

    if (snap.empty) {
      list.innerHTML = '<div class="empty">لا توجد أكواد نشطة. أنشئ كوداً جديداً لمشاركته مع الأسرة.</div>';
      return;
    }

    const now = Date.now();
    let html = '';
    snap.forEach(d => {
      const c = d.data();
      const expMs = c.expiresAt?.toMillis ? c.expiresAt.toMillis() : null;
      const expired = !c.used && expMs !== null && expMs < now;
      loadedCodes.push({ id: d.id, used: !!c.used, expired });

      const dateStr = c.createdAt?.toDate ? c.createdAt.toDate().toLocaleDateString('ar-EG') : 'حديث';
      const statusHtml = c.used
        ? `<span style="color:var(--danger)">مستخدم ❌</span>`
        : (expired
            ? `<span style="color:var(--muted)">منتهي ⌛</span>`
            : `<span style="color:var(--good); font-weight:bold;">متاح للاستخدام ✅</span>`);
      const expHtml = (!c.used && expMs !== null && !expired)
        ? `<br><small style="color:var(--muted)">ينتهي: ${new Date(expMs).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })}</small>`
        : '';
      html += `
        <div class="code-row">
          <div class="code-val">${escapeHtml(d.id)}</div>
          <div class="code-meta">
            ${statusHtml}
            <br><small style="color:var(--muted)">تاريخ الإنشاء: ${dateStr}</small>${expHtml}
          </div>
        </div>
      `;
    });
    list.innerHTML = html;
  } catch (e) {
    console.error(e);
    list.innerHTML = '<div class="empty">حدث خطأ في تحميل الأكواد.</div>';
  }
}

// كود الربط: بادئة DOC- + 8 أحرف عشوائية آمنة (بدون الحروف المتشابهة 0/O و1/I)
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // 32 حرفاً ⇒ توزيع منتظم مع بايت عشوائي
function generateLinkCode() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return 'DOC-' + out;
}

if ($('btnCreateCode')) {
  $('btnCreateCode').onclick = async () => {
    if (!currentDoctorData.isApproved) {
      alert('لا يمكن توليد أكواد الربط قبل اعتماد حسابك من الإدارة.');
      return;
    }
    const activeCount = loadedCodes.filter(c => !c.used && !c.expired).length;
    if (activeCount >= MAX_ACTIVE_LINK_CODES) {
      alert(`لديك ${activeCount} أكواد نشطة بالفعل (الحد الأقصى ${MAX_ACTIVE_LINK_CODES}). استخدم أحدها أو انتظر انتهاء صلاحيتها.`);
      return;
    }

    showLoader(true);
    try {
      const newCode = generateLinkCode();
      await setDoc(doc(db, "linkCodes", newCode), {
        doctorId: currentUser.uid,
        // بيانات عرض تُنسخ لوثيقة الطفل عند الربط (ولي الأمر لا يقرأ ملف الطبيب)
        doctorName: currentDoctorData.name || currentDoctorData.displayName || null,
        doctorCenter: currentDoctorData.center || currentDoctorData.clinic || null,
        used: false,
        createdAt: serverTimestamp(),
        expiresAt: generateExpiryDate()   // 48 ساعة (من app-consts.js)
      });
      await loadCodes();
    } catch (e) {
      console.error(e);
      alert("حدث خطأ أثناء إنشاء الكود");
    } finally {
      showLoader(false);
    }
  };
}

// --- 3. جلب بيانات المرضى من فهرس الطبيب ---
// القائمة تأتي من doctors/{uid}/patients (تحافظ عليه Cloud Function تلقائياً)،
// وبيانات كل طفل تُقرأ من وثيقته وتتحقق القواعد من الربط والموافقة.
async function loadPatients() {
  showLoader(true);
  const tbody = $('childrenTbody');
  try {
    patients = [];
    pausedCount = 0;

    if (!currentDoctorData.isApproved) {
      if (tbody) tbody.innerHTML = `<tr><td colspan="6" class="empty" style="text-align:center; padding:30px; color:#64748b;">حسابك بانتظار اعتماد الإدارة، وسيظهر مرضاك هنا بعد الاعتماد.</td></tr>`;
      updateTriageCounts();
      return;
    }

    // 1. قائمة المرضى من الفهرس
    const idxSnap = await getDocs(collection(db, `doctors/${currentUser.uid}/patients`));
    const entries = [];
    idxSnap.forEach(dp => {
      const e = dp.data();
      if (!e.parentId) return;
      if (e.consent === false) { pausedCount++; return; }   // الأسرة أوقفت المشاركة
      entries.push({ childId: e.childId || dp.id, parentId: e.parentId });
    });

    // 2. وثيقة كل طفل (القواعد ترفض القراءة عند إيقاف الموافقة أو تغيّر الطبيب)
    const childDocs = await Promise.all(entries.map(async e => {
      try {
        const snap = await getDoc(doc(db, `parents/${e.parentId}/children/${e.childId}`));
        return snap.exists() ? { snap, parentId: e.parentId } : null;
      } catch (err) {
        console.warn('تم تجاهل أحد المرضى (لا صلاحية قراءة):', e.childId, err?.code || err);
        return null;
      }
    }));

    // 3. معالجة كل طفل وجلب قياساته وتحاليله الأخيرة بالتوازي
    const d7 = new Date();
    d7.setDate(d7.getDate() - 7);
    const d7Str = localDateStr(d7);

    const processedPatients = await Promise.all(childDocs.filter(Boolean).map(async ({ snap, parentId }) => {
      const data = snap.data();

      // تحقق احتياطي: الطفل ما زال مرتبطاً بهذا الطبيب والموافقة غير موقوفة
      const linkedToMe = data.assignedDoctor === currentUser.uid || data.assignedDoctorInfo?.uid === currentUser.uid;
      if (!linkedToMe) return null;
      if (!(data.sharingConsent === true || (data.sharingConsent && data.sharingConsent.doctor === true))) {
        pausedCount++;
        return null;
      }

      // id و parentId من مسار الوثيقة (المصدر الموثوق) وليسا من محتواها
      const p = { ...data, id: snap.id, parentId, weekReadings: [] };

      const [measRes, labRes, weekRes] = await Promise.allSettled([
        getDocs(query(collection(db, `parents/${p.parentId}/children/${p.id}/measurements`), orderBy('when', 'desc'), limit(LATEST_PAGE))),
        getDocs(query(collection(db, `parents/${p.parentId}/children/${p.id}/labs`), orderBy('when', 'desc'), limit(1))),
        getDocs(query(collection(db, `parents/${p.parentId}/children/${p.id}/measurements`), where('date', '>=', d7Str)))
      ]);

      // أ) آخر قياس جلوكوز
      if (measRes.status === 'fulfilled' && !measRes.value.empty) {
        { const mCol = collection(db, `parents/${p.parentId}/children/${p.id}/measurements`); const lm = await findLatestRealMeasurement(cur => getDocs(query(mCol, orderBy('when', 'desc'), startAfter(cur), limit(LATEST_PAGE))), measRes.value); if (lm) p.lastMeasurement = lm; }
      } else {
        try {
          const mSnap2 = await getDocs(query(collection(db, `parents/${p.parentId}/children/${p.id}/measurements`), orderBy('date', 'desc'), limit(1)));
          if (!mSnap2.empty) p.lastMeasurement = mSnap2.docs[0].data();
        } catch (err) {}
      }

      // ب) آخر تحليل تراكمي
      if (labRes.status === 'fulfilled' && !labRes.value.empty) {
        p.lastLab = labRes.value.docs[0].data();
      }

      // ج) قراءات آخر 7 أيام لحساب الـ TIR
      if (weekRes.status === 'fulfilled') {
        weekRes.value.forEach(ws => {
          const wd = ws.data();
          // glucoseMgdl يرجع mg/dL دائماً؛ الحدود بوحدة الطفل فنحوّل القراءة لنفس الوحدة قبل حساب TIR
          const wu = getProtocol(p).unit, wmg = glucoseMgdl(wd, wu);
          if (wmg !== null && wmg > 0) p.weekReadings.push(wu === 'mmol/L' ? Math.round(wmg / MGDL_PER_MMOL * 100) / 100 : wmg);
        });
      }

      p.triage = evaluatePatientTriage(p);
      return p;
    }));

    patients = processedPatients.filter(Boolean);
    updateTriageCounts();
    renderPatients();

  } catch (e) {
    console.error(e);
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty">حدث خطأ في جلب بيانات المرضى. الرجاء المحاولة مرة أخرى.</td></tr>`;
    }
  } finally {
    showLoader(false);
  }
}

// تقييم وتصنيف حالة المريض السريرية
function evaluatePatientTriage(p) {
  const m = p.lastMeasurement;
  // الحدود من البروتوكول الموحد: يحترم الحدود المخصصة ويتحقق من ترتيبها
  const lim = getProtocol(p).limits;
  const low = lim.low, high = lim.high;

  let isCritical = false;
  let needsAttention = false;
  let isLabsDue = false;

  if (m) {
    const _u = getProtocol(p).unit, _mg = glucoseMgdl(m, _u);
    const val = _mg === null ? NaN : (_u === 'mmol/L' ? Math.round(_mg / MGDL_PER_MMOL * 100) / 100 : _mg);
    const key = classifyGlucose(val, lim);
    if (key === 'critLow' || key === 'critHigh') isCritical = true;
    else if (key === 'low' || key === 'high') needsAttention = true;
  }

  if (p.weekReadings && p.weekReadings.length >= 3) {
    const inRange = p.weekReadings.filter(v => v >= low && v <= high).length;
    const tir = Math.round((inRange / p.weekReadings.length) * 100);
    p.tirPct = tir;
    if (tir < 60) needsAttention = true;
  }

  if (!p.lastLab) {
    isLabsDue = true;
  } else {
    const labDate = p.lastLab.when?.toDate ? p.lastLab.when.toDate() : (p.lastLab.date ? new Date(p.lastLab.date) : null);
    if (labDate) {
      const daysSince = Math.floor((new Date() - labDate) / (1000 * 60 * 60 * 24));
      p.labDaysSince = daysSince;
      if (daysSince > 90) isLabsDue = true;
    } else {
      isLabsDue = true;
    }
  }

  p.isCritical = isCritical;
  p.needsAttention = needsAttention && !isCritical;
  p.isLabsDue = isLabsDue;
  p.isOk = !isCritical && !needsAttention;

  if (isCritical) return 'crit';
  if (needsAttention) return 'attention';
  if (isLabsDue) return 'labs';
  return 'ok';
}

function updateTriageCounts() {
  const total = patients.length;
  const crit = patients.filter(p => p.isCritical).length;
  const att = patients.filter(p => p.needsAttention).length;
  const labs = patients.filter(p => p.isLabsDue).length;
  const ok = patients.filter(p => p.isOk).length;

  if ($('totalPatients')) $('totalPatients').textContent = total;
  if ($('criticalPatients')) $('criticalPatients').textContent = crit;
  if ($('attentionPatients')) $('attentionPatients').textContent = att;
  if ($('dueLabsPatients')) $('dueLabsPatients').textContent = labs;
  if ($('childrenCount')) $('childrenCount').textContent = `${total} مريض`;

  if ($('countAll')) $('countAll').textContent = total;
  if ($('countCrit')) $('countCrit').textContent = crit;
  if ($('countAtt')) $('countAtt').textContent = att;
  if ($('countLabs')) $('countLabs').textContent = labs;
  if ($('countOk')) $('countOk').textContent = ok;
}

function getPatientStatusBadge(m, p) {
  if (!m) return '<span class="status-badge bg-muted">لا قراءات</span>';

  const lim = getProtocol(p).limits;
  const _u = getProtocol(p).unit, _mg = glucoseMgdl(m, _u);
  const val = _mg === null ? NaN : (_u === 'mmol/L' ? Math.round(_mg / MGDL_PER_MMOL * 100) / 100 : _mg);
  const childUnit = getProtocol(p).unit;
  const shown = fmtGlucose(val, childUnit, effectiveUnit(displayPref, childUnit));

  const timeStr = m.time || (m.when?.toDate ? m.when.toDate().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }) : '');
  const timeDisplay = timeStr ? `<small style="display:block; font-size:10px; color:#64748b; font-weight:normal;">${escapeHtml(timeStr)}</small>` : '';

  const key = classifyGlucose(val, lim);
  if (key === 'critLow') return `<span class="status-badge bg-danger">هبوط حرج 🚨 (${shown})</span>${timeDisplay}`;
  if (key === 'low') return `<span class="status-badge bg-warn">هبوط (${shown})</span>${timeDisplay}`;
  if (key === 'critHigh') return `<span class="status-badge bg-danger">ارتفاع حرج 🚨 (${shown})</span>${timeDisplay}`;
  if (key === 'high') return `<span class="status-badge bg-warn">مرتفع (${shown})</span>${timeDisplay}`;
  return `<span class="status-badge bg-ok">في النطاق (${shown})</span>${timeDisplay}`;
}

// سطر تنبيه: أسر أوقفت مشاركة بيانات أطفالها (لا تُعرض أي بيانات لهم)
function pausedNoticeHtml() {
  if (!pausedCount) return '';
  return `<tr><td colspan="6" style="text-align:center; padding:14px; color:#64748b; font-size:13px;">ℹ️ ${pausedCount} مريض في انتظار موافقة الأسرة على مشاركة البيانات (لم تُفعَّل بعد أو أُوقفت)، ولا تظهر بياناتهم هنا حتى تفعّل الأسرة المشاركة.</td></tr>`;
}

function renderPatients() {
  const tbody = $('childrenTbody');
  if (!tbody) return;
  tbody.innerHTML = '';

  const q = ($('childSearch')?.value || '').toLowerCase().trim();
  let list = patients;

  if (activeFilter === 'crit') list = list.filter(p => p.isCritical);
  else if (activeFilter === 'attention') list = list.filter(p => p.needsAttention);
  else if (activeFilter === 'labs') list = list.filter(p => p.isLabsDue);
  else if (activeFilter === 'ok') list = list.filter(p => p.isOk);

  if (q) {
    list = list.filter(p => {
      const name = (p.name || '').toLowerCase();
      const parent = (p.parentName || '').toLowerCase();
      const note = (p.doctor_note || '').toLowerCase();
      return name.includes(q) || parent.includes(q) || note.includes(q);
    });
  }

  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty" style="text-align:center; padding:30px; color:#64748b;">لا يوجد مرضى مطابقين لهذا الفرز حالياً.</td></tr>` + pausedNoticeHtml();
    return;
  }

  list.forEach(p => {
    const statusHtml = getPatientStatusBadge(p.lastMeasurement, p);

    let tirBadge = '<span class="tiny muted">—</span>';
    if (p.tirPct != null) {
      const tirColor = p.tirPct >= 70 ? 'bg-ok' : (p.tirPct >= 50 ? 'bg-warn' : 'bg-danger');
      tirBadge = `<span class="status-badge ${tirColor}">TIR: ${p.tirPct}%</span>`;
    }

    let labBadge = '<span class="status-badge bg-muted">لا توجد تحاليل</span>';
    if (p.lastLab) {
      const hba = p.lastLab.hba1c?.value;
      if (p.isLabsDue) {
        labBadge = `<span class="status-badge bg-warn" title="متأخر">تراكمي مستحق 🚨</span>`;
      } else {
        labBadge = `<span class="status-badge bg-ok">تراكمي: ${hba ? escapeHtml(hba) + '%' : 'مكتمل ✅'}</span>`;
      }
    } else {
      labBadge = `<span class="status-badge bg-warn">فحص مبدئي مستحق 🔬</span>`;
    }

    const age = p.birthDate ? (new Date().getFullYear() - new Date(p.birthDate).getFullYear()) : '—';
    const regimen = p.regimen === 'pump' ? 'مضخة 📟' : 'حقن MDI 💉';

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>
        <div style="font-weight:bold; color:var(--primary); font-size:15px;">${escapeHtml(p.name || '—')}</div>
        <small style="color:var(--muted); font-size:11px;">رقم الملف: ${escapeHtml(p.id.slice(0, 8))}</small>
      </td>
      <td>
        <div>${age} سنة • ${p.gender === 'female' ? 'أنثى' : 'ذكر'}</div>
        <span class="badge" style="background:#eef2ff; color:#3b82f6; font-size:11px;">${regimen}</span>
      </td>
      <td>
        <div style="font-weight:bold;">${statusHtml}</div>
      </td>
      <td>
        <div>${tirBadge}</div>
      </td>
      <td>
        <div>${labBadge}</div>
      </td>
      <td style="text-align: center;">
        <div class="actions-cell">
          <a href="doctor-child.html?child=${encodeURIComponent(p.id)}&parentId=${encodeURIComponent(p.parentId)}" class="action-link-btn primary" title="محطة المريض والجرعات والذكاء الاصطناعي">
            🩺 المحطة السريرية
          </a>
          <a href="reports.html?child=${encodeURIComponent(p.id)}&parentId=${encodeURIComponent(p.parentId)}" target="_blank" class="action-link-btn" title="تقرير AGP المعياري">
            📈 التقرير (AGP)
          </a>
          <a href="labs.html?child=${encodeURIComponent(p.id)}&parentId=${encodeURIComponent(p.parentId)}" target="_blank" class="action-link-btn" title="سجل التحاليل المخبرية">
            🔬 التحاليل
          </a>
          <a href="visits.html?child=${encodeURIComponent(p.id)}&parentId=${encodeURIComponent(p.parentId)}" target="_blank" class="action-link-btn" title="الزيارات ومنحنى النمو">
            🩺 الزيارات
          </a>
          <button class="action-link-btn alt btn-open-modal" data-id="${escapeHtml(p.id)}" title="تعديل بروتوكول الجرعات السريع">
            ⚙️ تعديل الجرعات
          </button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });
  if (pausedCount) tbody.insertAdjacentHTML('beforeend', pausedNoticeHtml());

  document.querySelectorAll('.btn-open-modal').forEach(btn => {
    btn.onclick = () => window.openMedicalModal(btn.dataset.id);
  });
}

// --- 4. النافذة الطبية الذكية (Medical Modal) ---
const modal = $('medical-modal');
if ($('modal-close')) $('modal-close').onclick = () => modal?.close();
if ($('btn-cancel')) $('btn-cancel').onclick = () => modal?.close();

if ($('btn-view-workstation')) {
  $('btn-view-workstation').onclick = () => {
    const pId = $('parent-id').value;
    const cId = $('child-id').value;
    if (pId && cId) location.href = `doctor-child.html?child=${encodeURIComponent(cId)}&parentId=${encodeURIComponent(pId)}`;
  };
}

if ($('btn-view-reports')) {
  $('btn-view-reports').onclick = () => {
    const pId = $('parent-id').value;
    const cId = $('child-id').value;
    if (pId && cId) window.open(`reports.html?child=${encodeURIComponent(cId)}&parentId=${encodeURIComponent(pId)}`, '_blank');
  };
}

const INJ_ZONES = ['arm_right', 'arm_left', 'abd_top_right', 'abd_top_left', 'abd_bottom_right', 'abd_bottom_left', 'thigh_right', 'thigh_left'];

window.openMedicalModal = (childId) => {
  const p = patients.find(x => x.id === childId);
  if (!p || !modal) return;

  $('parent-id').value = p.parentId;
  $('child-id').value = p.id;
  $('patientNameTitle').textContent = `ملف المريض: ${p.name}`;

  $('targetBg').value = p.glucose_limits?.target || '';
  $('cfVal').value = p.cf || p.correctionFactor || '';
  $('crBreakfast').value = p.cr?.breakfast || '';
  $('crLunch').value = p.cr?.lunch || '';
  $('crDinner').value = p.cr?.dinner || '';
  $('crSnack').value = p.cr?.snack || '';
  $('doctorNote').value = p.doctor_note || '';

  const map = p.injection_map || {};
  INJ_ZONES.forEach(zone => {
    const el = $(`inj_${zone}`);
    if (el) {
      // توحيد القيمة الافتراضية لتكون normal مع دعم القيم المسجلة سابقاً
      const savedVal = map[zone];
      el.value = (savedVal === 'ok' ? 'normal' : savedVal) || 'normal';
    }
  });

  modal.showModal();
};

if ($('medical-form')) {
  $('medical-form').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('btn-save-medical');
    if (btn) { btn.disabled = true; btn.textContent = 'جاري التحديث والتوثيق...'; }
    const pId = $('parent-id').value;
    const cId = $('child-id').value;

    try {
      const newMap = {};
      INJ_ZONES.forEach(z => {
        if ($(`inj_${z}`)) newMap[z] = $(`inj_${z}`).value || 'normal';
      });

      // التحقق عبر child-protocol.js (نفس مسار doctor-child.js): فحص النطاقات ومنع خلط الوحدات
      const childData = patients.find(x => x.id === cId) || {};
      const patch = buildProtocolPatch(childData, {
        cf: $('cfVal').value,
        cr: {
          breakfast: $('crBreakfast').value,
          lunch: $('crLunch').value,
          dinner: $('crDinner').value,
          snack: $('crSnack').value
        },
        limits: { target: $('targetBg').value }
      });
      if (patch.errors.length > 0) {
        alert('⛔ ' + patch.errors.join('\n'));
        return;
      }

      const noteStr = $('doctorNote').value.trim() || null;

      // الحقول الفارغة تُحذف عبر deleteField() بدل تخزين null
      const payload = {
        ...toUpdateData(patch, deleteField),
        doctor_note: noteStr,
        injection_map: newMap,
        lastMedicalUpdate: serverTimestamp(),
        updatedAt: serverTimestamp()
      };

      // تحديث بروتوكول الطفل وتوثيق التعديل في سجل التاريخ الطبي (Audit Trail) بصيغة موحدة مع doctor-child.js
      const docCleanName = currentDoctorData.name || currentDoctorData.displayName || currentUser.displayName || 'الطبيب المعالج';
      const updatedProto = getProtocol({ ...childData, ...patch.flat });
      await Promise.all([
        updateDoc(doc(db, `parents/${pId}/children/${cId}`), payload),
        addDoc(collection(db, `parents/${pId}/children/${cId}/regimen_history`), {
          at: serverTimestamp(),
          timestamp: serverTimestamp(),
          dateStr: localDateTimeStr(),
          by: currentUser.uid,
          byRole: 'doctor',
          byName: docCleanName,
          doctorId: currentUser.uid,
          doctorName: docCleanName,
          doctorNote: noteStr,
          target: updatedProto.target,
          targetBg: updatedProto.target,
          cf: updatedProto.CF,
          cr: updatedProto.CR,
          insulin: updatedProto.insulin,
          changes: patch.changes
        })
      ]);

      alert("✅ تم حفظ واعتماد البروتوكول وتوثيقه بنجاح! ستظهر التحديثات عند الأسرة فوراً.");
      modal?.close();
      await loadPatients();
    } catch (err) {
      console.error(err);
      alert("❌ حدث خطأ أثناء الحفظ. يرجى مراجعة الاتصال.");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '💾 اعتماد وتحديث البروتوكول'; }
    }
  };
}

function setupEvents() {
  if ($('btnLogout')) {
    $('btnLogout').onclick = async () => { await (clearSessionData(), signOut(auth)); location.href = "index.html"; };
  }
  if ($('btnRefresh')) {
    $('btnRefresh').onclick = async () => { await Promise.all([loadCodes(), loadPatients()]); };
  }
  if ($('childSearch')) {
    $('childSearch').addEventListener('input', () => renderPatients());
  }

  document.querySelectorAll('.triage-btn').forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll('.triage-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      activeFilter = btn.dataset.filter;
      renderPatients();
    };
  });
}

// ── حذف حساب الطبيب نهائيًا (#84 شريحة 4) ────────────────────────────
// تأكيد بكتابة العبارة + إعادة مصادقة بكلمة السر، والدالة تتحقق خادميًا
// من حداثة تسجيل الدخول وتنزع الربط دون مساس بسجلات الأطفال.
// لا كلمة سر ولا أسماء في console.
(function initDeleteDoctorAccount() {
  const dlg = $('deleteDoctorAccountDlg');
  if (!dlg) return;
  const phrase = $('deleteDoctorAccountPhrase'), pass = $('deleteDoctorAccountPassword');
  const confirmBtn = $('deleteDoctorAccountConfirm'), cancelBtn = $('deleteDoctorAccountCancel');
  const msg = $('deleteDoctorAccountMsg');
  let busy = false;
  const refresh = () => { confirmBtn.disabled = busy || !deleteAccountPhraseMatches(phrase.value) || !pass.value; };
  phrase.addEventListener('input', refresh);
  pass.addEventListener('input', refresh);
  $('deleteDoctorAccountBtn').onclick = () => {
    phrase.value = ''; pass.value = ''; msg.classList.add('hidden');
    dlg.classList.remove('hidden'); refresh(); phrase.focus();
  };
  cancelBtn.onclick = () => { if (!busy) dlg.classList.add('hidden'); };
  confirmBtn.onclick = async () => {
    if (busy || !currentUser) return;
    busy = true; refresh(); cancelBtn.disabled = true;
    msg.classList.remove('hidden'); msg.textContent = 'جارٍ حذف الحساب ونزع الربط… لا تغلق الصفحة.';
    try {
      const cred = EmailAuthProvider.credential(currentUser.email, pass.value);
      await reauthenticateWithCredential(currentUser, cred);
      pass.value = '';
      const del = httpsCallable(getFunctions(app, 'europe-west1'), 'deleteDoctorAccount', { timeout: 540000 });
      await del({});
      try {
        const keys = [];
        for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
        platformLocalKeys(keys).forEach((k) => localStorage.removeItem(k));
        sessionStorage.clear();
      } catch (e) { /* التخزين محجوب */ }
      try { await signOut(auth); } catch (e) { /* الحساب حُذف أصلًا */ }
      alert('تم حذف حسابك نهائيًا ونزع ربطك بالأطفال. سجلاتهم باقية عند أسرهم.');
      location.replace('index.html');
    } catch (e) {
      pass.value = '';
      msg.textContent = deleteAccountErrorMessage(e && e.code);
      busy = false; cancelBtn.disabled = false; refresh();
    }
  };
})();
