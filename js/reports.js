// js/reports.js
import { auth, db } from './firebase-config.js';
import {
  collection, doc, getDoc, getDocs, query, where, orderBy, limit
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import { clearSessionData } from './session-clear.js';
import { initFollower } from './caregiver.js?v=3';
import { MGDL_PER_MMOL, STANDARD_LIMITS, getProtocol, classifyGlucose, glucoseMgdl } from './child-protocol.js';
import { esc } from './ui-utils.js';
import { csvCell } from './csv-safe.js';
import { detectClinicalPatterns, STABLE_PATTERN } from './insights.js?v=1';
import { renderTheoryVsActual, renderDailyComparison, dayCompleteness, docInsulin } from './theory-vs-actual.js?v=3';
import { setupReportsCharts, calcParts, drawPie, drawModalDayProfile } from './reports-charts.js?v=1';
import { setupReportsCompare, runCompare, buildAI } from './reports-compare.js?v=1';
import { setupReportsExport, exportCSV, exportXLSX, exportPdf } from './reports-export.js?v=1';
import { setupReportsDetail, ensureModal, openDetail } from './reports-detail.js?v=1';

function formatDecHour(dec) {
  const h = Math.floor(dec);
  const m = Math.round((dec - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

const $ = id => document.getElementById(id);
const setText = (el, v) => { if (el) el.textContent = (v == null || v === '') ? '—' : v; };
const round1 = n => Math.round((+n || 0) * 10) / 10;
const mgdl2mmol = v => v / MGDL_PER_MMOL, mmol2mgdl = v => v * MGDL_PER_MMOL;

function calcAge(bd) {
  if (!bd) return '-';
  const b = new Date(bd), t = new Date();
  let a = t.getFullYear() - b.getFullYear();
  const m = t.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && t.getDate() < b.getDate())) a--;
  return a;
}

const SLOT_ORDER = ["WAKE","FASTING","PRE_BREAKFAST","POST_BREAKFAST","PRE_LUNCH","POST_LUNCH","PRE_DINNER","POST_DINNER","SNACK","BEDTIME","DURING_SLEEP"];
const SLOT_LABEL = {
  FASTING:'صائم', PRE_BREAKFAST:'ق.الفطار', POST_BREAKFAST:'ب.الفطار',
  PRE_LUNCH:'ق.الغداء', POST_LUNCH:'ب.الغداء',
  PRE_DINNER:'ق.العشاء', POST_DINNER:'ب.العشاء',
  SNACK:'سناك', BEDTIME:'قبل النوم', DURING_SLEEP:'أثناء النوم', WAKE:'استيقاظ', NIGHT_AM:'بعد منتصف الليل'
};

function clockOf(v){
  const t = v.raw && v.raw.time;
  if (t && /^\d{1,2}:\d{2}/.test(t)) return t.slice(0,5).padStart(5,'0');
  const rw = v.raw && (v.raw.when || v.raw.timestamp);
  const w = rw && rw.toDate ? rw.toDate() : (rw ? new Date(rw) : null);
  return (w && !isNaN(w)) ? String(w.getHours()).padStart(2,'0') + ':' + String(w.getMinutes()).padStart(2,'0') : '';
}
// قياسات النوم بعد منتصف الليل (00:00 إلى 05:59) تُعرض في عمود أول الصف، التاريخ الفعلي لا يتغير
function isNightAM(r){
  if (r.slot !== 'BEDTIME' && r.slot !== 'DURING_SLEEP') return false;
  const c = clockOf(r);
  return !!c && parseInt(c, 10) < 6;
}

function formatDate(d) { return d.toLocaleDateString('ar-EG', { weekday: 'short', day: '2-digit', month: 'numeric' }); }
function toast(m) {
  const t = $('toast');
  if (!t) return;
  t.textContent = m;
  t.style.display = 'block';
  clearTimeout(t._t);
  t._t = setTimeout(() => t.style.display = 'none', 2200);
}
function showLoader(v) { const l = $('appLoader'); if (l) l.style.display = v ? 'flex' : 'none'; }

const urlParams = new URLSearchParams(location.search);
let currentUser;
let childId = urlParams.get('child') || localStorage.getItem('selectedChildId') || localStorage.getItem('lastChildId');
let childRef, child, childProto;
let unitSel, fromDate, toDate, reportGrid, emptyGrid, cmpElems, aiTable;
let sysLimits = { critLow: 54, low: 70, high: 180, critHigh: 250 };
let sysUnit = 'mg/dL';
let reportDays = [];
let parentIdForQuery = null;
let lastLabHba1cVal = null;

function setupRoleNavigation(isDoc, pId, cId) {
  if (window.__careRole) return;
  const safeChild = encodeURIComponent(cId || childId || '');
  const safeParent = encodeURIComponent(pId || parentIdForQuery || '');
  const qDoc = `?child=${safeChild}&parentId=${safeParent}`;
  const qChild = `?child=${safeChild}`;
  const workstationUrl = `doctor-child.html${qDoc}`;

  const parentNav = $('parentNav');
  const doctorNav = $('doctorNav');
  const backBtn = $('backBtn');
  const breadRoot = $('breadRootLink');
  const breadChild = $('breadChildName');

  if (isDoc) {
    if (parentNav) { parentNav.classList.add('hidden'); parentNav.style.display = 'none'; }
    if (doctorNav) { doctorNav.classList.remove('hidden'); doctorNav.style.display = 'flex'; }

    $('navDocStation')?.setAttribute('href', workstationUrl);
    $('navDocReports')?.setAttribute('href', `reports.html${qDoc}`);
    $('navDocLabs')?.setAttribute('href', `labs.html${qDoc}`);
    $('navDocVisits')?.setAttribute('href', `visits.html${qDoc}`);
    $('navDocDoses')?.setAttribute('href', `${workstationUrl}#protocolSection`);

    if (backBtn) {
      backBtn.innerHTML = '🏠 رجوع للوحة العيادة';
      backBtn.onclick = () => location.href = 'doctor-dashboard.html';
    }

    if (breadRoot) {
      breadRoot.textContent = 'عيادتي (قائمة المرضى) 👨‍⚕️';
      breadRoot.href = 'doctor-dashboard.html';
    }
    if (breadChild) {
      breadChild.href = workstationUrl;
    }

    $('doctorQuickBanner')?.classList.remove('hidden');
    $('btnGoWorkstationBanner')?.setAttribute('href', workstationUrl);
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
      backBtn.innerHTML = '🏠 رجوع للوحة الطفل';
      backBtn.onclick = () => location.href = `child.html${qChild}`;
    }

    if (breadRoot) {
      breadRoot.textContent = 'أطفالي 👨‍👩‍👧‍👦';
      breadRoot.href = 'parent.html';
    }
    if (breadChild) {
      breadChild.href = `child.html${qChild}`;
    }

    $('doctorQuickBanner')?.classList.add('hidden');
  }
}

onAuthStateChanged(auth, async (u) => {
  if (!u) { location.href = 'index.html'; return; }
  currentUser = u;

  parentIdForQuery = urlParams.get('parentId') || localStorage.getItem('selectedParentId') || u.uid;
  const isDoctorMode = urlParams.has('parentId') && parentIdForQuery !== u.uid;
  if (isDoctorMode) await initFollower(parentIdForQuery, childId);
  setupRoleNavigation(isDoctorMode, parentIdForQuery, childId);

  $('logoutBtn')?.addEventListener('click', () => (clearSessionData(), signOut(auth)).then(() => location.href = 'index.html').catch(() => {}));

  wire();
  showLoader(true);
  try {
    await loadChild(parentIdForQuery);
    unitSel.value = sysUnit;
    fillThresholdChips();
    setQuickRange('1w');
    await renderReport();
  } catch (e) {
    console.error(e);
    alert('تعذر تحميل بيانات التقرير، يرجى التأكد من الصلاحيات أو الاتصال.');
  } finally {
    showLoader(false);
  }
});

function wire() {
  unitSel = $('unitSel'); fromDate = $('fromDate'); toDate = $('toDate');
  reportGrid = $('reportGrid'); emptyGrid = $('emptyGrid'); aiTable = $('aiTable');
  cmpElems = { AFrom: $('cmpAFrom'), ATo: $('cmpATo'), BFrom: $('cmpBFrom'), BTo: $('cmpBTo') };

  $('openPrint').onclick = () => window.open(`reports-print.html?child=${encodeURIComponent(childId)}&parentId=${encodeURIComponent(parentIdForQuery)}&from=${fromDate.value}&to=${toDate.value}&unit=${encodeURIComponent(unitSel.value)}${($('withCover') && $('withCover').checked) ? '&cover=1' + (($('withCoverDoc') && $('withCoverDoc').checked) ? '&coverDoc=1' : '') : ''}`, '_blank');
  $('openPrintBlank').onclick = () => window.open(`reports-print.html?child=${encodeURIComponent(childId)}&parentId=${encodeURIComponent(parentIdForQuery)}&from=${fromDate.value}&to=${toDate.value}&unit=${encodeURIComponent(unitSel.value)}&blank=1`, '_blank');
  if ($('withCover') && $('withCoverDoc')) {
    const syncDoc = () => { $('withCoverDoc').disabled = !$('withCover').checked; if ($('withCoverDoc').disabled) $('withCoverDoc').checked = false; };
    $('withCover').addEventListener('change', syncDoc); syncDoc();
  }
  $('exportPdf').onclick = exportPdf;
  $('exportCsv').onclick = exportCSV;
  $('exportXlsx').onclick = exportXLSX;
  $('applyBtn').onclick = renderReport;
  $('cmpRun').onclick = runCompare;

  unitSel.onchange = () => { fillThresholdChips(); renderReport(); };
  $('quickRange').onchange = (e) => {
    if (e.target.value === 'custom') return;
    setQuickRange(e.target.value);
    renderReport();
  };
  $('measureType').onchange = renderReport;

  ensureModal();
  reportGrid.addEventListener('click', e => {
    const c = e.target.closest('.grid-cell.clickable'); if (!c) return;
    openDetail(c.dataset.day, c.dataset.slot);
  });
  reportGrid.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const c = e.target.closest('.grid-cell.clickable'); if (!c) return;
    e.preventDefault(); openDetail(c.dataset.day, c.dataset.slot);
  });
}

const isoLocal = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function setQuickRange(range) {
  const to = new Date();
  const from = new Date();
  if (range === '1w') from.setDate(from.getDate() - 7);
  else if (range === '2w') from.setDate(from.getDate() - 14);
  else if (range === '1m') from.setMonth(from.getMonth() - 1);
  else if (range === '3m') from.setMonth(from.getMonth() - 3);

  $('toDate').value = isoLocal(to);
  $('fromDate').value = isoLocal(from);
  cmpElems.AFrom.value = $('fromDate').value;
  cmpElems.ATo.value = $('toDate').value;

  const diffTime = Math.abs(to - from);
  const prevTo = new Date(from); prevTo.setDate(prevTo.getDate() - 1);
  const prevFrom = new Date(prevTo.getTime() - diffTime);
  cmpElems.BFrom.value = isoLocal(prevFrom);
  cmpElems.BTo.value = isoLocal(prevTo);
}

async function loadChild(parentId) {
  childRef = doc(db, 'parents', parentId, 'children', childId);
  let snap = await getDoc(childRef);

  if (!snap.exists() && parentId !== currentUser?.uid) {
    const fallbackRef = doc(db, 'parents', currentUser.uid, 'children', childId);
    const fallbackSnap = await getDoc(fallbackRef);
    if (fallbackSnap.exists()) {
      childRef = fallbackRef;
      snap = fallbackSnap;
      parentIdForQuery = currentUser.uid;
      localStorage.setItem('selectedParentId', currentUser.uid);
    }
  }

  // مسار احتياطي للطبيب عبر سجل مرضى العيادة
  if (!snap.exists()) {
    try {
      const docPatSnap = await getDoc(doc(db, `doctors/${currentUser.uid}/patients/${childId}`));
      if (docPatSnap.exists() && docPatSnap.data()?.parentId) {
        parentIdForQuery = docPatSnap.data().parentId;
        childRef = doc(db, 'parents', parentIdForQuery, 'children', childId);
        snap = await getDoc(childRef);
      }
    } catch (e) {}
  }

  if (!snap.exists()) throw new Error('child-not-found');
  child = snap.data();
  childProto = getProtocol(child);

  sysUnit = childProto.unit;
  sysLimits = {
    critLow: childProto.limits.critical_low,
    low: childProto.limits.low,
    high: childProto.limits.high,
    critHigh: childProto.limits.critical_high
  };

  const isDoc = (parentIdForQuery !== currentUser?.uid) || urlParams.has('parentId');
  setupRoleNavigation(isDoc, parentIdForQuery, childId);

  const cName = child.identity?.name || child.name || 'الطفل';
  setText($('breadChildName'), cName);
  setText($('topChildName'), cName);
  if ($('topAvatar')) $('topAvatar').textContent = (cName || 'أ').trim().charAt(0);

  const age = calcAge(child.identity?.dob || child.birthDate);
  const gVal = child.identity?.gender || child.gender;
  const genderStr = gVal === 'female' ? 'أنثى' : (gVal === 'male' ? 'ذكر' : '');
  const regimenStr = child.regimen === 'pump' ? 'مضخة إنسولين' : 'حقن يومية (MDI)';
  const metaParts = [];
  if (age !== '-') metaParts.push(`العمر: ${age} سنة`);
  if (genderStr) metaParts.push(genderStr);
  if (regimenStr) metaParts.push(regimenStr);
  setText($('topChildMeta'), metaParts.join(' • ') || '—');

  try {
    const labQ = query(collection(db, `parents/${parentIdForQuery}/children/${childId}/labs`), orderBy('when', 'desc'), limit(1));
    const labSnap = await getDocs(labQ);
    if (!labSnap.empty) {
      const lastLab = labSnap.docs[0].data();
      if (lastLab?.hba1c?.value != null && !Number.isNaN(Number(lastLab.hba1c.value))) {
        lastLabHba1cVal = Number(lastLab.hba1c.value);
        const when = lastLab.when?.toDate ? lastLab.when.toDate() : (lastLab.date ? new Date(lastLab.date) : null);
        const dateStr = when ? when.toLocaleDateString('ar-EG', { month: 'short', year: 'numeric' }) : '';
        setText($('statLastLab'), `${lastLabHba1cVal.toFixed(1)}% ${dateStr ? `(${dateStr})` : ''}`);
      } else {
        setText($('statLastLab'), '—');
      }
    } else {
      setText($('statLastLab'), 'لا توجد تحاليل');
    }
  } catch (err) {
    console.warn('Could not fetch last lab:', err);
    setText($('statLastLab'), '—');
  }
}

function limitsInUnit(targetUnit) {
  if (targetUnit === sysUnit) return { ...sysLimits };
  // إذا كانت حدود الطفل قياسية عالمية غير مخصصة، نستخدم الأرقام القياسية الدقيقة للوحدة المختارة
  if (childProto && !childProto.limitsCustom && STANDARD_LIMITS[targetUnit]) {
    const std = STANDARD_LIMITS[targetUnit];
    return { critLow: std.critical_low, low: std.low, high: std.high, critHigh: std.critical_high };
  }
  if (targetUnit === 'mmol/L' && sysUnit === 'mg/dL') {
    return { critLow: round1(mgdl2mmol(sysLimits.critLow)), low: round1(mgdl2mmol(sysLimits.low)), high: round1(mgdl2mmol(sysLimits.high)), critHigh: round1(mgdl2mmol(sysLimits.critHigh)) };
  }
  if (targetUnit === 'mg/dL' && sysUnit === 'mmol/L') {
    return { critLow: Math.round(mmol2mgdl(sysLimits.critLow)), low: Math.round(mmol2mgdl(sysLimits.low)), high: Math.round(mmol2mgdl(sysLimits.high)), critHigh: Math.round(mmol2mgdl(sysLimits.critHigh)) };
  }
  return { ...sysLimits };
}

function fillThresholdChips() {
  const u = unitSel.value;
  const L = limitsInUnit(u);
  if ($('statTIRRangeSub')) $('statTIRRangeSub').textContent = `${L.low} - ${L.high} ${u}`;
  $('thresholdChips').innerHTML = `
    <span class="chip">هبوط حرج: <b>&lt; ${L.critLow} ${u}</b></span>
    <span class="chip">هبوط: <b>&lt; ${L.low} ${u}</b></span>
    <span class="chip">النطاق الطبيعي: <b>${L.low} – ${L.high} ${u}</b></span>
    <span class="chip">ارتفاع: <b>&gt; ${L.high} ${u}</b></span>
    <span class="chip">ارتفاع حرج: <b>&gt; ${L.critHigh} ${u}</b></span>
    ${childProto && childProto.limitsCustom
      ? '<span class="chip u630fd15b">⚠️ حدود مخصصة لهذا الطفل</span>'
      : '<span class="chip ud2abea56">الحدود القياسية (ISPAD/ADA)</span>'}
  `;
}

function classFor(val, u) {
  if (val == null) return '';
  const L = limitsInUnit(u);
  switch (classifyGlucose(val, L)) {
    case 'critHigh': return 'crit';
    case 'high': return 'mild';
    case 'critLow': return 'crit';
    case 'low': return 'sev';
    default: return 'ok';
  }
}

async function fetchRange(fromISO, toISO) {
  const col = collection(childRef, 'measurements');
  const qy = query(col, where('date', '>=', fromISO), where('date', '<=', toISO));
  const snap = await getDocs(qy);
  const unit = unitSel.value;
  const mType = $('measureType').value;
  const arr = [];

  snap.forEach(s => {
    const x = s.data();
    if (mType !== 'all' && x.measureMethod && x.measureMethod !== mType) return;

    const mgv = glucoseMgdl(x, sysUnit);
    const v = mgv === null ? NaN : (unit.includes('mmol') ? mgdl2mmol(mgv) : mgv);

    let mWhen = null;
    if (x.when?.toDate) mWhen = x.when.toDate();
    else if (x.timestamp?.toDate) mWhen = x.timestamp.toDate();
    else if (x.date) mWhen = new Date(x.date + (x.time ? 'T' + x.time : 'T00:00:00'));
    else mWhen = new Date();

    arr.push({
      date: x.date || isoLocal(mWhen),
      when: mWhen,
      slot: x.doseOnly ? (x.reportSlot || x.slotKey || 'OTHER') : (x.slotKey || x.slot || 'OTHER'),
      doseOnly: !!x.doseOnly,
      val: Number.isFinite(+v) ? round1(+v) : null,
      carbs: Number(x.carbs) || 0,
      ins: docInsulin(x),
      notes: x.notes || '',
      id: s.id,
      raw: x
    });
  });
  return arr.sort((a, b) => a.when - b.when);
}

async function fetchBasalLogs(fromISO, toISO) {
  const basalMap = {};
  if (!childRef) return basalMap;
  try {
    const col = collection(db, `parents/${parentIdForQuery}/children/${childId}/basalLogs`);
    try {
      const qy = query(col, where('date', '>=', fromISO), where('date', '<=', toISO));
      const snap = await getDocs(qy);
      snap.forEach(s => {
        const d = s.data();
        const k = d.date || s.id;
        if (d.taken !== false) basalMap[k] = Number(d.dose) || 0;
      });
    } catch (e1) {
      const snap = await getDocs(col);
      snap.forEach(s => {
        const d = s.data();
        const k = d.date || s.id;
        if (k >= fromISO && k <= toISO && d.taken !== false) basalMap[k] = Number(d.dose) || 0;
      });
    }
  } catch (err) {
    console.warn('fetchBasalLogs error:', err);
  }
  return basalMap;
}

function groupByDaySlot(list, basalMap = {}) {
  const days = {};
  const defaultBasal = childProto?.insulin?.basalDose || 0;
  for (const r of list) {
    const key = r.date;
    days[key] = days[key] || {
      key,
      date: new Date(key + 'T00:00:00'),
      slots: {},
      dailyCarbs: 0,
      dailyInsulin: 0,
      dailyBolus: 0,
      dailyBasal: (basalMap[key] != null ? basalMap[key] : defaultBasal),
      basalConfirmed: basalMap[key] != null,
      dailyTDD: 0,
      basalRatio: 0,
      bolusRatio: 0
    };
    const slotKey = isNightAM(r) ? 'NIGHT_AM' : (r.slot === 'WAKE' ? 'FASTING' : r.slot);
    days[key].slots[slotKey] = days[key].slots[slotKey] || [];
    days[key].slots[slotKey].push(r);
    days[key].dailyCarbs += (r.carbs || 0);
    days[key].dailyInsulin += (r.ins || 0);
  }
  for (const k in days) {
    const d = days[k];
    d.dailyBolus = d.dailyInsulin;
    if (d.dailyBasal == null) d.dailyBasal = (basalMap[k] != null ? basalMap[k] : defaultBasal);
    d.dailyTDD = d.basalConfirmed ? round1(d.dailyBasal + d.dailyBolus) : 0;
    d.basalRatio = d.dailyTDD > 0 ? Math.round((d.dailyBasal / d.dailyTDD) * 100) : 0;
    d.bolusRatio = d.dailyTDD > 0 ? (100 - d.basalRatio) : 0;
  }
  return Object.values(days).sort((a, b) => a.date - b.date);
}

function cellHTML(vals, u, k) {
  if (!vals || !vals.length) return '';
  vals.sort((a, b) => {
    const tA = a.when instanceof Date ? a.when.getTime() : (a.when ? new Date(a.when).getTime() : 0);
    const tB = b.when instanceof Date ? b.when.getTime() : (b.when ? new Date(b.when).getTime() : 0);
    return tA - tB;
  });
  if (k === 'NIGHT_AM') {
    let h = `<div class="cell-data">`;
    for (const x of vals) {
      if (x.val !== null) h += `<div class="v ${classFor(x.val, u)}">${x.val}</div>`;
      if (x.ins > 0) h += `<div class="badge-ins">💉 ${round1(x.ins)}U</div>`;
    }
    return h + `</div>`;
  }
  const reads = vals.filter(z => !z.doseOnly);
  const v = reads.length ? reads[reads.length - 1] : vals[vals.length - 1];
  const insTotal = (v.ins || 0) + vals.filter(z => z.doseOnly && z !== v).reduce((s, z) => s + (z.ins || 0), 0);
  let html = `<div class="cell-data">`;
  if (v.val !== null) {
    const cls = classFor(v.val, u);
    html += `<div class="v ${cls}">${v.val}</div>`;
  }
  if (v.carbs > 0) html += `<div class="badge-carb">🍔 ${round1(v.carbs)}g</div>`;
  if (insTotal > 0 || (v.carbs > 0 && insTotal === 0)) html += `<div class="badge-ins">💉 ${round1(insTotal)}U</div>`;
  if (vals.length > 1) html += `<div class="badge-more">+${vals.length - 1} ${vals.some(z => z.doseOnly) ? 'سجل' : 'قياس'}</div>`;
  html += `</div>`;
  return html;
}

function cellWrap(d, k, unit) {
  const vals = d.slots[k];
  if (!vals || !vals.length) return `<div class="grid-cell"></div>`;
  return `<div class="grid-cell clickable" tabindex="0" role="button" data-day="${d.key}" data-slot="${k}" title="اضغط لعرض التفاصيل">${cellHTML(vals, unit, k)}</div>`;
}

async function fetchDayNotes(fromISO, toISO) {
  const out = {};
  try {
    const sn = await getDoc(childRef);
    const all = (sn.exists() && sn.data().dayNotes) || {};
    Object.keys(all).forEach(k => { if (k >= fromISO && k <= toISO && all[k]) out[k] = all[k]; });
  } catch (e) { console.warn('dayNotes read failed', e); }
  return out;
}

async function renderReport() {
  showLoader(true);
  const unit = unitSel.value, from = fromDate.value, to = toDate.value;
  const [data, basalMap, dayNotes] = await Promise.all([
    fetchRange(from, to),
    fetchBasalLogs(from, to),
    fetchDayNotes(from, to)
  ]);
  const days = groupByDaySlot(data, basalMap);
  for (const nk of Object.keys(dayNotes)) {
    let dd = days.find(z => z.key === nk);
    if (!dd) {
      dd = { key: nk, date: new Date(nk + 'T00:00:00'), slots: {}, dailyCarbs: 0, dailyInsulin: 0, dailyBolus: 0, dailyBasal: (basalMap[nk] != null ? basalMap[nk] : (childProto?.insulin?.basalDose || 0)), basalConfirmed: basalMap[nk] != null, dailyTDD: 0, basalRatio: 0, bolusRatio: 0 };
      if (dd.basalConfirmed) { dd.dailyTDD = round1(dd.dailyBasal); dd.basalRatio = 100; }
      days.push(dd);
    }
    dd.note = dayNotes[nk];
  }
  days.sort((a, b) => a.date - b.date);
  reportDays = days;
  const body = $('reportGrid');
  body.innerHTML = '';

  if (!days.length) {
    $('emptyGrid').classList.remove('hidden');
    updateStats([], []);
    drawPie({ TIR: 0, TBR: 0, TAR: 0 });
    drawModalDayProfile([], unit);
    buildAI([], unit, []);
    try { renderTheoryVsActual($('tvaBox'), { data: [], days: [], proto: childProto, unit, todayISO: isoLocal(new Date()) }); } catch (e) { console.warn('tva', e); }
    try { renderDailyComparison($('dailyBox'), { data: [], days: [], proto: childProto, unit, todayISO: isoLocal(new Date()) }); } catch (e) { console.warn('daily', e); }
    showLoader(false);
    return;
  }

  $('emptyGrid').classList.add('hidden');
  for (const d of days) {
    const row = document.createElement('div');
    row.className = 'grid-row';
    const totalCell = `
      <div class="cell-data uc157e3ce">
        ${d.dailyCarbs > 0 ? `<div class="badge-carb" title="إجمالي النشويات">${round1(d.dailyCarbs)}g</div>` : ''}
        ${(d.basalConfirmed || d.dailyBolus > 0) ? `
          <div class="badge-tresiba" title="ترسيبا (قاعدي)">${d.basalConfirmed ? `${round1(d.dailyBasal)}U` : '—'}</div>
          ${d.dailyBolus > 0 ? `<div class="badge-novo" title="نوفو (سريع) المسجّل">${round1(d.dailyBolus)}U</div>` : ''}
          ${d.basalConfirmed ? `<div class="badge-tdd" title="إجمالي الأنسولين: ترسيبا ${round1(d.dailyBasal)}U + نوفو ${round1(d.dailyBolus)}U">⚡ ${round1(d.dailyTDD)}U</div>` : `<div class="badge-incomplete" title="مجموع المسجل فقط، لا جرعة ترسيبا مسجلة لهذا اليوم">⚡ ${round1(d.dailyBolus)}U*</div>`}
        ` : ''}
        ${d.dailyCarbs === 0 && !d.basalConfirmed && d.dailyBolus === 0 ? '<span class="muted">—</span>' : ''}
        ${(() => { if (d.key === isoLocal(new Date())) return ''; const hi = childProto?.limits?.high; const him = hi == null ? null : (childProto.unit === 'mg/dL' ? hi / MGDL_PER_MMOL : hi); const m = dayCompleteness(d, him); const red = m.primary.length ? `<div class="badge-incomplete ua0e021e2" title="ناقص: ${esc(m.primary.join('، '))}">🔴 تسجيل اليوم ناقص (خارج المقارنة)<br><span class="u9aa76ee8">${esc(m.primary.join('، '))}</span></div>` : ''; const grey = m.secondary.length ? `<div class="uaa516c60" title="تنبيه فقط">⚠️ ${esc(m.secondary.join('، '))}</div>` : ''; return red + grey; })()}
      </div>`;

    row.innerHTML = `
      <div class="grid-cell u93c9df6c">${formatDate(d.date)}</div>
      <div class="grid-cell col-total">${totalCell}</div>
      ` +
      ['NIGHT_AM','FASTING','PRE_BREAKFAST','POST_BREAKFAST','PRE_LUNCH','POST_LUNCH','PRE_DINNER','POST_DINNER','SNACK','BEDTIME','DURING_SLEEP']
      .map(k => cellWrap(d, k, unit)).join('');
    body.appendChild(row);
    if (d.note) {
      const nr = document.createElement('div');
      nr.className = 'day-note';
      nr.textContent = '📝 ملاحظة اليوم: ' + d.note;
      body.appendChild(nr);
    }
  }

  updateStats(data, days);
  const parts = calcParts(data, unit);
  drawPie(parts);
  drawModalDayProfile(data, unit);
  buildAI(data, unit, days);
  try { renderTheoryVsActual($('tvaBox'), { data, days, proto: childProto, unit, todayISO: isoLocal(new Date()) }); } catch (e) { console.warn('tva', e); }
  try { renderDailyComparison($('dailyBox'), { data, days, proto: childProto, unit, todayISO: isoLocal(new Date()) }); } catch (e) { console.warn('daily', e); }
  showLoader(false);
}

// لا يوجد حقل زمن تشغيل/تغطية للحساس، فلا يمكن التحقق من بيانات مستمرة. علامة المصدر وحدها لا تكفي.
function coverageVerified(list) { return false; }

function updateDataSummary(validList) {
  const n = validList.length;
  const dayKeys = new Set(validList.map(x => x.date));
  let range = '—';
  try {
    const a = new Date(fromDate.value + 'T00:00:00'), b = new Date(toDate.value + 'T00:00:00');
    range = String(Math.round((b - a) / 86400000) + 1);
  } catch (e) {}
  setText($('dsReadings'), String(n));
  setText($('dsDays'), String(dayKeys.size));
  setText($('dsRange'), range);
  let last = '—';
  if (n) {
    const lastDate = [...dayKeys].sort().pop();
    last = formatDate(new Date(lastDate + 'T00:00:00'));
  }
  setText($('dsLast'), last);
}

function updateStats(list, days = []) {
  const validList = list.filter(x => x.val !== null && Number.isFinite(+x.val));
  updateDataSummary(validList);
  const spotOnly = !coverageVerified(validList);
  const unit = unitSel.value, L = limitsInUnit(unit);
  if (!validList.length) {
    setText($('statTIR'), '0%');
    setText($('statLow'), '0%');
    setText($('statLowL1'), '0%');
    setText($('statCritLow'), '0%');
    setText($('statHigh'), '0%');
    setText($('statHighL1'), '0%');
    setText($('statCritHigh'), '0%');
    setText($('statGMI'), '—');
    setText($('statCV'), '—');
    setText($('statSD'), '—');
    setText($('statAvg'), '—');
    setText($('statCount'), '0');
    setText($('statTDDPerKg'), '—');
    setText($('statAvgTDD'), '—');
    setText($('statBasalBolusRatio'), '—');
    setText($('statChildWeight'), '—');
    return;
  }

  const n = validList.length;
  const critLows = validList.filter(x => x.val < L.critLow).length;
  const mildLows = validList.filter(x => x.val >= L.critLow && x.val < L.low).length;
  const totalLows = critLows + mildLows;
  const inRange = validList.filter(x => x.val >= L.low && x.val <= L.high).length;
  const mildHighs = validList.filter(x => x.val > L.high && x.val <= L.critHigh).length;
  const critHighs = validList.filter(x => x.val > L.critHigh).length;
  const totalHighs = mildHighs + critHighs;

  const tirPct = Math.round((inRange / n) * 100);
  const tbrPct = Math.round((totalLows / n) * 100);
  const tbrL1Pct = round1((mildLows / n) * 100);
  const tbrL2Pct = round1((critLows / n) * 100);
  const tarPct = Math.round((totalHighs / n) * 100);
  const tarL1Pct = round1((mildHighs / n) * 100);
  const tarL2Pct = round1((critHighs / n) * 100);

  const mean = validList.reduce((a, x) => a + x.val, 0) / n;
  const sd = Math.sqrt(validList.reduce((a, x) => a + Math.pow(x.val - mean, 2), 0) / n);
  const cv = mean > 0 ? (sd / mean) * 100 : 0;

  const meanMgdl = unit === 'mmol/L' ? mmol2mgdl(mean) : mean;
  const gmi = 3.31 + (0.02392 * meanMgdl);

  setText($('statTIR'), `${tirPct}%`);
  const tirBadge = $('statTIRBadge');
  if (tirBadge) {
    tirBadge.className = `target-badge ${tirPct >= 70 ? 'ok' : (tirPct >= 50 ? 'warn' : 'bad')}`;
    tirBadge.textContent = `الهدف: > 70% (${tirPct >= 70 ? 'متحقق ✅' : 'يحتاج تحسين ⚠️'})`;
  }

  setText($('statLow'), `${tbrPct}%`);
  setText($('statLowL1'), `${tbrL1Pct}%`);
  setText($('statCritLow'), `${tbrL2Pct}%`);
  const tbrBadge = $('statTBRBadge');
  if (tbrBadge) {
    tbrBadge.className = `target-badge ${tbrPct < 4 ? 'ok' : (tbrPct <= 9 ? 'warn' : 'bad')}`;
    tbrBadge.textContent = `الهدف: < 4% (${tbrPct < 4 ? 'آمن 🟢' : 'انتبه ⚠️'})`;
  }

  setText($('statHigh'), `${tarPct}%`);
  setText($('statHighL1'), `${tarL1Pct}%`);
  setText($('statCritHigh'), `${tarL2Pct}%`);
  const tarBadge = $('statTARBadge');
  if (tarBadge) {
    tarBadge.className = `target-badge ${tarPct < 25 ? 'ok' : (tarPct <= 35 ? 'warn' : 'bad')}`;
    tarBadge.textContent = `الهدف: < 25% (${tarPct < 25 ? 'ممتاز 🟢' : 'مرتفع ⚠️'})`;
  }

  setText($('statGMI'), `${gmi.toFixed(1)}%`);
  setText($('statCV'), `${round1(cv)}%`);
  const cvBadge = $('statCVBadge');
  if (cvBadge) {
    cvBadge.className = `target-badge ${cv <= 36 ? 'ok' : 'warn'}`;
    cvBadge.textContent = `الهدف: ≤ 36% (${cv <= 36 ? 'مستقر 🟢' : 'تذبذب عالي ⚠️'})`;
  }

  if (spotOnly) {
    ['statTIRBadge', 'statTBRBadge', 'statTARBadge', 'statCVBadge'].forEach(id => {
      const b = $(id);
      if (b) { b.className = 'target-badge info'; b.textContent = 'غير قابل للتقييم'; }
    });
    setText($('statGMI'), 'غير قابل للتقدير');
    const gb = $('gmiBadge');
    if (gb) gb.textContent = 'غير قابل للتقدير';
  }

  setText($('statSD'), `${round1(sd)} ${unit}`);
  setText($('statAvg'), `${round1(mean)} ${unit}`);
  setText($('statCount'), String(n));

  const weight = childProto?.weightKg || null;
  setText($('statChildWeight'), weight ? `${weight}` : '—');

  const daysList = (days && days.length) ? days : (reportDays || []);
  const activeDays = daysList.filter(d => d.basalConfirmed && d.dailyTDD > 0);
  if (activeDays.length > 0) {
    const sumTDD = activeDays.reduce((acc, d) => acc + (d.dailyTDD || 0), 0);
    const sumBasal = activeDays.reduce((acc, d) => acc + (d.dailyBasal || 0), 0);
    const avgTDD = sumTDD / activeDays.length;
    const avgBasal = sumBasal / activeDays.length;
    const basalRatio = avgTDD > 0 ? Math.round((avgBasal / avgTDD) * 100) : 0;
    const bolusRatio = avgTDD > 0 ? (100 - basalRatio) : 0;

    setText($('statAvgTDD'), `${round1(avgTDD)}`);
    setText($('statBasalBolusRatio'), `${basalRatio}% / ${bolusRatio}%`);

    if (weight && weight > 0) {
      const tddPerKg = (avgTDD / weight).toFixed(2);
      setText($('statTDDPerKg'), `${tddPerKg}`);
      const tddBadge = $('statTDDBadge');
      if (tddBadge) {
        if (tddPerKg >= 0.5 && tddPerKg <= 1.0) {
          tddBadge.className = 'target-badge ok';
          tddBadge.textContent = '0.6 - 1.0 (طبيعي ✅)';
        } else if (tddPerKg > 1.0 && tddPerKg <= 1.5) {
          tddBadge.className = 'target-badge warn';
          tddBadge.textContent = '1.0 - 1.5 (بلوغ / مقاومة ℹ️)';
        } else if (tddPerKg > 1.5) {
          tddBadge.className = 'target-badge bad';
          tddBadge.textContent = '> 1.5 (مرتفع جداً ⚠️)';
        } else {
          tddBadge.className = 'target-badge info';
          tddBadge.textContent = '< 0.5 (شهر عسل 🍯)';
        }
      }
    } else {
      setText($('statTDDPerKg'), '—');
      const tddBadge = $('statTDDBadge');
      if (tddBadge) {
        tddBadge.className = 'target-badge info';
        tddBadge.textContent = 'سجل وزن الطفل';
      }
    }
  } else {
    setText($('statAvgTDD'), '—');
    setText($('statBasalBolusRatio'), '—');
    setText($('statTDDPerKg'), '—');
  }
}

// الأقسام المنقولة (رسوم، مقارنة، تصدير، تفاصيل) تأخذ ما تحتاجه من هنا (قراءة فقط)
const sharedDeps = {
  get unitSel() { return unitSel; }, get fromDate() { return fromDate; }, get toDate() { return toDate; },
  get cmpElems() { return cmpElems; }, get aiTable() { return aiTable; }, get child() { return child; },
  get childId() { return childId; }, get parentIdForQuery() { return parentIdForQuery; }, get reportDays() { return reportDays; },
  showLoader, fetchRange, toast, limitsInUnit, classFor, formatDate, formatDecHour, SLOT_LABEL
};
setupReportsCharts(sharedDeps);
setupReportsCompare(sharedDeps);
setupReportsExport(sharedDeps);
setupReportsDetail(sharedDeps);
