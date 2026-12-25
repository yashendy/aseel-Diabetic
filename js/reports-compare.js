// js/reports-compare.js
// مقارنة فترتين والتحليل الذكي للأنماط
// نُقل حرفيًا من js/reports.js (القسم المقابل) بلا تغيير في المنطق.
// الفرق الوحيد: ما كان يعتمد على متغيرات reports.js (unitSel, child, toast, ...) يصله الآن من setupReportsCompare
import { esc } from './ui-utils.js';
import { calcParts } from './reports-charts.js?v=1';
import { detectClinicalPatterns, STABLE_PATTERN } from './insights.js?v=1';

const $ = id => document.getElementById(id);
const round1 = n => Math.round((+n || 0) * 10) / 10;
let deps;
export function setupReportsCompare(d) { deps = d; }

function rowCmp(label, a, b, fmt = '%') {
  const diff = (a - b);
  const cls = diff >= 0 ? (label === 'انخفاض' || label === 'ارتفاع' ? 'diff-down' : 'diff-up') : (label === 'انخفاض' || label === 'ارتفاع' ? 'diff-up' : 'diff-down');
  return `<div>${label}</div><div>${fmtVal(a, fmt)}</div><div>${fmtVal(b, fmt)}</div><div class="${cls}">${fmtVal(diff, fmt, true)}</div>`;
}

function fmtVal(v, fmt, isDiff = false) {
  if (isNaN(v)) return '—';
  if (fmt === '%') return `${Math.round(v)}%`;
  return isDiff ? (v > 0 ? `+${round1(v)}` : round1(v)) : round1(v);
}

export async function runCompare() {
  deps.showLoader(true);
  const unit = deps.unitSel.value;
  const [A, B] = await Promise.all([
    deps.fetchRange(deps.cmpElems.AFrom.value, deps.cmpElems.ATo.value),
    deps.fetchRange(deps.cmpElems.BFrom.value, deps.cmpElems.BTo.value)
  ]);
  const vA = A.filter(x => x.val !== null), vB = B.filter(x => x.val !== null);
  const pa = calcParts(vA, unit), pb = calcParts(vB, unit);
  const nA = vA.length || 1, nB = vB.length || 1;
  const meanA = vA.reduce((a, x) => a + x.val, 0) / nA, meanB = vB.reduce((a, x) => a + x.val, 0) / nB;
  const sdA = Math.sqrt(vA.reduce((a, x) => a + Math.pow(x.val - meanA, 2), 0) / nA);
  const sdB = Math.sqrt(vB.reduce((a, x) => a + Math.pow(x.val - meanB, 2), 0) / nB);

  $('cmpTable').innerHTML = `
    <div>المؤشر</div><div>الحالية</div><div>السابقة</div><div>الفرق</div>
    ${rowCmp('قراءات داخل النطاق', pa.TIR, pb.TIR, '%')}
    ${rowCmp('قراءات منخفضة', pa.TBR, pb.TBR, '%')}
    ${rowCmp('قراءات مرتفعة', pa.TAR, pb.TAR, '%')}
    ${rowCmp('المتوسط', meanA, meanB, 'num')}
    ${rowCmp('SD الانحراف', sdA, sdB, 'num')}
    ${rowCmp('عدد القياسات', nA, nB, 'num')}
  `;
  deps.showLoader(false);
}


export function buildAI(list, unit) {
  const valid = list.filter(x => x.val !== null);
  if (valid.length === 0) {
    $('aiTable').innerHTML = `<div class="u747d45b5">لا توجد بيانات كافية للتحليل الذكي</div>`;
    return;
  }

  const patterns = detectClinicalPatterns({
    readings: valid.map(x => ({ val: x.val, when: x.when, slotKey: x.slot, ins: Number(x.ins) || 0 })),
    limits: deps.limitsInUnit(unit),
    unit,
    injectionMap: (deps.child && deps.child.injection_map) || {}
  });
  if (!patterns.length) patterns.push(STABLE_PATTERN);

  const COLORS = { crit: '#dc2626', warn: '#d97706', good: '#16a34a' };
  deps.aiTable.innerHTML = `
    <div class="ua6c1df82">النمط</div>
    <div class="u3d028b3c">الوصف</div>
    <div class="u3d028b3c">الملاحظة الاسترشادية</div>
    <div class="ue50a9bdc">التصنيف</div>
  ` + patterns.map(p => `
    <div style="font-weight:bold; color:${COLORS[p.cls] || '#334155'}">${esc(p.title)}</div>
    <div class="ub84c7dfa">${esc(p.desc)}</div>
    <div class="u8bd3df8b">${esc(p.rec)}</div>
    <div style="font-size:13px; font-weight:bold; color:${COLORS[p.cls] || '#334155'}">${esc(p.badge)}</div>
  `).join('');
}

