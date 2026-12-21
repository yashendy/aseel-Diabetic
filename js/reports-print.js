// js/reports-print.js
import { auth, db } from './firebase-config.js';
import { collection, doc, getDoc, getDocs, query, where, orderBy } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import { MGDL_PER_MMOL, STANDARD_LIMITS, getProtocol, normalizeUnit, classifyGlucose, glucoseMgdl } from './child-protocol.js';
import { renderTheoryVsActual, renderDailyComparison, dayCompleteness, adaptRawDocs, daysFromRows, docInsulin } from './theory-vs-actual.js?v=3';

// حقن التنسيق المعتمد لمنصة أسيل تلقائياً داخل الصفحة لضمان ظهوره دائماً بدون مشاكل مسارات أو كاش
(function injectPrintStyles() {
  if (document.getElementById('aseelPrintStyles')) return;
  const style = document.createElement('style');
  style.id = 'aseelPrintStyles';
  style.textContent = `
    @import url('https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap');
    :root {
      --brand-dark: #1e3a8a;
      --brand-primary: #2563eb;
      --brand-light: #eff6ff;
      --brand-border: #bfdbfe;
      --text-main: #0f172a;
      --text-muted: #475569;
      --border: #cbd5e1;
      --bg-alt: #f8fafc;
      --ok-bg: #dcfce7; --ok-text: #166534; --ok-border: #86efac;
      --mild-bg: #fef3c7; --mild-text: #92400e; --mild-border: #fcd34d;
      --sev-bg: #dbeafe; --sev-text: #1e40af; --sev-border: #93c5fd;
      --crit-bg: #fee2e2; --crit-text: #991b1b; --crit-border: #fca5a5;
    }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    @page { size: A4 landscape; margin: 8mm; }
    body { margin: 0; font-family: 'Cairo', system-ui, -apple-system, sans-serif; color: var(--text-main); background: #e2e8f0; direction: rtl; }

    /* شريط الأدوات العلوي للشاشة */
    .screen-toolbar { position: sticky; top: 0; z-index: 50; background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%); color: #fff; padding: 12px 24px; display: flex; justify-content: space-between; align-items: center; box-shadow: 0 4px 15px rgba(15, 23, 42, 0.25); }
    .st-right { display: flex; align-items: center; gap: 12px; font-size: 15px; }
    .st-badge { background: rgba(255, 255, 255, 0.15); border: 1px solid rgba(255, 255, 255, 0.25); padding: 3px 12px; border-radius: 999px; font-size: 12.5px; font-weight: 600; color: #e0f2fe; }
    .st-actions { display: flex; gap: 10px; }
    .st-btn { font-family: inherit; font-size: 13px; font-weight: 700; padding: 7px 16px; border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.25); background: rgba(255, 255, 255, 0.1); color: #fff; cursor: pointer; }
    .st-btn.primary { background: #10b981; border-color: #059669; color: #fff; }

    /* صفحات التقرير A4 */
    #printContainer { max-width: 285mm; margin: 18px auto; display: flex; flex-direction: column; gap: 20px; }
    .print-page { background: #ffffff; width: 100%; min-height: 192mm; padding: 8mm 10mm; border-radius: 12px; box-shadow: 0 6px 24px rgba(15, 23, 42, 0.12); position: relative; display: flex; flex-direction: column; justify-content: space-between; page-break-after: always; break-after: page; }
    .print-page:last-child { page-break-after: auto; break-after: auto; }

    /* الهيدر */
    .header { display: flex; justify-content: space-between; align-items: center; gap: 12px; background: linear-gradient(90deg, #eff6ff 0%, #f8fafc 60%, #eff6ff 100%); border: 1.5px solid var(--brand-border); border-right: 6px solid var(--brand-primary); border-radius: 10px; padding: 9px 14px; margin-bottom: 10px; }
    .header-right h2 { margin: 0 0 3px 0; color: var(--brand-dark); font-size: 16px; font-weight: 800; }
    .header-right .muted { font-size: 11px; color: var(--text-muted); }
    .header-left { text-align: right; font-size: 11px; line-height: 1.65; background: #ffffff; padding: 6px 12px; border-radius: 8px; border: 1px solid #e2e8f0; color: var(--text-main); }
    .header-left b { color: var(--brand-dark); }

    /* الجدول الأسبوعي */
    .grid-wrap { border: 1.5px solid #94a3b8; border-radius: 10px; overflow: hidden; background: #fff; }
    .grid-head, .grid-row { display: grid; grid-template-columns: 92px 86px repeat(11, 1fr); font-size: 11px; }
    .grid-head { background: linear-gradient(180deg, #1e3a8a 0%, #1d4ed8 100%); color: #ffffff; font-weight: 700; border-bottom: 1.5px solid #1e3a8a; }
    .grid-head > div { padding: 7px 3px; border-inline-start: 1px solid rgba(255, 255, 255, 0.18); text-align: center; font-size: 10.5px; display: flex; align-items: center; justify-content: center; }
    .grid-head > div:first-child, .grid-row > .cell:first-child { border-inline-start: none; }
    .grid-row { border-bottom: 1px solid var(--border); min-height: 47px; }
    .grid-row:last-child { border-bottom: none; }
    .grid-row:nth-child(even) { background: var(--bg-alt); }
    .cell { padding: 4px 3px; border-inline-start: 1px solid var(--border); text-align: center; display: flex; flex-direction: column; align-items: center; justify-content: center; }
    .grid-row > .cell:first-child { background: #f1f5f9; font-size: 11px; line-height: 1.25; }
    .grid-row > .cell:first-child b { color: var(--brand-dark); font-size: 11px; direction: ltr; }

    /* خلايا القراءات */
    .v-cell { gap: 2px; padding: 3px; }
    .val { font-weight: 800; font-size: 12.5px; padding: 1px 6px; border-radius: 6px; width: 92%; line-height: 1.3; border: 1px solid transparent; }
    .val.ok { background: var(--ok-bg); color: var(--ok-text); border-color: var(--ok-border); }
    .val.mild { background: var(--mild-bg); color: var(--mild-text); border-color: var(--mild-border); }
    .val.sev { background: var(--sev-bg); color: var(--sev-text); border-color: var(--sev-border); }
    .val.crit { background: var(--crit-bg); color: var(--crit-text); border-color: var(--crit-border); }
    .c-badge { font-size: 9.5px; font-weight: 700; color: #6d28d9; background: #f3e8ff; padding: 0 5px; border-radius: 4px; }
    .i-badge { font-size: 9.5px; font-weight: 800; color: #b91c1c; background: #fee2e2; padding: 0 5px; border-radius: 4px; }

    /* السجل اليدوي الفارغ + الشريط التوضيحي */
    .blank-guide { width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: space-between; padding: 2px 6px; }
    .blank-line { border-bottom: 1px dashed #94a3b8; height: 17px; width: 100%; }
    .blank-sub { display: flex; justify-content: space-between; width: 100%; padding-top: 3px; font-size: 9.5px; font-weight: 700; color: #64748b; }
    .print-legend { margin-top: 8px; padding: 6px 12px; background: #f8fafc; border: 1px solid #cbd5e1; border-right: 4px solid var(--brand-primary); border-radius: 8px; font-size: 10px; line-height: 1.6; color: #334155; display: flex; flex-direction: column; gap: 3px; }
    .print-legend-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .print-legend b { color: var(--brand-dark); }

    /* صفحة الملخص السريري AGP */
    .agp-metrics-table { width: 100%; border-collapse: collapse; margin-bottom: 10px; font-size: 11px; border: 1.5px solid #94a3b8; border-radius: 8px; overflow: hidden; }
    .agp-metrics-table th, .agp-metrics-table td { border: 1px solid #cbd5e1; padding: 4.5px 8px; text-align: center; }
    .agp-metrics-table td:first-child { text-align: right; background: #f8fafc; }
    .agp-metrics-table th { background: linear-gradient(180deg, #1e3a8a 0%, #1d4ed8 100%); color: #ffffff; font-weight: 700; }
    .agp-metrics-table .highlight-green { background: var(--ok-bg); color: var(--ok-text); font-weight: 800; }
    .agp-metrics-table .highlight-red { background: var(--crit-bg); color: var(--crit-text); font-weight: 800; }
    .agp-metrics-table .highlight-amber { background: var(--mild-bg); color: var(--mild-text); font-weight: 800; }
    .agp-metrics-table .highlight-blue { background: var(--brand-light); color: var(--brand-dark); font-weight: 800; }

    .summary-grid-layout { display: grid; grid-template-columns: 240px 1fr; gap: 12px; align-items: stretch; margin-bottom: 8px; }
    .chart-card { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px; display: flex; flex-direction: column; align-items: center; justify-content: space-between; text-align: center; }
    .range-pills { width: 100%; display: flex; flex-direction: column; gap: 4px; margin-top: 6px; }
    .rp-item { display: flex; justify-content: space-between; align-items: center; padding: 3px 8px; border-radius: 6px; font-size: 10.5px; font-weight: 700; }
    .rp-item.ok { background: var(--ok-bg); color: var(--ok-text); border: 1px solid var(--ok-border); }
    .rp-item.high { background: var(--mild-bg); color: var(--mild-text); border: 1px solid var(--mild-border); }
    .rp-item.low { background: var(--crit-bg); color: var(--crit-text); border: 1px solid var(--crit-border); }

    .ai-box { background: #ffffff; padding: 10px 12px; border-radius: 10px; border: 1.5px solid var(--brand-border); display: flex; flex-direction: column; justify-content: space-between; }
    .ai-smart-report-content { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .ai-pattern-row { padding: 6px 9px; border-radius: 8px; border: 1px solid #e2e8f0; border-right-width: 4px; background: #f8fafc; }
    .ai-pattern-row.crit { background: #fff1f2; border-color: #fecdd3; border-right-color: #dc2626; }
    .ai-pattern-row.warn { background: #fffbeb; border-color: #fde68a; border-right-color: #d97706; }
    .ai-pattern-row.good { background: #f0fdf4; border-color: #bbf7d0; border-right-color: #16a34a; }

    .doctor-sign-row { display: flex; justify-content: space-between; align-items: flex-start; margin-top: 8px; padding: 8px 12px; background: #f8fafc; border: 1px dashed #94a3b8; border-radius: 8px; font-size: 11px; page-break-inside: avoid; }
    .footer { width: 100%; font-size: 9.5px; font-weight: 600; color: #64748b; text-align: center; padding-top: 5px; border-top: 1px solid #e2e8f0; margin-top: 6px; }
    .print-loader { position: fixed; inset: 0; background: rgba(255, 255, 255, 0.95); display: flex; flex-direction: column; align-items: center; justify-content: center; z-index: 100; font-weight: 700; color: var(--brand-dark); }
    .spinner { width: 34px; height: 34px; border: 3.5px solid #dbeafe; border-top: 3.5px solid var(--brand-primary); border-radius: 50%; animation: spin 0.9s linear infinite; margin-bottom: 10px; }
    @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }

    /* صفحة التحليلات النهائية: تنسيق مضغوط ليتسع في صفحة A4 أفقية واحدة */
    .final-page .header { padding: 4px 10px; margin-bottom: 4px; }
    .final-page .header h2 { font-size: 13.5px; margin: 0 0 1px 0; }
    .final-page .header .muted { font-size: 9.5px; line-height: 1.35; }
    .final-page .header-left { font-size: 10px; line-height: 1.4; }
    .final-page .agp-metrics-table { margin-bottom: 5px; font-size: 9.5px; }
    .final-page .agp-metrics-table th, .final-page .agp-metrics-table td { padding: 2px 6px; line-height: 1.3; }
    .final-page .summary-grid-layout { grid-template-columns: 150px 1fr 1.05fr; gap: 6px; margin-bottom: 0; }
    .final-page .chart-card { padding: 5px 7px; }
    .final-page .range-pills { gap: 2px; margin-top: 3px; }
    .final-page .rp-item { padding: 1px 5px; font-size: 9px; }
    .final-page .ai-box { padding: 5px 8px; justify-content: flex-start; }
    .final-page .ai-box h3 { font-size: 11.5px !important; margin: 0 0 4px 0 !important; padding-bottom: 3px !important; }
    .final-page .ai-smart-report-content { gap: 4px; font-size: 10px; }
    .final-page .ai-pattern-row { padding: 4px 7px; font-size: 10px; line-height: 1.5; }
    .final-page .ai-pattern-row b { font-size: 10.5px !important; }
    .final-page .doctor-sign-row { margin-top: 5px; padding: 4px 10px; font-size: 10px; line-height: 1.3; }
    .final-page .doctor-sign-row div { line-height: 1.3; }
    .final-page .footer { margin-top: 3px; padding-top: 3px; }
    .print-page #tvaPrintBox > div, .print-page #dailyPrintBox > div { padding: 6px 10px !important; margin: 0 0 6px 0 !important; box-shadow: none !important; border: 1px solid #e2e8f0 !important; border-radius: 8px !important; }
    .print-page #tvaPrintBox div, .print-page #dailyPrintBox div { font-size: 10.5px !important; }
    .print-page #tvaPrintBox table th, .print-page #tvaPrintBox table td, .print-page #dailyPrintBox table th, .print-page #dailyPrintBox table td { padding: 2px 4px !important; font-size: 10px !important; }
    .print-page #tvaPrintBox h3, .print-page #dailyPrintBox h3 { font-size: 12px !important; margin: 0 0 3px 0 !important; }
    .print-page #tvaPrintBox h4, .print-page #dailyPrintBox h4 { font-size: 11px !important; margin: 6px 0 3px !important; }
    .print-page #tvaPrintBox ul, .print-page #dailyPrintBox ul { line-height: 1.5 !important; }
    .cmp-card { align-items: stretch !important; justify-content: flex-start !important; text-align: right !important; }
    .cmp-sub { font-size: 8.5px; color: #64748b; margin-bottom: 2px; }
    .cmp-mini { width: 100%; border-collapse: collapse; font-size: 9.5px; }
    .cmp-mini th, .cmp-mini td { border: 1px solid #cbd5e1; padding: 1.5px 4px; text-align: center; }
    .cmp-mini td:first-child { text-align: right; }
    .cmp-mini th { background: #e0e7ff; color: #1e3a8a; }

    /* صفحة الغلاف: بطاقة تعريف الطفل */
    .cover-title { text-align: center; margin: 0 0 6px 0; }
    .chart-card { break-inside: avoid; page-break-inside: avoid; }
    .cover-title h1 { margin: 0; font-size: 21px; font-weight: 800; color: var(--brand-dark); }
    .cover-title .sub { font-size: 12.5px; color: var(--text-muted); margin-top: 3px; }
    .cover-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .cover-card { border: 1.5px solid var(--brand-border); border-radius: 10px; padding: 5px 12px 3px; background: #ffffff; }
    .cover-card h3 { margin: 0 0 4px 0; font-size: 13.5px; font-weight: 800; color: var(--brand-dark); border-bottom: 2px solid var(--brand-light); padding-bottom: 3px; }
    .cover-row { display: flex; justify-content: space-between; gap: 12px; padding: 1.5px 0; border-bottom: 1px dashed #e2e8f0; font-size: 11.5px; }
    .cover-row:last-child { border-bottom: none; }
    .cover-row span { color: var(--text-muted); }
    .cover-row b { text-align: left; color: var(--text-main); }
    .cover-note { margin-top: 6px; padding: 4px 10px; background: #f8fafc; border: 1px solid #cbd5e1; border-right: 4px solid var(--brand-primary); border-radius: 8px; font-size: 10.5px; line-height: 1.7; color: var(--text-muted); }

    @media print {
      body { background: #ffffff !important; }
      .no-print, .screen-toolbar, .print-loader { display: none !important; }
      #printContainer { max-width: none; margin: 0; gap: 0; }
      .print-page { box-shadow: none; border-radius: 0; padding: 2mm 4mm; min-height: 190mm; }
    }
  `;
  document.head.appendChild(style);
})();

const params = new URLSearchParams(location.search);
const childId = params.get('child') || localStorage.getItem('selectedChildId') || localStorage.getItem('lastChildId');
const parentIdParam = params.get('parentId');
const fromDateParam = params.get('from');
const toDateParam = params.get('to');
const isBlank = params.get('blank') === '1';
const urlUnit = params.get('unit');

function clockOf(x){ const t = x && x.time; if (t && /^\d{1,2}:\d{2}/.test(t)) return t.slice(0,5).padStart(5,'0'); const w = x && x.when && x.when.toDate ? x.when.toDate() : (x && x.when ? new Date(x.when) : null); return (w && !isNaN(w)) ? String(w.getHours()).padStart(2,'0') + ':' + String(w.getMinutes()).padStart(2,'0') : ''; }
function isNightAM(x){ const k = x && (x.slotKey || x.slot); if (k !== 'BEDTIME' && k !== 'DURING_SLEEP') return false; const c = clockOf(x); return !!c && parseInt(c, 10) < 6; }
const SLOT_KEYS = ['NIGHT_AM','FASTING','PRE_BREAKFAST','POST_BREAKFAST','PRE_LUNCH','POST_LUNCH','PRE_DINNER','POST_DINNER','SNACK','BEDTIME','DURING_SLEEP'];
const SLOT_LABELS = ['بعد منتصف الليل','صائم/استيقاظ','ق.الفطار','ب.الفطار','ق.الغداء','ب.الغداء','ق.العشاء','ب.العشاء','سناك','ق.النوم','أثناء النوم'];

const mgdl2mmol = v => v / MGDL_PER_MMOL;
const mmol2mgdl = v => v * MGDL_PER_MMOL;
const round1 = n => Math.round((+n || 0) * 10) / 10;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

function localDateISO(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function calcAge(bd) {
  if (!bd) return '—';
  const b = new Date(bd), t = new Date();
  let a = t.getFullYear() - b.getFullYear();
  if (t.getMonth() < b.getMonth() || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate())) a--;
  return Math.max(0, a);
}

let sysLimits = { critLow: 54, low: 70, high: 180, critHigh: 250 };
let sysUnit = 'mg/dL';
let childProto = null;
let cmpPrev = null;

function limitsInUnit(targetUnit) {
  if (targetUnit === sysUnit) return { ...sysLimits };
  if (childProto && !childProto.limitsCustom && STANDARD_LIMITS[targetUnit]) {
    const std = STANDARD_LIMITS[targetUnit];
    return {
      critLow: std.critical_low,
      low: std.low,
      high: std.high,
      critHigh: std.critical_high
    };
  }
  if (targetUnit === 'mmol/L' && sysUnit === 'mg/dL') {
    return {
      critLow: round1(mgdl2mmol(sysLimits.critLow)),
      low: round1(mgdl2mmol(sysLimits.low)),
      high: round1(mgdl2mmol(sysLimits.high)),
      critHigh: round1(mgdl2mmol(sysLimits.critHigh))
    };
  }
  if (targetUnit === 'mg/dL' && sysUnit === 'mmol/L') {
    return {
      critLow: Math.round(mmol2mgdl(sysLimits.critLow)),
      low: Math.round(mmol2mgdl(sysLimits.low)),
      high: Math.round(mmol2mgdl(sysLimits.high)),
      critHigh: Math.round(mmol2mgdl(sysLimits.critHigh))
    };
  }
  return { ...sysLimits };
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

onAuthStateChanged(auth, async (user) => {
  if (!user) { location.href = 'index.html'; return; }
  const container = document.getElementById('printContainer');
  const modeLabel = document.getElementById('printModeLabel');
  if (modeLabel) {
    modeLabel.textContent = isBlank ? '📝 سجل فارغ للكتابة اليدوية' : '📊 تقرير مليء بالقياسات + الملخص السريري الذكي';
  }

  try {
    let parentId = parentIdParam || localStorage.getItem('selectedParentId') || user.uid;
    let childRef = doc(db, `parents/${parentId}/children/${childId}`);
    let childSnap = await getDoc(childRef);

    if (!childSnap.exists() && parentId !== user.uid) {
      childRef = doc(db, `parents/${user.uid}/children/${childId}`);
      childSnap = await getDoc(childRef);
      if (childSnap.exists()) parentId = user.uid;
    }

    if (!childSnap.exists()) {
      alert('تعذر العثور على ملف الطفل للطباعة.');
      return;
    }

    const childData = childSnap.data();
    childProto = getProtocol(childData);
    sysUnit = childProto.unit;
    sysLimits = {
      critLow: childProto.limits.critical_low,
      low: childProto.limits.low,
      high: childProto.limits.high,
      critHigh: childProto.limits.critical_high
    };

    const displayUnit = normalizeUnit(urlUnit) || sysUnit;

    const today = new Date();
    const defaultFrom = new Date();
    defaultFrom.setDate(today.getDate() - 6);
    const fromDate = fromDateParam || localDateISO(defaultFrom);
    const toDate = toDateParam || localDateISO(today);

    let data = [];
    const basalMap = {};
    const noteMap = Object.assign({}, (childData && childData.dayNotes) || {});
    const actMap = (childData && childData.dayActivity) || {};

    if (!isBlank) {
      const [measSnap, basalSnap] = await Promise.all([
        getDocs(query(collection(childRef, 'measurements'), where('date', '>=', fromDate), where('date', '<=', toDate), orderBy('date', 'asc'))),
        getDocs(collection(db, `parents/${parentId}/children/${childId}/basalLogs`)).catch(() => null)
      ]);

      measSnap.forEach(d => {
        const x = d.data();
        const mgv = glucoseMgdl(x, sysUnit);
        const v = mgv === null ? NaN : (displayUnit.includes('mmol') ? mgdl2mmol(mgv) : mgv);
        x.displayValue = Number.isFinite(+v) ? round1(+v) : null;
        x.normalizedSlot = x.doseOnly ? (x.reportSlot || x.slotKey || 'OTHER') : ((x.slotKey === 'WAKE' || x.slot === 'WAKE') ? 'FASTING' : (x.slotKey || x.slot || 'OTHER'));
        data.push(x);
      });

      try {
        const dayMs = 86400000;
        const toMs = Date.parse(toDate + 'T00:00:00Z'), fromMs = Date.parse(fromDate + 'T00:00:00Z');
        const pTo = new Date(fromMs - dayMs), pFrom = new Date(pTo.getTime() - (toMs - fromMs));
        const pFromISO = pFrom.toISOString().slice(0, 10), pToISO = pTo.toISOString().slice(0, 10);
        const prevSnap = await getDocs(query(collection(childRef, 'measurements'), where('date', '>=', pFromISO), where('date', '<=', pToISO)));
        const pl = [];
        prevSnap.forEach(d => {
          const x = d.data();
          const mgv = glucoseMgdl(x, sysUnit);
          const v = mgv === null ? NaN : (displayUnit.includes('mmol') ? mgdl2mmol(mgv) : mgv);
          const dv = Number.isFinite(+v) ? round1(+v) : null;
          if (dv !== null) pl.push(dv);
        });
        cmpPrev = { from: pFromISO, to: pToISO, values: pl, ok: true };
      } catch (e) { console.warn('prev period', e); cmpPrev = { ok: false }; }

      if (basalSnap) {
        basalSnap.forEach(d => {
          const dt = d.data();
          const k = dt.date || d.id;
          if (k >= fromDate && k <= toDate && dt.taken !== false) {
            basalMap[k] = Number(dt.dose) || 0;
          }
        });
      }
    }

    const weeks = isBlank ? [buildBlankSevenDays()] : chunkIntoWeeks(fromDate, toDate);
    const allDates = weeks.flat();
    const totalPagesCount = isBlank ? weeks.length : (weeks.length + 4);

    if (!isBlank) container.appendChild(createCoverPage(childData, data, displayUnit, fromDate, toDate, totalPagesCount));

    weeks.forEach((weekDays, index) => {
      const page = createPageStructure(childData, weekDays[0], weekDays[weekDays.length - 1], index + (isBlank ? 1 : 2), totalPagesCount, displayUnit);
      const grid = page.querySelector('.grid-body');

      weekDays.forEach(dateStr => {
        const dayData = data.filter(d => d.date === dateStr);
        grid.appendChild(createDayRow(dateStr, dayData, childData, displayUnit, basalMap));
        if (!isBlank && noteMap[dateStr]) {
          const nr = document.createElement('div');
          nr.style.cssText = 'padding:3px 8px;background:#fffbeb;border-bottom:1px solid #fde68a;color:#78350f;font-size:10px;font-weight:700;line-height:1.3;white-space:pre-wrap;';
          nr.textContent = '📝 ملاحظة ' + dateStr + ': ' + noteMap[dateStr];
          grid.appendChild(nr);
        }
        if (!isBlank && Array.isArray(actMap[dateStr]) && actMap[dateStr].length) {
          const ar = document.createElement('div');
          ar.style.cssText = 'padding:3px 8px;background:#f0f9ff;border-bottom:1px solid #bae6fd;color:#0c4a6e;font-size:10px;font-weight:700;line-height:1.3;';
          const AI = { light: 'خفيف', moderate: 'متوسط', vigorous: 'شديد' };
          ar.textContent = 'نشاط بدني ' + dateStr + ': ' + actMap[dateStr].map(it => `${it.type} ${it.minutes} د (${AI[it.intensity] || '—'})${it.time ? ' ' + it.time : ''}`).join('، ');
          grid.appendChild(ar);
        }
      });

      container.appendChild(page);
    });

    if (!isBlank) {
      const summaryPage = createSummaryPage(childData, data, displayUnit, basalMap, allDates, totalPagesCount, fromDate, toDate);
      container.appendChild(summaryPage);
      renderSummaryPieChart(summaryPage, data, displayUnit);
      renderModalDayPrint(summaryPage, data, displayUnit);
      renderSmartChildReport(summaryPage, data, displayUnit, childData, basalMap, allDates);
      try {
        const tvaPage = document.createElement('div');
        tvaPage.style.padding = '6mm 10mm';
        tvaPage.className = 'print-page';
        tvaPage.innerHTML = '<div id="tvaPrintBox" style="padding:4px 10px;"></div><div class="footer">صفحة ' + (totalPagesCount - 1) + ' من ' + totalPagesCount + ' — ملحق: الهدف مقابل الواقعي واكتمال البيانات (للمقارنة التعليمية فقط) — منصة أسيل لرعاية أطفال السكري</div>';
        container.appendChild(tvaPage);
        const rows = adaptRawDocs(data);
        const tvaDays = daysFromRows(rows, basalMap, allDates).filter(d => d._n > 0 || d.basalConfirmed);
        renderTheoryVsActual(tvaPage.querySelector('#tvaPrintBox'), { data: rows, days: tvaDays, proto: childProto || getProtocol(childData), unit: displayUnit, todayISO: localDateISO(), print: true });
        const dPage = document.createElement('div');
        dPage.className = 'print-page';
        dPage.style.padding = '6mm 10mm';
        dPage.innerHTML = '<div id="dailyPrintBox" style="padding:4px 10px;"></div><div class="footer">صفحة ' + totalPagesCount + ' من ' + totalPagesCount + ' — ملحق: المقارنة اليومية لآخر 7 أيام (للطبيب) — منصة أسيل لرعاية أطفال السكري</div>';
        container.appendChild(dPage);
        renderDailyComparison(dPage.querySelector('#dailyPrintBox'), { data: rows, days: tvaDays, proto: childProto || getProtocol(childData), unit: displayUnit, todayISO: localDateISO(), print: true });
      } catch (e) { console.warn('tva print', e); }
    }

    sanitizeGlyphs(container);
    document.getElementById('appLoader').style.display = 'none';
    setTimeout(() => window.print(), 450);
  } catch (e) {
    console.error('Print error:', e);
    alert('حدث خطأ أثناء تجهيز التقرير للطباعة.');
  }
});

function buildBlankSevenDays() {
  const arr = [];
  const curr = new Date();
  for (let i = 0; i < 7; i++) {
    arr.push(localDateISO(curr));
    curr.setDate(curr.getDate() + 1);
  }
  return arr;
}

function chunkIntoWeeks(start, end) {
  const days = [];
  const curr = new Date(start + 'T00:00:00');
  const last = new Date(end + 'T00:00:00');
  while (curr <= last) {
    days.push(localDateISO(curr));
    curr.setDate(curr.getDate() + 1);
  }
  if (!days.length) days.push(localDateISO(new Date()));
  const chunks = [];
  for (let i = 0; i < days.length; i += 7) {
    chunks.push(days.slice(i, i + 7));
  }
  return chunks;
}

function createPageStructure(child, start, end, pageNum, totalPages, displayUnit) {
  const div = document.createElement('div');
  div.className = 'print-page';
  const p = childProto || getProtocol(child);
  const cf = p.CF ?? '—';
  const crObj = p.CR || {};
  const crStr = (crObj.breakfast || crObj.lunch || crObj.dinner || crObj.snack)
    ? `فطار: ${crObj.breakfast || '-'} / غداء: ${crObj.lunch || '-'} / عشاء: ${crObj.dinner || '-'}${crObj.snack ? ` / سناك: ${crObj.snack}` : ''}`
    : '—';
  const fmtClock = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim()); if (!m) return String(t || '').trim(); const h = +m[1]; const h12 = h % 12 === 0 ? 12 : h % 12; return `${h12}:${m[2]} ${h >= 12 ? 'مساءً' : 'صباحاً'}`; };
  const basalTimeTxt = fmtClock(child.basalTime || child.insulin?.basalTime);
  const basalDose = p.insulin.basalDose != null ? `${p.insulin.basalDose} وحدة${basalTimeTxt ? ' • ' + basalTimeTxt : ''}`.replace(/ /g, '\u00A0') : '—';
  const docName = child.assignedDoctorInfo?.name || '—';
  const childName = child.identity?.name || child.name || '—';
  const dob = child.identity?.dob || child.birthDate;
  const L = limitsInUnit(displayUnit);
  const customChip = (childProto && childProto.limitsCustom)
    ? `<span style="color:#9a3412; font-weight:700;">⚠️ حدود مخصصة لهذا الطفل</span>`
    : `<span style="color:#64748b;">الحدود القياسية المعتمدة (ISPAD/ADA)</span>`;
  // حدود التصنيف تظهر مرة واحدة داخل كتلة الدليل الموجودة (صفحة 1 فقط)
  const thresholdsRow = pageNum === 1 ? `
         <div class="print-legend-row">
           <span>📏 <b>حدود تصنيف السكر لهذا الطفل (${esc(displayUnit)}):</b></span>
           <span>🚨 هبوط حرج: أقل من <b>${L.critLow}</b></span>
           <span>🔵 هبوط: أقل من <b>${L.low}</b></span>
           <span>🟢 طبيعي: <b>${L.low} – ${L.high}</b></span>
           <span>🟠 ارتفاع: أكثر من <b>${L.high}</b></span>
           <span>🔴 ارتفاع حرج: أكثر من <b>${L.critHigh}</b></span>
           ${customChip}
         </div>` : '';

  const legendHtml = isBlank
    ? `<div class="print-legend">
         ${thresholdsRow}
         <div class="print-legend-row">
           <span>📌 <b>دليل التسجيل اليدوي داخل المربعات:</b></span>
           <span><b>الخط العلوي المنقط (........):</b> قراءة السكر (${esc(displayUnit)})</span>
           <span>•</span>
           <span><b>ك:</b> كمية الكارب بالجرام (g)</span>
           <span>•</span>
           <span><b>ج:</b> جرعة الأنسولين السريع بالوحدات (U)</span>
           <span>•</span>
           <span><b>النطاق المستهدف للطفل:</b> ${L.low} – ${L.high} ${esc(displayUnit)}</span>
         </div>
         <div class="print-legend-row">
           <span>📖 <b>شرح رموز الجدول والملف الطبي:</b></span>
           <span><b>ق.</b> = قبل الوجبة</span>
           <span>•</span>
           <span><b>ب.</b> = بعد الوجبة بساعتين</span>
           <span>•</span>
           <span><b>CR (معامل الكارب):</b> جرامات الكارب لكل 1 وحدة أنسولين</span>
           <span>•</span>
           <span><b>معامل التصحيح:</b> مقدار انخفاض السكر (${esc(displayUnit)}) لكل 1 وحدة أنسولين</span>
           <span>•</span>
           <span><b>U:</b> وحدة أنسولين</span>
         </div>
       </div>`
    : `<div class="print-legend">
         ${thresholdsRow}
         <div class="print-legend-row">
           <span>📌 <b>دليل الألوان والرموز:</b></span>
           <span>🟢 <b>أخضر:</b> في النطاق (${L.low}–${L.high} ${esc(displayUnit)})</span>
           <span>🟠 <b>كهرماني:</b> ارتفاع (&gt; ${L.high})</span>
           <span>🔵 <b>أزرق:</b> هبوط (&lt; ${L.low})</span>
           <span>🔴 <b>أحمر:</b> حرج (&lt; ${L.critLow} أو &gt; ${L.critHigh})</span>
           <span>•</span>
           <span>🍔 <b>جرامات الكارب (g)</b></span>
           <span>•</span>
           <span>💉 <b>جرعة الأنسولين السريع (U)</b></span>
           <span>•</span>
           <span>⚡ <b>إجمالي أنسولين اليوم:</b> 🔵 ترسيبا (قاعدي) | 🟠 نوفو (سريع) | ⚡ الإجمالي | — = غير مسجل | * = مجموع المسجل فقط (ترسيبا غير مسجل، الإعداد غير محسوب)</span>
         </div>
         <div class="print-legend-row">
           <span>📖 <b>شرح اختصارات الجدول والملف الطبي:</b></span>
           <span><b>ق.</b> = قبل الوجبة</span>
           <span>•</span>
           <span><b>ب.</b> = بعد الوجبة بساعتين</span>
           <span>•</span>
           <span><b>CR (معامل الكارب):</b> جرامات الكارب لكل 1 وحدة أنسولين</span>
           <span>•</span>
           <span><b>معامل التصحيح:</b> مقدار انخفاض السكر (${esc(displayUnit)}) لكل 1 وحدة أنسولين</span>
           <span>•</span>
           <span><b>U:</b> وحدة أنسولين</span>
         </div>
       </div>`;

  div.innerHTML = `
    <div>
      <header class="header">
        <div class="header-right">
          <h2>منصة أسيل — سجل المتابعة اليومي لسكري الأطفال ${isBlank ? '(سجل يدوي فارغ 📝)' : '(تقرير القياسات والوجبات 📊)'}</h2>
          <div class="muted">الفترة: من <b>${esc(start)}</b> إلى <b>${esc(end)}</b> • الطبيب المتابع: <b>${esc(docName)}</b></div>
        </div>
        <div class="header-left">
          <b>اسم الطفل:</b> ${esc(childName)} (${calcAge(dob)} سنة) | <b>وحدة القياس:</b> ${esc(displayUnit)} | <b>القاعدي:</b> ${esc(basalDose)}<br>
          <b>معامل الكارب (CR):</b> ${esc(crStr)} | <b>معامل التصحيح:</b> ${esc(cf)}
        </div>
      </header>
      <div class="grid-wrap">
        <div class="grid-head">
          <div>التاريخ / اليوم</div>
          <div>إجمالي اليوم</div>
          ${SLOT_LABELS.map(l => `<div>${l}</div>`).join('')}
        </div>
        <div class="grid-body"></div>
      </div>
      ${legendHtml}
    </div>
    <div class="footer">صفحة ${pageNum} من ${totalPages} — تم الإنشاء بواسطة منصة أسيل الطبية لمتابعة سكري الأطفال</div>
  `;
  return div;
}

function createDayRow(dateStr, dayData, child, displayUnit, basalMap = {}) {
  const row = document.createElement('div');
  row.className = 'grid-row';
  const d = new Date(dateStr + 'T00:00:00');
  const dayName = d.toLocaleDateString('ar-EG', { weekday: 'short' });

  let dailyCarbs = 0, dailyBolus = 0;
  dayData.forEach(m => {
    dailyCarbs += Number(m.carbs) || 0;
    dailyBolus += docInsulin(m) || 0;
  });

  const p = childProto || getProtocol(child);
  const defaultBasal = p.insulin.basalDose || 0;
  const basalConfirmed = basalMap[dateStr] != null;
  const dailyBasal = basalConfirmed ? basalMap[dateStr] : 0;
  const dailyTDD = basalConfirmed ? round1(dailyBasal + dailyBolus) : 0;

  let html = `<div class="cell"><b>${esc(dateStr)}</b><small style="color:#475569">${esc(dayName)}</small></div>`;

  if (isBlank) {
    html += `<div class="cell" style="background:#f8fafc; font-size:9.5px; color:#64748b; line-height:1.6;">كارب: .........<br>قاعدي: .........</div>`;
  } else if (dailyCarbs > 0 || dailyTDD > 0 || dailyBolus > 0) {
    html += `<div class="cell" style="background:#f8fafc; font-size:10px; line-height:1.25;">
      ${dailyCarbs > 0 ? `<div style="color:#6d28d9; font-weight:700;">🍔 ${round1(dailyCarbs)}g</div>` : ''}
      ${(basalConfirmed || dailyBolus > 0) ? `
        <div style="color:#1d4ed8; font-weight:700;">🔵 ${basalConfirmed ? `${round1(dailyBasal)}U` : '—'}</div>
        ${dailyBolus > 0 ? `<div style="color:#c2410c; font-weight:700;">🟠 ${round1(dailyBolus)}U</div>` : ''}
        ${basalConfirmed ? `<div style="color:#047857; font-weight:800;">⚡ ${round1(dailyTDD)}U</div>` : `<div style="color:#b45309; font-weight:800;">⚡ ${round1(dailyBolus)}U*</div>`}
      ` : ''}
    </div>`;
  } else {
    html += `<div class="cell" style="background:#f8fafc; color:#cbd5e1;">—</div>`;
  }

  SLOT_KEYS.forEach(key => {
    if (isBlank) {
      html += `<div class="cell">
        <div class="blank-guide">
          <div class="blank-line" title="قراءة السكر"></div>
          <div class="blank-sub">
            <span>ك:</span><span>ج:</span>
          </div>
        </div>
      </div>`;
      return;
    }

    const matches = dayData.filter(item => key === 'NIGHT_AM' ? isNightAM(item) : (item.normalizedSlot === key && !isNightAM(item)));
    matches.sort((a, b) => {
      const tA = a.when?.toDate ? a.when.toDate().getTime() : (a.when ? new Date(a.when).getTime() : 0);
      const tB = b.when?.toDate ? b.when.toDate().getTime() : (b.when ? new Date(b.when).getTime() : 0);
      return tA - tB;
    });

    if (key === 'NIGHT_AM') {
      html += `<div class="cell v-cell">${matches.map(x => { const iv = docInsulin(x); return `${x.displayValue !== null ? `<div class="val ${classFor(x.displayValue, displayUnit)}">${x.displayValue}</div>` : ''}${iv > 0 ? `<span class="i-badge">💉 ${round1(iv)}U</span>` : ''}`; }).join('')}</div>`;
      return;
    }
    const reads = matches.filter(z => !z.doseOnly);
    const m = matches.length ? (reads.length ? reads[reads.length - 1] : matches[matches.length - 1]) : null;
    const extraIns = matches.filter(z => z.doseOnly && z !== m).reduce((s, z) => s + (Number(z.totalDose) || 0), 0);
    const ins = m ? docInsulin(m) + extraIns : 0;
    const carbs = m ? Number(m.carbs || 0) : 0;

    html += `<div class="cell v-cell">
      ${m ? `
        ${m.displayValue !== null ? `<div class="val ${classFor(m.displayValue, displayUnit)}">${m.displayValue}</div>` : ''}
        ${carbs > 0 ? `<span class="c-badge">🍔 ${round1(carbs)}g</span>` : ''}
        ${ins > 0 ? `<span class="i-badge">💉 ${round1(ins)}U</span>` : ''}
      ` : ''}
    </div>`;
  });

  row.innerHTML = html;
  try {
    if (!isBlank && dayData.length && dateStr !== localDateISO()) {
      const pp = childProto || getProtocol(child);
      const hi = pp.limits && pp.limits.high != null ? (pp.unit === 'mg/dL' ? pp.limits.high / MGDL_PER_MMOL : pp.limits.high) : null;
      const rr = adaptRawDocs(dayData);
      const dd = daysFromRows(rr, { [dateStr]: basalMap[dateStr] }, [dateStr])[0];
      const cmp = dayCompleteness(dd, hi);
      const tc = row.children[1];
      if (tc && cmp.primary.length) {
        const w = document.createElement('div');
        w.style.cssText = 'background:#fee2e2;color:#b91c1c;border:1px solid #fca5a5;border-radius:4px;padding:1px 3px;font-size:8.5px;font-weight:800;line-height:1.2;margin-top:2px;';
        w.textContent = 'تسجيل ناقص: ' + cmp.primary.join('، ');
        tc.appendChild(w);
      }
    }
  } catch (e) { console.warn('day completeness', e); }
  return row;
}

// لا يوجد حقل زمن تشغيل/تغطية للحساس، فلا يمكن التحقق من بيانات مستمرة. علامة المصدر وحدها لا تكفي.
function coverageVerified(list) { return false; }

function coverRow(label, value) {
  const v = (value === null || value === undefined || value === '' || value === '—') ? 'غير مسجل' : value;
  return `<div class="cover-row"><span>${esc(label)}</span><b>${esc(v)}</b></div>`;
}

function createCoverPage(child, allData, displayUnit, fromDate, toDate, totalPages) {
  const p = childProto || getProtocol(child);
  const L = limitsInUnit(displayUnit);
  const name = child.identity?.name || child.name || '';
  const gender = child.identity?.gender || child.gender || '';
  const genderStr = gender === 'female' ? 'أنثى' : (gender === 'male' ? 'ذكر' : gender);
  const dob = child.identity?.dob || child.birthDate || '';
  const age = dob ? `${calcAge(dob)} سنة` : '';
  const ec = child.emergencyContact || {};
  const docInfo = child.assignedDoctorInfo || {};
  const docName = docInfo.name || child.assignedDoctorName || '';
  const docPhone = docInfo.phone || child.doctorPhone || '';
  const parentName = ec.name || child.parentName || '';
  const parentPhone = ec.phone || child.parentPhone || '';
  const crObj = p.CR || {};
  const valid = allData.filter(x => typeof x.displayValue === 'number' && !isNaN(x.displayValue));
  const days = new Set(valid.map(x => x.date)).size;
  const today = localDateISO();

  const bmiRaw = child.vitals?.bmi;
  const bmiVal = (bmiRaw === null || bmiRaw === undefined || bmiRaw === '' || isNaN(+bmiRaw))
    ? ((p.weightKg && p.heightCm) ? +(p.weightKg / ((p.heightCm / 100) ** 2)).toFixed(1) : null)
    : +(+bmiRaw).toFixed(1);
  const cr = (k, lbl) => crObj[k] ? `${lbl}: 1 وحدة لكل ${crObj[k]} جم` : null;
  const crLine = [cr('breakfast','فطار'), cr('lunch','غداء'), cr('dinner','عشاء'), cr('snack','سناك')].filter(Boolean).join(' | ');
  const basalName = p.insulin.basal || '';
  const basalVal = (basalName || p.insulin.basalDose != null)
    ? [basalName, p.insulin.basalDose != null ? `${p.insulin.basalDose} وحدة` : '', (() => { const t = child.basalTime || child.insulin?.basalTime; if (!t) return ''; const m = /^(\d{1,2}):(\d{2})$/.exec(String(t).trim()); if (!m) return String(t); const h = +m[1]; return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h >= 12 ? 'مساءً' : 'صباحاً'}`; })()].filter(Boolean).join(' • ') : '';
  const div = document.createElement('div');
  div.className = 'print-page';
  div.innerHTML = `
    <div>
      <div class="cover-title">
        <h1>بطاقة تعريف الطفل</h1>
        <div class="sub">تقرير متابعة السكري • منصة أسيل • الفترة: من <b>${esc(fromDate)}</b> إلى <b>${esc(toDate)}</b></div>
      </div>
      <div class="cover-grid">
        <div class="cover-card">
          <h3>بيانات الطفل</h3>
          ${coverRow('الاسم', name)}
          ${coverRow('العمر', age)}
          ${coverRow('الطبيب المتابع', docName)}
          ${coverRow('وزن مسجل', p.weightKg ? p.weightKg + ' كجم' : '')}
          ${coverRow('الطول', p.heightCm ? p.heightCm + ' سم' : '')}
          ${coverRow('مؤشر كتلة الجسم (BMI)', bmiVal != null ? String(bmiVal) : '')}
          ${coverRow('تاريخ قياس الوزن والطول', child.vitals?.measurementDate || '')}
          ${coverRow('القراءات في التقرير', valid.length ? `${valid.length} قراءة في ${days} يوم` : 'لا توجد قراءات')}
        </div>
        <div class="cover-card">
          <h3>إعدادات العلاج المسجلة في المنصة</h3>
          ${coverRow('الإنسولين القاعدي', basalVal)}
          ${coverRow('الإنسولين السريع', p.insulin.bolus)}
          ${coverRow('معامل الكارب (CR)', crLine)}
          ${coverRow('معامل التصحيح', p.CF != null ? `1 وحدة تخفض ${p.CF} ${displayUnit}` : '')}
          ${coverRow('هدف السكر المسجل / الوحدة', p.target != null ? `${p.target} ${displayUnit}` : `غير مسجل (الوحدة ${displayUnit})`)}
          ${coverRow('حدود تصنيف السكر', `🚨 هبوط حرج أقل من ${L.critLow} | 🔵 هبوط أقل من ${L.low} | 🟢 طبيعي ${L.low}–${L.high} | 🟠 ارتفاع أكثر من ${L.high} | 🔴 ارتفاع حرج أكثر من ${L.critHigh} (${displayUnit})`)}
          ${coverRow('مصدر الحدود', p.limitsCustom ? '⚠️ حدود مخصصة لهذا الطفل' : 'الحدود القياسية المعتمدة (ISPAD/ADA)')}
        </div>
      </div>
      <div class="cover-note">هذه إعدادات مسجلة في المنصة وليست توصية علاجية، والقراءات متفرقة وليست حساساً مستمراً. تعديل الجرعات قرار الطبيب المعالج. بعد الغلاف: كل أسبوع في صفحة، ثم صفحة التحليلات والملخص.</div>
    </div>
    <div class="footer">صفحة 1 من ${totalPages} — بطاقة تعريف الطفل — منصة أسيل لمتابعة سكري الأطفال</div>
  `;
  return div;
}

function createSummaryPage(child, allData, displayUnit, basalMap, allDates, totalPages, fromDate, toDate) {
  const p = childProto || getProtocol(child);
  const defaultBasal = p.insulin.basalDose || 0;
  const childWeight = p.weightKg || null;
  const childName = child.identity?.name || child.name || '—';
  const dob = child.identity?.dob || child.birthDate;

  let totalBasalSum = 0, totalBolusSum = 0, tddDaysCount = 0;
  allDates.forEach(dStr => {
    const dayMatches = allData.filter(d => d.date === dStr);
    let dayBolus = 0;
    dayMatches.forEach(m => { dayBolus += docInsulin(m) || 0; });
    const dayBasal = basalMap[dStr] != null ? basalMap[dStr] : defaultBasal;
    if (basalMap[dStr] != null) {
      totalBasalSum += dayBasal;
      totalBolusSum += dayBolus;
      tddDaysCount++;
    }
  });

  const avgTDD = tddDaysCount > 0 ? round1((totalBasalSum + totalBolusSum) / tddDaysCount) : 0;
  const avgBasal = tddDaysCount > 0 ? round1(totalBasalSum / tddDaysCount) : 0;
  const basalRatio = avgTDD > 0 ? Math.round((avgBasal / avgTDD) * 100) : 0;
  const bolusRatio = avgTDD > 0 ? (100 - basalRatio) : 0;
  const tddPerKg = (childWeight && avgTDD > 0) ? (avgTDD / childWeight).toFixed(2) : null;

  const L = limitsInUnit(displayUnit);
  const valid = allData.filter(x => x.displayValue != null && Number.isFinite(+x.displayValue));
  const totalCount = valid.length;
  const n = totalCount || 1;

  const critLows = valid.filter(x => x.displayValue < L.critLow).length;
  const mildLows = valid.filter(x => x.displayValue >= L.critLow && x.displayValue < L.low).length;
  const totalLows = critLows + mildLows;
  const inRange = valid.filter(x => x.displayValue >= L.low && x.displayValue <= L.high).length;
  const mildHighs = valid.filter(x => x.displayValue > L.high && x.displayValue <= L.critHigh).length;
  const critHighs = valid.filter(x => x.displayValue > L.critHigh).length;
  const totalHighs = mildHighs + critHighs;

  const tirPct = totalCount ? Math.round((inRange / n) * 100) : 0;
  const tbrPct = totalCount ? Math.round((totalLows / n) * 100) : 0;
  const tbrL1Pct = totalCount ? round1((mildLows / n) * 100) : 0;
  const tbrL2Pct = totalCount ? round1((critLows / n) * 100) : 0;
  const tarPct = totalCount ? Math.round((totalHighs / n) * 100) : 0;
  const tarL1Pct = totalCount ? round1((mildHighs / n) * 100) : 0;
  const tarL2Pct = totalCount ? round1((critHighs / n) * 100) : 0;

  const mean = totalCount ? (valid.reduce((a, x) => a + x.displayValue, 0) / n) : 0;
  const sd = totalCount ? Math.sqrt(valid.reduce((a, x) => a + Math.pow(x.displayValue - mean, 2), 0) / n) : 0;
  const cv = mean > 0 ? (sd / mean) * 100 : 0;
  const meanMgdl = displayUnit === 'mmol/L' ? mmol2mgdl(mean) : mean;
  const gmi = totalCount ? (3.31 + (0.02392 * meanMgdl)).toFixed(1) : '—';

  const dataDays = new Set(valid.map(x => x.date)).size;
  const spotOnly = !coverageVerified(valid);
  const NE = 'غير قابل للتقييم كبيانات حساس مستمر';
  const docName = child.assignedDoctorInfo?.name || '';

  const curVals = valid.map(x => +x.displayValue);
  const stat = arr => {
    const k = arr.length;
    if (!k) return null;
    const m = arr.reduce((a, v) => a + v, 0) / k;
    const sdv = Math.sqrt(arr.reduce((a, v) => a + (v - m) * (v - m), 0) / k);
    return {
      n: k, mean: m, sd: sdv,
      tir: Math.round(arr.filter(v => v >= L.low && v <= L.high).length / k * 100),
      tbr: Math.round(arr.filter(v => v < L.low).length / k * 100),
      tar: Math.round(arr.filter(v => v > L.high).length / k * 100)
    };
  };
  const sa = stat(curVals), sb = cmpPrev && cmpPrev.ok ? stat(cmpPrev.values) : null;
  const f1 = (v, pct) => v === null || v === undefined ? '—' : (pct ? Math.round(v) + '%' : round1(v));
  const fd = (a, b, pct) => (a === null || b === null || a === undefined || b === undefined) ? '—' : ((a - b) > 0 ? '+' : '') + (pct ? Math.round(a - b) + '%' : round1(a - b));
  const cmpRow = (lbl, k, pct) => `<tr><td>${lbl}</td><td>${f1(sa ? sa[k] : null, pct)}</td><td>${f1(sb ? sb[k] : null, pct)}</td><td>${fd(sa ? sa[k] : null, sb ? sb[k] : null, pct)}</td></tr>`;
  const cmpHtml = `
        <div class="chart-card cmp-card">
          <h4 style="margin:0 0 2px 0; color:#0f172a; font-size:11.5px;">🔄 مقارنة الفترة الحالية بالسابقة</h4>
          <div class="cmp-sub">الحالية: ${esc(fromDate)} إلى ${esc(toDate)} • السابقة: ${cmpPrev && cmpPrev.ok ? esc(cmpPrev.from) + ' إلى ' + esc(cmpPrev.to) : 'تعذر الجلب'}</div>
          <table class="cmp-mini">
            <thead><tr><th>المؤشر</th><th>الحالية</th><th>السابقة</th><th>الفرق</th></tr></thead>
            <tbody>
              ${cmpRow('قراءات داخل النطاق', 'tir', true)}
              ${cmpRow('قراءات منخفضة', 'tbr', true)}
              ${cmpRow('قراءات مرتفعة', 'tar', true)}
              ${cmpRow('المتوسط (' + esc(displayUnit) + ')', 'mean', false)}
              ${cmpRow('SD الانحراف', 'sd', false)}
              ${cmpRow('عدد القراءات', 'n', false)}
            </tbody>
          </table>
          ${sb ? '' : '<div class="cmp-sub">لا توجد قراءات مسجلة في الفترة السابقة.</div>'}
        </div>`;

  const div = document.createElement('div');
  div.className = 'print-page final-page';
  div.innerHTML = `
    <div>
      <header class="header">
        <div class="header-right">
          <h2>منصة أسيل — الملخص السريري المعياري والتقرير الذكي لحالة الطفل (AGP)</h2>
          <div class="muted">تحليل الفترة من <b>${esc(fromDate)}</b> إلى <b>${esc(toDate)}</b> • وفق معايير (ADA / ISPAD)</div>
          <div class="muted">حجم البيانات: <b>${totalCount}</b> قراءة في <b>${dataDays}</b> يوم. النسب محسوبة من قراءات مسجلة متفرقة، وليست نسبة وقت متصل من حساس مستمر.</div>
        </div>
        <div class="header-left">
          <b>اسم الطفل:</b> ${esc(childName)} (${calcAge(dob)} سنة)<br>
          <b>الوزن:</b> ${childWeight ? childWeight + ' كجم' : '—'}
        </div>
      </header>

      <table class="agp-metrics-table">
        <thead>
          <tr>
            <th>المؤشر السريري</th>
            <th>الهدف القياسي (ADA / ISPAD)</th>
            <th>النتيجة الفعلية للطفل</th>
            <th>التقييم السريري</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><b>القراءات داخل النطاق الطبيعي (${L.low}–${L.high} ${displayUnit})</b></td>
            <td>${spotOnly ? 'هدف الحساس المستمر لا ينطبق' : 'أكثر من 70% (&gt; 70%)'}</td>
            <td class="${spotOnly ? '' : (tirPct >= 70 ? 'highlight-green' : (tirPct >= 50 ? 'highlight-amber' : 'highlight-red'))}"><b>${tirPct}%</b> (${inRange} قراءة)</td>
            <td>${spotOnly ? NE : (tirPct >= 70 ? 'ممتاز، ضمن الهدف الدولي ✅' : 'يحتاج لتحسين ضبط النطاق ⚠️')}</td>
          </tr>
          <tr>
            <td><b>نسبة القراءات المنخفضة (&lt; ${L.low} ${displayUnit})</b></td>
            <td>${spotOnly ? 'هدف الحساس المستمر لا ينطبق' : 'أقل من 4% (&lt; 4%)'}</td>
            <td class="${spotOnly ? '' : (tbrPct < 4 ? 'highlight-green' : 'highlight-red')}"><b>${tbrPct}%</b> (خفيف: ${tbrL1Pct}% | حرج: ${tbrL2Pct}%)</td>
            <td>${spotOnly ? NE : (tbrPct < 4 ? 'آمن وضمن المعدل الطبيعي 🟢' : 'مرتفع، أولوية قصوى لمنع الهبوط 🚨')}</td>
          </tr>
          <tr>
            <td><b>نسبة القراءات المرتفعة (&gt; ${L.high} ${displayUnit})</b></td>
            <td>${spotOnly ? 'هدف الحساس المستمر لا ينطبق' : 'أقل من 25% (&lt; 25%)'}</td>
            <td class="${spotOnly ? '' : (tarPct < 25 ? 'highlight-green' : 'highlight-amber')}"><b>${tarPct}%</b> (مرتفع: ${tarL1Pct}% | حرج: ${tarL2Pct}%)</td>
            <td>${spotOnly ? NE : (tarPct < 25 ? 'ممتاز 🟢' : 'مرتفع، مراجعة معاملات الكارب والتصحيح ⚠️')}</td>
          </tr>
          <tr>
            <td><b>التراكمي التقديري (GMI) ومتوسط السكر</b></td>
            <td>${spotOnly ? '—' : 'GMI أقل من 7.0%'}</td>
            <td class="highlight-blue"><b>${spotOnly ? 'GMI: غير قابل للتقدير من قراءات متفرقة' : 'GMI: ' + gmi + '%'}</b> | المتوسط: <b>${totalCount ? round1(mean) + ' ' + displayUnit : '—'}</b></td>
            <td>إجمالي القراءات المحللة: <b>${totalCount} قراءة</b></td>
          </tr>
          <tr>
            <td><b>معامل التذبذب السكري (CV%) وإجمالي الإنسولين (TDD)</b></td>
            <td>${spotOnly ? 'CV: هدف الحساس لا ينطبق' : 'CV ≤ 36%'} | TDD: 0.6–1.0 U/kg</td>
            <td class="${spotOnly ? '' : (cv <= 36 ? 'highlight-green' : 'highlight-amber')}">
              <b>CV: ${totalCount ? round1(cv) + '%' : '—'}</b> |
              <b>TDD: ${avgTDD > 0 ? avgTDD + ' U/يوم' : '—'}</b> ${tddPerKg ? `(${tddPerKg} U/kg)` : ''}
            </td>
            <td>${avgTDD > 0 ? `توزيع الإنسولين: قاعدي ${basalRatio}% / سريع ${bolusRatio}%` : (spotOnly ? NE : (cv <= 36 ? 'سكر مستقر 🟢' : 'تذبذب مرتفع ⚠️'))}</td>
          </tr>
        </tbody>
      </table>

      <div class="summary-grid-layout">
        <div class="chart-card">
          <h4 style="margin:0 0 3px 0; color:#0f172a; font-size:11.5px;">📊 توزيع القراءات</h4>
          <div style="width:100px; height:100px; position:relative;">
            <canvas class="print-pie-canvas"></canvas>
          </div>
          <div class="range-pills">
            <div class="rp-item ok">
              <span>🟢 قراءات داخل النطاق</span>
              <span>${tirPct}% (${inRange})</span>
            </div>
            <div class="rp-item high">
              <span>🟠 قراءات مرتفعة</span>
              <span>${tarPct}% (${totalHighs})</span>
            </div>
            <div class="rp-item low">
              <span>🔴 قراءات منخفضة</span>
              <span>${tbrPct}% (${totalLows})</span>
            </div>
          </div>
        </div>

        <div class="ai-box">
          <div>
            <h3 style="margin:0 0 8px 0; color:#1e3a8a; font-size:14.5px; border-bottom:1px solid #cbd5e1; padding-bottom:5px;">
              🧠 التقرير الطبي الذكي عن حالة الطفل والأنماط المكتشفة
            </h3>
            <div class="ai-smart-report-content"></div>
          </div>
          ${child.doctor_note ? `
            <div style="background:#eff6ff; border:1px solid #bfdbfe; border-radius:6px; padding:6px 10px; font-size:11.5px; color:#1e3a8a; margin-top:6px;">
              <b>🩺 آخر توجيه مسجل من الطبيب المعالج:</b> ${esc(child.doctor_note)}
            </div>
          ` : ''}
        </div>
${cmpHtml}
      </div>

      <div class="doctor-sign-row">
        <div style="flex:1;">
          <b>توصيات الطبيب المعالج وخطة التعديل بعد مراجعة التقرير:</b>
          <div style="border-bottom: 1px dotted #94a3b8; height: 13px; margin-top:1px;"></div>
          <div style="border-bottom: 1px dotted #94a3b8; height: 13px; margin-top:1px;"></div>
        </div>
        <div style="width:230px; text-align:left; padding-inline-start:20px;">
          <div><b>الطبيب المعالج:</b> ${docName ? esc(docName) : '....................................'}</div>
          <div style="margin-top:2px;"><b>التاريخ:</b> ${localDateISO()}</div>
          <div style="margin-top:2px;"><b>التوقيع / الختم:</b> ....................................</div>
        </div>
      </div>
    </div>

    <div class="footer">صفحة ${totalPages - 2} من ${totalPages} — منصة أسيل لرعاية أطفال السكري</div>
  `;
  return div;
}

// يستبدل رموز الإيموجي (تظهر مربعات في بعض ملفات PDF) بنقاط ملونة أو نص بسيط، بدون تغيير أي رقم أو قيمة
function sanitizeGlyphs(root) {
  const RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu;
  const DOT = { '\u{1F7E2}': '#16a34a', '\u{1F7E0}': '#f59e0b', '\u{1F535}': '#2563eb', '\u{1F534}': '#dc2626', '\u{1F7E1}': '#eab308' };
  const nodes = [];
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { if (RE.test(w.currentNode.nodeValue)) nodes.push(w.currentNode); RE.lastIndex = 0; }
  nodes.forEach(n => {
    const frag = document.createDocumentFragment();
    let buf = '';
    const flush = () => { if (buf) { frag.appendChild(document.createTextNode(buf)); buf = ''; } };
    for (const ch of n.nodeValue) {
      if (DOT[ch]) { flush(); const d = document.createElement('span'); d.style.cssText = `display:inline-block;width:7px;height:7px;border-radius:50%;background:${DOT[ch]};margin:0 2px;vertical-align:middle;`; frag.appendChild(d); }
      else if (ch === '\u26A1') { buf += 'Σ'; }
      else if (RE.test(ch)) { RE.lastIndex = 0; }
      else { RE.lastIndex = 0; buf += ch; }
    }
    flush();
    n.parentNode.replaceChild(frag, n);
  });
}

function renderModalDayPrint(summaryPage, allData, displayUnit) {
  const L = limitsInUnit(displayUnit);
  const pts = [];
  allData.forEach(x => {
    if (typeof x.displayValue !== 'number' || isNaN(x.displayValue)) return;
    const c = clockOf(x);
    if (!c || !/^\d{2}:\d{2}$/.test(c)) return;
    pts.push({ x: round1(+c.slice(0, 2) + (+c.slice(3, 5)) / 60), y: x.displayValue });
  });
  const wrap = document.createElement('div');
  wrap.className = 'chart-card';
  wrap.style.cssText = 'margin-top:5px; padding:6px 10px;';
  wrap.innerHTML = `<h4 style="margin:0 0 4px 0; color:#0f172a; font-size:11.5px;">📈 منحنى الـ 24 ساعة الموحد: توزيع قراءات الفترة على ساعات اليوم (قراءات متفرقة، وليست قياساً مستمراً)</h4><div style="position:relative; height:112px; width:100%;"><canvas></canvas></div>`;
  const anchor = summaryPage.querySelector('.doctor-sign-row') || summaryPage.querySelector('.footer');
  anchor.parentNode.insertBefore(wrap, anchor);
  if (!pts.length) { wrap.querySelector('div').innerHTML = '<div style="text-align:center;padding:40px 0;color:#64748b;font-size:12px;">لا توجد قراءات بوقت مسجل لعرض المنحنى</div>'; return; }
  const col = v => (v < L.critLow || v > L.critHigh) ? '#dc2626' : (v < L.low ? '#3b82f6' : (v > L.high ? '#f59e0b' : '#10b981'));
  const trend = [];
  for (let h = 0; h <= 24; h += 0.5) {
    const nb = pts.filter(p => Math.abs(p.x - h) <= 1.5);
    if (nb.length) trend.push({ x: h, y: round1(nb.reduce((t, p) => t + p.y, 0) / nb.length) });
  }
  const ds = [
    { label: 'low', type: 'line', data: [{ x: 0, y: L.low }, { x: 24, y: L.low }], borderColor: '#10b981', borderWidth: 1.2, borderDash: [5, 5], pointRadius: 0 },
    { label: 'high', type: 'line', data: [{ x: 0, y: L.high }, { x: 24, y: L.high }], borderColor: '#10b981', borderWidth: 1.2, borderDash: [5, 5], pointRadius: 0, fill: '-1', backgroundColor: 'rgba(16,185,129,0.08)' }
  ];
  if (trend.length >= 2) ds.push({ label: 'trend', type: 'line', data: trend, borderColor: '#2563eb', borderWidth: 2, pointRadius: 0, tension: 0.35 });
  ds.push({ label: 'pts', data: pts, pointBackgroundColor: pts.map(p => col(p.y)), pointBorderColor: '#fff', pointBorderWidth: 1, pointRadius: 3.5 });
  new Chart(wrap.querySelector('canvas').getContext('2d'), {
    type: 'scatter', data: { datasets: ds },
    options: { animation: false, responsive: true, maintainAspectRatio: false,
      scales: { x: { type: 'linear', min: 0, max: 24, ticks: { stepSize: 3, callback: v => String(Math.floor(v)).padStart(2, '0') + ':00' } },
                y: { min: 0, suggestedMax: displayUnit === 'mmol/L' ? 18 : 300, title: { display: true, text: displayUnit } } },
      plugins: { legend: { display: false } } }
  });
}

function renderSummaryPieChart(summaryPage, allData, displayUnit) {
  const canvas = summaryPage.querySelector('.print-pie-canvas');
  if (!canvas) return;
  const L = limitsInUnit(displayUnit);
  const valid = allData.filter(x => x.displayValue != null && Number.isFinite(+x.displayValue));
  const n = valid.length || 1;

  const inRange = valid.filter(x => x.displayValue >= L.low && x.displayValue <= L.high).length;
  const lows = valid.filter(x => x.displayValue < L.low).length;
  const highs = valid.filter(x => x.displayValue > L.high).length;

  const tirPct = valid.length ? Math.round((inRange / n) * 100) : 0;
  const tbrPct = valid.length ? Math.round((lows / n) * 100) : 0;
  const tarPct = valid.length ? Math.round((highs / n) * 100) : 0;

  new Chart(canvas.getContext('2d'), {
    type: 'doughnut',
    data: {
      labels: [`عادي (${tirPct}%)`, `هبوط (${tbrPct}%)`, `ارتفاع (${tarPct}%)`],
      datasets: [{
        data: valid.length ? [tirPct, tbrPct, tarPct] : [100, 0, 0],
        backgroundColor: valid.length ? ['#16a34a', '#ef4444', '#f59e0b'] : ['#e2e8f0', '#e2e8f0', '#e2e8f0'],
        borderWidth: 2,
        borderColor: '#ffffff'
      }]
    },
    options: {
      animation: false,
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false }
      },
      cutout: '64%'
    }
  });
}

function renderSmartChildReport(summaryPage, list, displayUnit, child, basalMap, allDates) {
  const aiContainer = summaryPage.querySelector('.ai-smart-report-content');
  if (!aiContainer) return;

  const L = limitsInUnit(displayUnit);
  const valid = list.filter(x => typeof x.displayValue === 'number' && !isNaN(x.displayValue));

  if (valid.length === 0) {
    aiContainer.innerHTML = `<div class="ai-pattern-row warn"><b>ℹ️ لا توجد قراءات مسجلة في هذه الفترة</b><div style="font-size:11.5px; color:#475569;">يرجى اختيار فترة زمنية تحتوي على قراءات مسجلة لاستخراج التحليل الذكي لحالة الطفل.</div></div>`;
    return;
  }

  if (!coverageVerified(valid)) {
    const lowsN = valid.filter(x => x.displayValue < L.low).length;
    const highsN = valid.filter(x => x.displayValue > L.high).length;
    aiContainer.innerHTML = `<div class="ai-pattern-row warn" style="grid-column:1/-1;"><b>ℹ️ التقييم الذكي غير معروض لهذه الفترة</b><div style="font-size:11.5px; color:#475569;">القراءات الحالية متفرقة وليست بيانات حساس مستمر، فلا تكفي لاستخراج أنماط أو تقييمات. عدد القراءات: ${valid.length} • تحت ${L.low} ${displayUnit}: ${lowsN} • فوق ${L.high} ${displayUnit}: ${highsN}. القرار العلاجي للطبيب.</div></div>`;
    return;
  }
  const p = childProto || getProtocol(child);
  const hypoGrams = p.safety.hypoCarbs || 15;
  const patterns = [];
  const n = valid.length;
  const lows = valid.filter(x => x.displayValue < L.low).length;
  const highs = valid.filter(x => x.displayValue > L.high).length;
  const inRange = valid.filter(x => x.displayValue >= L.low && x.displayValue <= L.high).length;

  const tirPct = Math.round((inRange / n) * 100);
  const tbrPct = Math.round((lows / n) * 100);
  const tarPct = Math.round((highs / n) * 100);

  if (tbrPct >= 4) {
    patterns.push({
      cls: 'crit',
      name: `🚨 أولوية علاجية: رصد نوبات هبوط متكررة (${tbrPct}% من القراءات تحت ${L.low} ${displayUnit})`,
      desc: `سجل الطفل ${lows} قراءة منخفضة خلال هذه الفترة. طبياً، منع الهبوط له الأولوية القصوى قبل خفض الارتفاعات.`,
      rec: `مراجعة أوقات الهبوط وتخفيف الجرعة المسببة لها (القاعدي أو معامل الوجبة السابقة للهبوط) مع الالتزام بإعطاء ${hypoGrams} جرام سكريات سريعة.`
    });
  } else if (tirPct >= 70) {
    patterns.push({
      cls: 'good',
      name: `✅ تحكم سكري ممتاز: ${tirPct}% من القراءات في النطاق الطبيعي (${L.low}–${L.high} ${displayUnit})`,
      desc: `أداء متميز ومستقر يحقق الهدف الدولي للجمعية الدولية لسكري الأطفال (>70%) مع أمان عالٍ ضد الهبوط.`,
      rec: 'الاستمرار على البروتوكول العلاجي والغذائي الحالي مع المداومة على تدوير أماكن الحقن.'
    });
  } else if (tarPct > 25) {
    patterns.push({
      cls: 'warn',
      name: `⬆️ ميل للارتفاعات: ${tarPct}% من القراءات أعلى من النطاق (${L.high} ${displayUnit})`,
      desc: `تم تسجيل ${highs} قراءة مرتفعة مما يرفع التراكمي التقديري للطفل.`,
      rec: 'التأكد من إعطاء جرعة الإنسولين السريع قبل الوجبة بـ 15 دقيقة، ومراجعة دقة حساب جرامات الكارب ومعامل التصحيح.'
    });
  }

  const slots = {};
  valid.forEach(m => {
    const k = m.normalizedSlot || m.slotKey || 'OTHER';
    if (!slots[k]) slots[k] = [];
    slots[k].push(m.displayValue);
  });

  const countHigh = arr => arr ? arr.filter(v => v > L.high).length : 0;
  const countLow = arr => arr ? arr.filter(v => v < L.low).length : 0;

  const sleep = slots['DURING_SLEEP'] || [];
  const fast = [...(slots['FASTING'] || []), ...(slots['PRE_BREAKFAST'] || [])];

  if (fast.length >= 2) {
    const fastHighRatio = countHigh(fast) / fast.length;
    const sleepLowRatio = sleep.length > 0 ? (countLow(sleep) / sleep.length) : 0;
    if (fastHighRatio >= 0.5 && sleepLowRatio >= 0.25) {
      patterns.push({
        cls: 'crit',
        name: '🌙 اشتباه تأثير سوموجي (هبوط ليلي يتبعه ارتفاع صباحي ارتدادي)',
        desc: 'رُصد انخفاض أثناء النوم يتبعه ارتفاع حاد في قراءات الصائم/الصباح.',
        rec: 'تجنب زيادة جرعة القاعدي؛ يُنصح بمناقشة تقليل جرعة المساء أو تناول وجبة خفيفة قبل النوم لمنع الهبوط الليلي.'
      });
    } else if (fastHighRatio >= 0.5) {
      patterns.push({
        cls: 'warn',
        name: '🌅 نمط ارتفاع الصباح الباكر (ظاهرة الفجر Dawn Phenomenon)',
        desc: `يرتفع سكر الصائم في ${Math.round(fastHighRatio * 100)}% من القراءات الصباحية دون تسجيل هبوط ليلي.`,
        rec: 'مراجعة الطبيب لضبط جرعة الإنسولين القاعدي أو توقيت حقنه لتغطية هرمونات الصباح.'
      });
    }
  }

  const mealsCheck = [
    { name: 'الإفطار', arr: slots['POST_BREAKFAST'] },
    { name: 'الغداء', arr: slots['POST_LUNCH'] },
    { name: 'العشاء', arr: slots['POST_DINNER'] }
  ];
  mealsCheck.forEach(meal => {
    if (meal.arr && meal.arr.length >= 2) {
      const hRatio = countHigh(meal.arr) / meal.arr.length;
      const lRatio = countLow(meal.arr) / meal.arr.length;
      if (hRatio >= 0.5) {
        patterns.push({
          cls: 'warn',
          name: `🍽️ ارتفاع متكرر بعد وجبة ${meal.name} (${Math.round(hRatio * 100)}%)`,
          desc: `القراءات بعد ${meal.name} تتجاوز ${L.high} ${displayUnit} بشكل متكرر.`,
          rec: `يُوصى بمراجعة معامل الكارب (CR) لوجبة ${meal.name} مع الطبيب لتقوية التغطية.`
        });
      } else if (lRatio >= 0.35) {
        patterns.push({
          cls: 'crit',
          name: `📉 هبوط متكرر بعد وجبة ${meal.name}`,
          desc: `يتعرض الطفل لانخفاض السكر بعد وجبة ${meal.name}.`,
          rec: `تخفيف جرعة وجبة ${meal.name} (رفع رقم معامل الكارب CR) بالتنسيق مع الطبيب.`
        });
      }
    }
  });

  const topPatterns = patterns.slice(0, 4);
  aiContainer.innerHTML = topPatterns.map(p => `
    <div class="ai-pattern-row ${p.cls}">
      <div style="font-weight:800; color:#0f172a; font-size:12px; margin-bottom:2px;">${p.name}</div>
      <div style="color:#475569; font-size:11px; margin-bottom:3px;">${p.desc}</div>
      <div style="color:#1d4ed8; font-size:11px; font-weight:700;">💡 التوصية: ${p.rec}</div>
    </div>
  `).join('');
}

document.getElementById('printBtn')?.addEventListener('click', () => window.print());
document.getElementById('closeBtn')?.addEventListener('click', () => window.close());
