// js/measurements.js

import { auth, db } from './firebase-config.js';

import { collection, doc, getDoc, getDocs, addDoc, setDoc, deleteField, deleteDoc, arrayUnion, arrayRemove, onSnapshot, query, where, orderBy, serverTimestamp, Timestamp } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";

import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import { clearSessionData } from './session-clear.js';
import { stamp, initFollower } from './caregiver.js?v=3';

import {

  esc, round, localDateStr, localTimeStr, whenFromParts, toDateObj, convert, roundToStep, SLOT_ORDER,

  getTherapy, glucoseState, glucoseFields, validateGlucoseEntry, calcIOB, extractDoseEntries

} from './dose-engine.js?v=2';
import { classifyGlucose, glucoseMgdl, getProtocol } from './child-protocol.js';
import { loadFoodLibrary } from './food-cache.js';
import { hypoItems } from './food-utils.js';

 

const $ = id => document.getElementById(id);

const pad = n => String(n).padStart(2, '0');

function toast(msg, duration = 2500) { const t = $('toast'); if (t) { t.innerHTML = msg; t.classList.remove('hidden'); t.style.display = 'block'; clearTimeout(t._t); t._t = setTimeout(() => { t.classList.add('hidden'); t.style.display = 'none'; }, duration); } }

 

const params = new URLSearchParams(location.search);

const childId = params.get('child') || localStorage.getItem('selectedChildId');

 

let currentUser = null;

const parentIdParam = params.get('parentId');

let parentId = null;

let therapy = getTherapy({});

let todayMeasurements = [];

let unsubscribe = null;     // إلغاء المستمع القديم عند تغيير اليوم

let basalChild = null;      // وثيقة الطفل (لبروتوكول القاعدي)
let currentIOB = 0;         // الأنسولين النشط وقت القراءة المحددة

 

const SLOT_NAMES = { FASTING: 'صائم', PRE_BREAKFAST: 'قبل الفطار', POST_BREAKFAST: 'بعد الفطار', PRE_LUNCH: 'قبل الغدا', POST_LUNCH: 'بعد الغدا', PRE_DINNER: 'قبل العشا', POST_DINNER: 'بعد العشا', SNACK: 'سناك', BEDTIME: 'قبل النوم', DURING_SLEEP: 'أثناء النوم', EXERCISE: 'رياضة', OTHER: 'أخرى' };

 

const measRef = () => collection(db, "parents", parentId, "children", childId, "measurements");

 

onAuthStateChanged(auth, async (user) => {

  if (!user) { location.replace('index.html'); return; }

  currentUser = user;

  parentId = parentIdParam || localStorage.getItem('selectedParentId') || user.uid;

  if (parentIdParam) localStorage.setItem('selectedParentId', parentIdParam);

  if (!childId) { location.href = "parent.html"; return; }

 

  if ($('dayPicker')) $('dayPicker').value = localDateStr();

  if ($('timePicker')) $('timePicker').value = localTimeStr();

  autoSelectSlot();

 

  await loadChildSettings();

  initUnitSmartSwitch();

  listenToDayMeasurements();

  setupEventListeners();

  refreshIOB();

});

 

async function loadChildSettings() {

  try {

    let snap = await getDoc(doc(db, "parents", parentId, "children", childId));

    if (!snap.exists() && parentId !== currentUser?.uid) {

      const fallbackSnap = await getDoc(doc(db, "parents", currentUser.uid, "children", childId));

      if (fallbackSnap.exists()) {

        parentId = currentUser.uid;

        snap = fallbackSnap;

        localStorage.setItem('selectedParentId', parentId);

      }

    }

    if (!snap.exists()) return;

    const c = snap.data();

    therapy = getTherapy(c);
    basalChild = c;

 

    const childName = c.name || 'الطفل';
    if ($('childName')) $('childName').textContent = childName;
    if ($('topChildName')) $('topChildName').textContent = childName;
    if ($('topAvatar')) $('topAvatar').textContent = childName.trim().charAt(0) || 'أ';
    if ($('topChildMeta')) $('topChildMeta').textContent = `${c.gender === 'female' ? 'أنثى' : 'ذكر'} • ${therapy.unit}`;
    if ($('breadChildName')) $('breadChildName').textContent = childName;

    if ($('unitSel')) $('unitSel').value = therapy.unit;

    if ($('therapyChips')) {
      $('therapyChips').innerHTML =
        `<span class="chip">🎯 الهدف: ${esc(therapy.target ?? '—')}</span><span class="chip">💉 التصحيحي: ${esc(therapy.CF ?? '—')}</span><span class="chip">📊 ${esc(therapy.unit)}</span>` +
        (therapy.missing.length ? `<span class="chip u6292d66f">⚠️ ناقص: ${esc(therapy.missing.join('، '))}</span>` : '');
    }

    const isDoctor = parentId !== currentUser?.uid;
    if (!isDoctor) $('basalLogCard')?.classList.remove('hidden');
    const safeChild = encodeURIComponent(childId);
    const safeParent = encodeURIComponent(parentId);
    const qDoc = `?child=${safeChild}&parentId=${safeParent}`;
    const qChild = `?child=${safeChild}`;
    const qDocParams = isDoctor ? qDoc : qChild;
    const qParams = qDocParams;
    const workstationUrl = `doctor-child.html${qDoc}`;

    const parentNav = $('parentNav');
    const doctorNav = $('doctorNav');
    const backBtn = $('backBtn');
    const breadRoot = $('breadRootLink');

    if (isDoctor) {
      if (parentNav) { parentNav.classList.add('hidden'); parentNav.style.display = 'none'; }
      if (doctorNav) { doctorNav.classList.remove('hidden'); doctorNav.style.display = 'flex'; }

      $('navDocStation')?.setAttribute('href', workstationUrl);
      $('navDocReports')?.setAttribute('href', `reports.html${qDoc}`);
      $('navDocLabs')?.setAttribute('href', `labs.html${qDoc}`);
      $('navDocVisits')?.setAttribute('href', `visits.html${qDoc}`);
      $('navDocDoses')?.setAttribute('href', `${workstationUrl}#protocolSection`);

      if (backBtn) {
        backBtn.textContent = '🏠 رجوع للوحة العيادة';
        backBtn.onclick = () => location.href = 'doctor-dashboard.html';
      }
      if (breadRoot) {
        breadRoot.textContent = 'عيادتي (قائمة المرضى) 👨‍⚕️';
        breadRoot.href = 'doctor-dashboard.html';
      }
      $('breadChildName')?.setAttribute('href', workstationUrl);
    } else {
      if (doctorNav) { doctorNav.classList.add('hidden'); doctorNav.style.display = 'none'; }
      if (parentNav) { parentNav.classList.remove('hidden'); parentNav.style.display = 'flex'; }

      $('navHome')?.setAttribute('href', `child.html${qChild}`);
      $('navMeas')?.setAttribute('href', `measurements.html${qChild}`);
      $('navMeals')?.setAttribute('href', `meals.html${qChild}`);
      $('navReports')?.setAttribute('href', `reports.html${qChild}`);
      $('navLabs')?.setAttribute('href', `labs.html${qChild}`);
      $('navVisits')?.setAttribute('href', `visits.html${qChild}`);

      if (backBtn) {
        backBtn.textContent = '🏠 رجوع للوحة الطفل';
        backBtn.onclick = () => location.href = `child.html${qChild}`;
      }
      if (breadRoot) {
        breadRoot.textContent = 'أطفالي 👨‍👩‍👧‍👦';
        breadRoot.href = 'parent.html';
      }
      $('breadChildName')?.setAttribute('href', `child.html${qChild}`);
    }
    await initFollower(parentId, childId);
    // الشريك المسجّل (logger) يسجل القاعدي أيضًا؛ الطبيب والمشاهد لا
    if (window.__careRole === 'logger') $('basalLogCard')?.classList.remove('hidden');
    $('logoutBtn')?.addEventListener('click', () => (clearSessionData(), signOut(auth)).then(() => location.href = 'index.html').catch(() => {}));

  } catch (e) { console.error(e); }

}

 

function autoSelectSlot() {

  const h = new Date().getHours();

  let slot = 'OTHER';

  if (h >= 5 && h < 11) slot = 'PRE_BREAKFAST';

  else if (h >= 11 && h < 16) slot = 'PRE_LUNCH';

  else if (h >= 16 && h < 22) slot = 'PRE_DINNER';

  else if (h >= 22 || h < 5) slot = 'BEDTIME';

  if ($('slotKey')) $('slotKey').value = slot;

}

 

function initUnitSmartSwitch() {

  const unitSel = $('unitSel'); const readingInput = $('reading');

  if (!unitSel || !readingInput) return;

  let previousUnit = unitSel.value;

  unitSel.addEventListener('change', (e) => {

    const newUnit = e.target.value;

    readingInput.placeholder = newUnit === 'mmol/L' ? 'مثال: 6.5' : 'مثال: 120';

    const val = parseFloat(readingInput.value);

    if (!isNaN(val) && previousUnit !== newUnit) {

      const v = convert(val, previousUnit, newUnit);

      readingInput.value = newUnit === 'mmol/L' ? v.toFixed(1) : Math.round(v);

    }

    previousUnit = newUnit;

    calculateSmartAlert();

  });

}

 

// ---------- IOB وقت القراءة المحددة ----------

async function refreshIOB() {

  try {

    const at = whenFromParts($('dayPicker').value, $('timePicker').value);

    const since = new Date(at.getTime() - therapy.diaHours * 3600e3);

    const snap = await getDocs(query(measRef(), where('when', '>=', new Date(since.getTime() - 6 * 3600e3)), where('when', '<', new Date(at.getTime() + 6 * 3600e3))));

    currentIOB = calcIOB(extractDoseEntries(snap.docs.map(d => d.data())), at, therapy.diaHours);

  } catch (e) { console.error(e); currentIOB = 0; }

  calculateSmartAlert();

}

 

function calculateSmartAlert() {

  const rawVal = parseFloat($('reading').value);

  const selectedUnit = $('unitSel').value;

  const panel = $('actionsPanel');

  if (!rawVal || rawVal <= 0) { panel.classList.add('hidden'); return; }

 

  const val = convert(rawVal, selectedUnit, therapy.unit);

  panel.classList.remove('hidden');

 

  const alertBox = $('smartAlert');

  const corrRow = $('corrRow'); const hypoRow = $('hypoRow'); const corrInput = $('corrDoseInput');

  alertBox.className = 'alert';

  const L = therapy.limits;

 

  if (val < L.low) {

    // علاج الهبوط: كمية ثابتة يحددها الطبيب (الافتراضي 15 جم) ثم إعادة القياس

    alertBox.classList.add(classifyGlucose(val, L) === 'critLow' ? 'danger' : 'warn');

    alertBox.innerHTML = `<div>🧃</div><div><b>هبوط!</b> أعطِ <b>${therapy.hypoCarbs}g</b> كارب سريع وأعد القياس بعد 15 دقيقة. لا تعطي أنسولين الآن.</div>`;

    hypoRow.classList.remove('hidden'); corrRow.classList.add('hidden'); corrInput.value = '';

 

  } else if (val > L.high) {

    alertBox.classList.add(val >= L.critHigh ? 'danger' : 'warn');

    if (!therapy.CF || !therapy.target) {

      alertBox.innerHTML = `<div>⚠️</div><div><b>ارتفاع!</b> لا يمكن اقتراح جرعة تصحيح لأن الإعدادات ناقصة (${esc(therapy.missing.join('، '))}). راجع الطبيب وأكمل إعدادات الطفل.</div>`;

      corrRow.classList.remove('hidden'); hypoRow.classList.add('hidden');

    } else {

      let dose = roundToStep(Math.max(0, (val - therapy.target) / therapy.CF - currentIOB), therapy.step);

      let capNote = '';

      if (therapy.maxDose && dose > therapy.maxDose) { dose = therapy.maxDose; capNote = ` (تم تحديدها بالحد الأقصى ${therapy.maxDose}U)`; }

      const iobNote = currentIOB > 0 ? ` بعد خصم أنسولين نشط ${round(currentIOB, 2)}U` : '';

      const ket = val >= L.critHigh ? '<br>🧪 اتبع تعليمات الطبيب بشأن فحص الكيتونات.' : '';

      alertBox.innerHTML = `<div>💉</div><div><b>ارتفاع!</b> الجرعة المقترحة للتصحيح: <b>${dose}U</b>${iobNote}${capNote}.${ket}</div>`;

      corrRow.classList.remove('hidden'); hypoRow.classList.add('hidden');

      if (!corrInput.dataset.dirty) corrInput.value = dose > 0 ? dose : '';

    }

 

  } else {

    alertBox.classList.add('ok');

    alertBox.innerHTML = `<div>🎉</div><div><b>طبيعي!</b> استمر على هذا الأداء الممتاز.</div>`;

    hypoRow.classList.add('hidden'); corrRow.classList.add('hidden');

    corrInput.value = ''; $('hypoTreatment').value = '';

  }

}

 

async function saveMeasurement() {

  const rawVal = parseFloat($('reading').value);

  const selectedUnit = $('unitSel').value;

  const _chk = validateGlucoseEntry($('reading').value, selectedUnit);
  if (!_chk.ok) { toast(_chk.error); return; }

 

  const day = $('dayPicker').value || localDateStr(new Date());

  const time = $('timePicker').value || localTimeStr(new Date());

  const slotKey = $('slotKey').value || 'OTHER';

  const notes = $('mNotes').value.trim();

  const corrDose = parseFloat($('corrDoseInput').value) || 0;

  const hypoTreat = $('hypoTreatment').value.trim();

 

  if (therapy.maxDose && corrDose > therapy.maxDose) {

    alert(`⛔ جرعة التصحيح (${corrDose}U) أعلى من الحد الأقصى المحدد للطفل (${therapy.maxDose}U).`);

    return;

  }

  const norm = convert(rawVal, selectedUnit, therapy.unit);

  if (corrDose > 0 && norm < therapy.limits.low && !confirm("⚠️ السكر منخفض! هل أنت متأكد من تسجيل جرعة أنسولين؟")) return;

 

  const payload = {

    ...glucoseFields(rawVal, selectedUnit, therapy),

    date: day, time, when: whenFromParts(day, time),

    slotKey, slotOrder: SLOT_ORDER[slotKey] || 200,

    correctionDose: corrDose > 0 ? corrDose : null,
    doseTime: (corrDose > 0 && $('doseTimeInput') && $('doseTimeInput').value) ? $('doseTimeInput').value : null,

    iobUsed: currentIOB > 0 ? currentIOB : null,

    cfUsed: therapy.CF, targetUsed: therapy.target,

    hypoTreatment: hypoTreat || null, notes: notes || null,

    createdAt: serverTimestamp()

  };

 

  try {

    await addDoc(measRef(), stamp(payload));

    const isPreMeal = ['PRE_BREAKFAST', 'PRE_LUNCH', 'PRE_DINNER', 'SNACK', 'FASTING'].includes(slotKey);

    if (isPreMeal) {

      const mealUrl = `meals.html?child=${encodeURIComponent(childId)}&bg=${encodeURIComponent(rawVal)}&unit=${encodeURIComponent(selectedUnit)}&slot=${encodeURIComponent(slotKey)}&date=${encodeURIComponent(day)}&time=${encodeURIComponent(time)}`;

      toast(`تم الحفظ بنجاح! ✔️ <a href="${mealUrl}" class="uc2f53a18">🍽️ تسجيل وجبة بهذه القراءة ➔</a>`, 6000);

    } else {

      toast("تم الحفظ بنجاح! ✔️");

    }

    $('reading').value = ''; $('mNotes').value = '';

    $('corrDoseInput').value = ''; $('corrDoseInput').dataset.dirty = "";

    if ($('doseTimeInput')) $('doseTimeInput').value = '';
    $('hypoTreatment').value = ''; $('actionsPanel').classList.add('hidden');

    refreshIOB();

  } catch (e) { alert("حدث خطأ أثناء الحفظ"); console.error(e); }

}

 

// مستمع لليوم المحدد فقط (بدل كل التاريخ) مع إلغاء المستمع السابق

function listenToDayMeasurements() {

  if (unsubscribe) { unsubscribe(); unsubscribe = null; }

  const day = $('dayPicker').value;

  const start = whenFromParts(day, '00:00');

  const end = new Date(start.getTime() + 24 * 3600e3);

  const q = query(measRef(), where('when', '>=', start), where('when', '<', end), orderBy('when', 'desc'));

  unsubscribe = onSnapshot(q, (snapshot) => {

    todayMeasurements = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));

    renderTimeline(todayMeasurements);

  }, (err) => { console.error(err); toast('تعذر تحميل القياسات'); });

}

 

function renderTimeline(dataArray) {

  const grid = $('timelineGrid'); const empty = $('empty');

  const searchQuery = $('searchBox').value.toLowerCase();

 

  let filtered = dataArray;

  if (searchQuery) filtered = filtered.filter(m => (m.notes || '').toLowerCase().includes(searchQuery) || (m.hypoTreatment || '').toLowerCase().includes(searchQuery) || (SLOT_NAMES[m.slotKey] || '').toLowerCase().includes(searchQuery));

 

  grid.innerHTML = '';

  if (filtered.length === 0) { grid.classList.add('hidden'); empty.classList.remove('hidden'); return; }

  grid.classList.remove('hidden'); empty.classList.add('hidden');

 

  filtered.forEach(m => {

    const mUnit = m.unit || therapy.unit;

    const _mg = glucoseMgdl(m, therapy.unit);
    const normalizedVal = _mg === null ? NaN : convert(_mg, 'mg/dL', therapy.unit);

    const css = glucoseState(normalizedVal, therapy.limits);

    const slotName = m.doseOnly ? ('جرعة بدون قياس · ' + (SLOT_NAMES[m.reportSlot] || m.reportSlot || '')) : (SLOT_NAMES[m.slotKey] || m.slotKey);

    const dt = toDateObj(m.when);

    const mTime = m.time || (dt ? pad(dt.getHours()) + ':' + pad(dt.getMinutes()) : '');

 

    let detailsHTML = '';

    if (m.correctionDose || m.hypoTreatment || m.carbs || m.mealDose || m.totalDose) {

      detailsHTML = `<div class="tl-details mt-10">`;

      if (m.hypoTreatment) detailsHTML += `<div class="tl-detail-item"><span>🧃 علاج هبوط</span><b class="ue04aeda4">${esc(m.hypoTreatment)}</b></div>`;

      if (m.correctionDose) detailsHTML += `<div class="tl-detail-item"><span>💧 تصحيح</span><b class="u25cb8a6a">${esc(m.correctionDose)} U</b></div>`;

      if (m.carbs) detailsHTML += `<div class="tl-detail-item"><span>🍔 كارب وجبة</span><b>${esc(m.carbs)}g</b></div>`;

      if (m.mealDose) detailsHTML += `<div class="tl-detail-item"><span>💉 جرعة أكل</span><b>${esc(m.mealDose)} U</b></div>`;

      if (m.totalDose) detailsHTML += `<div class="tl-detail-item u04a41a99"><span>⚡ الإجمالي</span><b class="ud8c2db59">${esc(m.totalDose)} U</b></div>`;

      detailsHTML += `</div>`;

    }



    // مقارنة ما بعد الوجبة بما قبل الوجبة إن وُجدت

    let diffBadgeHTML = '';

    if (m.slotKey && m.slotKey.startsWith('POST_')) {

      const preSlotMap = { POST_BREAKFAST: ['PRE_BREAKFAST', 'FASTING'], POST_LUNCH: ['PRE_LUNCH'], POST_DINNER: ['PRE_DINNER'] };

      const targets = preSlotMap[m.slotKey] || [];

      const preDoc = dataArray.find(x => x.id !== m.id && targets.includes(x.slotKey));

      if (preDoc) {

        const preNorm = preDoc.normalizedValue ?? convert(Number(preDoc.value), preDoc.unit || therapy.unit, therapy.unit);

        const diff = round(normalizedVal - preNorm, 1);

        const diffSign = diff > 0 ? `+${diff}` : `${diff}`;

        const diffColor = (diff > 50) ? '#ea580c' : (diff < 0) ? '#10b981' : '#166534';

        diffBadgeHTML = `<div class="tl-diff-badge uff6eee77"><span>📊 الفارق عن قبل الأكل:</span><b class="diff-${diff > 50 ? 'up' : diff < 0 ? 'down' : 'flat'}">${diffSign} ${therapy.unit}</b></div>`;

      }

    }



    // أزرار الإجراءات السريعة (ربط الوجبات بالقياسات)

    let actionsHTML = '';

    const dayVal = m.date || $('dayPicker').value;

    if (m.doseOnly) {
      actionsHTML = '';
    } else if (m.carbs > 0 || m.totalDose > 0) {

      actionsHTML = `<div class="tl-action-bar"><a href="meals.html?child=${encodeURIComponent(childId)}&slot=${encodeURIComponent(m.slotKey)}&date=${encodeURIComponent(dayVal)}" class="tl-action-link edit-meal">🍽️ عرض / تعديل تفاصيل الوجبة</a></div>`;

    } else if (['PRE_BREAKFAST', 'PRE_LUNCH', 'PRE_DINNER', 'SNACK', 'FASTING'].includes(m.slotKey)) {

      actionsHTML = `<div class="tl-action-bar"><a href="meals.html?child=${encodeURIComponent(childId)}&bg=${encodeURIComponent(m.value)}&unit=${encodeURIComponent(mUnit)}&slot=${encodeURIComponent(m.slotKey)}&date=${encodeURIComponent(dayVal)}&time=${encodeURIComponent(mTime)}" class="tl-action-link to-meal">🍱 تسجيل وجبة بهذه القراءة ➔</a></div>`;

    }



    const card = document.createElement('div'); card.className = 'tl-item';

    card.innerHTML = `

      <div class="tl-dot ${css.dot}"></div>

      <div class="tl-card">

        <div class="tl-head"><div><span class="tl-time">🕒 ${esc(mTime)}</span> | <span class="tl-slot">${esc(slotName)}</span></div><button class="icon-btn del-btn" data-id="${esc(m.id)}" data-meal="${(m.carbs > 0 || m.totalDose > 0) ? '1' : ''}">🗑️</button></div>

        ${m.doseOnly ? `<div class="tl-body"><div class="u4aa6b089">💉 جرعة بدون قياس سكر${m.reportSlot ? " · " + esc(SLOT_NAMES[m.reportSlot] || m.reportSlot) : ""}</div></div>` : `<div class="tl-body"><div class="tl-bg ${css.bg}">${esc(m.value)} <span class="u6c3ca254">${esc(mUnit)}</span></div><div class="u2026714c">${css.text}</div></div>`}

        ${diffBadgeHTML}

        ${detailsHTML}

        ${m.createdBy && m.createdByName && m.createdBy !== currentUser?.uid ? `<div class="tl-notes">👤 سجّلها: ${esc(m.createdByName)}</div>` : ''}
        ${m.notes ? `<div class="tl-notes">📝 ${esc(m.notes)}</div>` : ''}

        ${actionsHTML}

      </div>`;

    grid.appendChild(card);

  });

 

  grid.querySelectorAll('.del-btn').forEach(btn => {

    btn.onclick = async () => {

      const msg = btn.dataset.meal ? 'هذا السجل يحتوي وجبة وجرعة أنسولين، وسيُحذف كله معهم. تأكيد الحذف؟' : 'تأكيد الحذف؟';

      if (confirm(msg)) {

        await deleteDoc(doc(db, "parents", parentId, "children", childId, "measurements", btn.dataset.id));

        toast('تم الحذف'); refreshIOB();

      }

    };

  });

}

 

function sendToMeals() {

  const val = $('reading').value; const unit = $('unitSel').value; const slot = $('slotKey').value; const date = $('dayPicker').value; const time = $('timePicker').value;

  location.href = `meals.html?child=${encodeURIComponent(childId)}&bg=${encodeURIComponent(val || '')}&unit=${encodeURIComponent(unit)}&slot=${encodeURIComponent(slot)}&date=${encodeURIComponent(date)}&time=${encodeURIComponent(time)}`;

}

 

// --- التصدير ---

function getExportData() {

  return todayMeasurements.map(m => {

    const dt = toDateObj(m.when);

    const time = m.time || (dt ? pad(dt.getHours()) + ':' + pad(dt.getMinutes()) : '');

    return [time, SLOT_NAMES[m.slotKey] || m.slotKey, `${m.value} ${m.unit}`, m.state, m.correctionDose || 0, m.carbs || 0, m.totalDose || 0, m.hypoTreatment || '', m.notes || ''];

  });

}

// حماية CSV: اقتباس الحقول + منع حقن الصيغ في Excel

const csvCell = c => { let s = String(c ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };

 

function exportCSV() {

  const rows = [['الوقت', 'النوع', 'القيمة', 'الحالة', 'تصحيح (U)', 'كارب (g)', 'إجمالي الأنسولين', 'علاج الهبوط', 'ملاحظات'], ...getExportData()];

  const csv = rows.map(r => r.map(csvCell).join(',')).join('\n');

  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });

  const url = URL.createObjectURL(blob);

  const a = document.createElement('a'); a.href = url; a.download = `سجل_${$('dayPicker').value}.csv`; a.click();

  setTimeout(() => URL.revokeObjectURL(url), 1000);

}

 

async function exportXLSX() {

  if (!window.XLSX) {

    await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'; s.integrity = 'sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw'; s.crossOrigin = 'anonymous'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });

  }

  const rows = [['الوقت', 'النوع', 'القيمة', 'الحالة', 'تصحيح (U)', 'كارب (g)', 'إجمالي الأنسولين', 'علاج الهبوط', 'ملاحظات'], ...getExportData()];

  const ws = window.XLSX.utils.aoa_to_sheet(rows);

  const wb = window.XLSX.utils.book_new(); window.XLSX.utils.book_append_sheet(wb, ws, "القياسات");

  window.XLSX.writeFile(wb, `سجل_${$('dayPicker').value}.xlsx`);

}

 

// ===== جرعة بدون قياس سكر + ملاحظة اليوم =====
// الجرعة تُحفظ كوثيقة في القياسات (بدون قيمة سكر) وتظهر في التقرير حسب reportSlot.
// ملاحظة اليوم تُحفظ داخل وثيقة الطفل في الحقل dayNotes (تاريخ -> نص).
const childDocRef = () => doc(db, "parents", parentId, "children", childId);

async function loadDayNote() {
  const day = $('dayPicker').value;
  if (!day || !parentId || !$('dayNoteText')) return;
  try {
    const s = await getDoc(childDocRef());
    const notes = (s.exists() && s.data().dayNotes) || {};
    $('dayNoteText').value = notes[day] || '';
  } catch (e) { console.warn('loadDayNote', e); }
}

async function saveDoseOnly() {
  const units = parseFloat($('doUnits').value);
  const day = $('dayPicker').value || localDateStr(new Date());
  const time = $('doTime').value || '';
  const slotKey = $('doSlot').value || 'OTHER';
  const notes = $('doNotes').value.trim();
  if (!(units > 0)) { toast('اكتب عدد الوحدات'); return; }
  if (!time) { toast('اكتب وقت الجرعة'); return; }
  if (therapy.maxDose && units > therapy.maxDose) { alert(`⛔ الجرعة (${units}U) أعلى من الحد الأقصى المحدد للطفل (${therapy.maxDose}U).`); return; }
  try {
    await addDoc(measRef(), {
      date: day, time, when: whenFromParts(day, time),
      ...stamp(), slotKey: 'OTHER', slotOrder: 200, reportSlot: slotKey,
      totalDose: units, doseOnly: true, doseSource: 'user_reported',
      notes: notes || null, createdAt: serverTimestamp()
    });
    $('doUnits').value = ''; $('doNotes').value = ''; $('doTime').value = '';
    toast('تم حفظ الجرعة ✔️');
  } catch (e) { console.error(e); alert('حدث خطأ أثناء حفظ الجرعة'); }
}

async function saveDayNote() {
  const day = $('dayPicker').value || localDateStr(new Date());
  const text = $('dayNoteText').value.trim();
  try {
    await setDoc(childDocRef(), { dayNotes: { [day]: text ? text : deleteField() } }, { merge: true });
    toast(text ? 'تم حفظ ملاحظة اليوم ✔️' : 'تم حذف ملاحظة اليوم');
  } catch (e) { console.error(e); alert('حدث خطأ أثناء حفظ ملاحظة اليوم'); }
}


// ===== النشاط البدني (اختياري): سياق لمراجعة القراءات فقط =====
// يُحفظ في dayActivity داخل وثيقة الطفل (تاريخ -> قائمة). لا يدخل في حساب الجرعات أو التنبيهات.
const ACT_INTENSITY = { light: 'خفيف', moderate: 'متوسط', vigorous: 'شديد' };

async function loadDayActivity() {
  const list = $('actList');
  const day = $('dayPicker') && $('dayPicker').value;
  if (!list || !day) return;
  try {
    const s = await getDoc(childDocRef());
    const all = (s.exists() && s.data().dayActivity) || {};
    const items = Array.isArray(all[day]) ? all[day] : [];
    list.textContent = '';
    if (!items.length) { list.textContent = 'لا يوجد نشاط مسجل لهذا اليوم.'; return; }
    items.forEach(it => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px dashed #e2e8f0;';
      const txt = document.createElement('span');
      txt.textContent = `🏃 ${it.type} • ${it.minutes} دقيقة • ${ACT_INTENSITY[it.intensity] || '—'}${it.time ? ' • ' + it.time : ''}`;
      const del = document.createElement('button');
      del.type = 'button'; del.className = 'btn'; del.textContent = 'حذف';
      del.addEventListener('click', async () => {
        if (!confirm('حذف هذا النشاط؟')) return;
        try { await setDoc(childDocRef(), { dayActivity: { [day]: arrayRemove(it) } }, { merge: true }); toast('تم حذف النشاط'); loadDayActivity(); }
        catch (e) { console.error(e); alert('حدث خطأ أثناء الحذف'); }
      });
      row.append(txt, del);
      list.appendChild(row);
    });
  } catch (e) { console.warn('loadDayActivity', e); }
}

async function saveActivity() {
  const day = $('dayPicker').value || localDateStr(new Date());
  const type = $('actType').value;
  const minutes = parseInt($('actMinutes').value, 10);
  const intensity = $('actIntensity').value;
  const time = $('actTime').value || '';
  if (!type) { toast('اختر نوع النشاط'); return; }
  if (!(minutes >= 1 && minutes <= 600)) { toast('اكتب مدة النشاط بالدقائق (من 1 إلى 600)'); return; }
  if (!ACT_INTENSITY[intensity]) { toast('اختر شدة النشاط'); return; }
  const entry = { type, minutes, intensity };
  if (time) entry.time = time;
  try {
    await setDoc(childDocRef(), { dayActivity: { [day]: arrayUnion(entry) } }, { merge: true });
    $('actType').value = ''; $('actMinutes').value = ''; $('actIntensity').value = ''; $('actTime').value = '';
    toast('تم حفظ النشاط ✔️');
    loadDayActivity();
  } catch (e) { console.error(e); alert('حدث خطأ أثناء حفظ النشاط'); }
}

// ---------- جرعة القاعدي (الترسيبا): basalLogs/{التاريخ} بنفس شكل child.html ----------
const basalRef = d => doc(db, 'parents', parentId, 'children', childId, 'basalLogs', d);
const basalDay = () => $('dayPicker').value || localDateStr(new Date());
let basalName = 'الأنسولين القاعدي';

function paintBasalStatus(data, day) {
  const st = $('blStatus');
  if (!st) return;
  const done = !!(data && data.taken);
  st.className = 'basal-log-status ' + (done ? 'done' : 'pending');
  st.textContent = done
    ? `✅ مسجّل ليوم ${day}: ${data.dose} وحدة (${data.time || '—'})`
    : `⏳ لا توجد جرعة قاعدي مسجّلة ليوم ${day}`;
  $('blUndoBtn')?.classList.toggle('hidden', !done);
}

async function refreshBasal() {
  if (!$('blStatus')) return;
  const day = basalDay();
  if (day > localDateStr(new Date())) {
    paintBasalStatus(null, day);
    $('blStatus').textContent = 'لا يمكن تسجيل جرعة قاعدي في تاريخ مستقبلي.';
    return;
  }
  try {
    const s = await getDoc(basalRef(day));
    if (basalDay() !== day) return;
    paintBasalStatus(s.exists() ? s.data() : null, day);
  } catch (e) { console.warn('basal read failed', e); }
}

function initBasalLog() {
  if (!$('blSaveBtn') || !basalChild) return;
  const p = getProtocol(basalChild);
  basalName = p.insulin.basal || basalName;
  const rec = p.insulin.basalDose;
  const t = String(basalChild.basalTime || basalChild.insulin?.basalTime || '').trim();
  $('blInfo').textContent = `${basalName} • الجرعة المقترحة: ${rec ? rec + ' وحدة' : 'حسب الوصفة'} • الموعد المعتاد: ${t || 'غير محدد'}`;
  if (rec && !$('blDose').value) $('blDose').value = rec;
  if (/^\d{2}:\d{2}$/.test(t) && !$('blTime').value) $('blTime').value = t;
  $('blSaveBtn').addEventListener('click', saveBasalLog);
  $('blUndoBtn').addEventListener('click', undoBasalLog);
  $('dayPicker').addEventListener('change', refreshBasal);
  refreshBasal();
}

async function saveBasalLog() {
  const day = basalDay();
  const dose = parseFloat($('blDose').value);
  const time = $('blTime').value || '';
  if (day > localDateStr(new Date())) { toast('اختر اليوم أو يوم سابق'); return; }
  if (!(dose > 0 && dose <= 100)) { toast('اكتب عدد الوحدات (من 0.5 إلى 100)'); return; }
  if (!time) { toast('اكتب وقت الحقن'); return; }
  try {
    const old = await getDoc(basalRef(day));
    if (old.exists() && old.data().taken &&
        !confirm(`فيه جرعة مسجلة ليوم ${day}: ${old.data().dose} وحدة (${old.data().time || '—'}).\nهل تريد استبدالها بـ ${dose} وحدة؟`)) return;
    await setDoc(basalRef(day), stamp({ taken: true, date: day, dose, time, insulin: basalName, recordedAt: serverTimestamp() }), { merge: true });
    toast('تم حفظ جرعة القاعدي ✔️');
    refreshBasal();
  } catch (e) {
    console.error(e);
    alert(e && e.code === 'permission-denied' ? 'لا يمكنك تعديل جرعة سجّلها شخص آخر.' : 'حدث خطأ أثناء حفظ جرعة القاعدي');
  }
}

async function undoBasalLog() {
  const day = basalDay();
  if (!confirm(`حذف تسجيل جرعة القاعدي ليوم ${day} نهائيًا؟`)) return;
  try {
    await deleteDoc(basalRef(day));
    toast('تم حذف التسجيل 🗑️');
    refreshBasal();
  } catch (e) {
    console.error(e);
    alert(e && e.code === 'permission-denied' ? 'لا يمكنك تعديل جرعة سجّلها شخص آخر.' : 'تعذر حذف التسجيل');
  }
}

function setupEventListeners() {
  if ($('doSlot')) $('doSlot').innerHTML = $('slotKey').innerHTML;
  if ($('doSaveBtn')) $('doSaveBtn').addEventListener('click', saveDoseOnly);
  if ($('dayNoteSaveBtn')) $('dayNoteSaveBtn').addEventListener('click', saveDayNote);
  if ($('actSaveBtn')) $('actSaveBtn').addEventListener('click', saveActivity);
  loadDayActivity();
  loadDayNote();
  initBasalLog();

  $('reading').addEventListener('input', calculateSmartAlert);

  $('slotKey').addEventListener('change', calculateSmartAlert);

  $('saveBtn').addEventListener('click', saveMeasurement);

  $('toMealsBtn').addEventListener('click', sendToMeals);

  $('corrDoseInput').addEventListener('input', () => $('corrDoseInput').dataset.dirty = "true");

  $('hypoFoodsBtn').addEventListener('click', openHypoFoods);
  $('hypoFoodsClose').addEventListener('click', () => $('hypoFoodsDlg').close());
  document.querySelectorAll('.chip-btn').forEach(btn => btn.addEventListener('click', () => $('hypoTreatment').value = btn.dataset.val));

  $('dayPicker').addEventListener('change', () => { listenToDayMeasurements(); refreshIOB(); loadDayNote(); loadDayActivity(); });

  $('timePicker').addEventListener('change', refreshIOB);

  $('searchBox').addEventListener('input', () => renderTimeline(todayMeasurements));

  $('exportCsvBtn').addEventListener('click', exportCSV);

  $('exportXlsxBtn').addEventListener('click', exportXLSX);

}

// ===== أصناف رفع السكر (المكتبة مفلترة بوسم #علاج_هبوط) =====
async function openHypoFoods() {
  const dlg = $('hypoFoodsDlg'), list = $('hypoFoodsList'), note = $('hypoFoodsNote');
  list.textContent = 'جارٍ التحميل…'; note.textContent = '';
  if (!dlg.open) dlg.showModal();
  try {
    const { foods } = await loadFoodLibrary(db, { collection, getDocs, query, where, Timestamp });
    const target = Number(therapy.hypoCarbs) || 15;
    const items = hypoItems(foods, target);
    if (!items.length) { list.textContent = 'لا توجد أصناف موسومة لرفع السكر في المكتبة.'; return; }
    note.textContent = `الكمية التقريبية التي تعطي ${target} جم كارب. اضغط على الصنف لتسجيله في علاج الهبوط.`;
    list.innerHTML = '';
    items.forEach(it => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'hypo-item';
      const n = document.createElement('span'); n.textContent = it.name;
      const g = document.createElement('b'); g.textContent = it.pieces ? `${it.pieces} · ${it.grams} جم` : `≈ ${it.grams} جم/مل`;
      b.append(n, g);
      b.addEventListener('click', () => { $('hypoTreatment').value = it.pieces ? `${it.name} ${it.pieces} (${it.grams} جم)` : `${it.name} ${it.grams} جم/مل`; dlg.close(); });
      list.appendChild(b);
    });
  } catch (e) { console.error(e); list.textContent = 'تعذر تحميل المكتبة. حاول مرة أخرى.'; }
}
