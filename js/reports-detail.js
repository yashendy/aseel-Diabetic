// js/reports-detail.js
// نافذة تفاصيل القياس لليوم والفترة
// نُقل حرفيًا من js/reports.js (القسم المقابل) بلا تغيير في المنطق.
// الفرق الوحيد: ما كان يعتمد على متغيرات reports.js (unitSel, child, toast, ...) يصله الآن من setupReportsDetail
import { esc } from './ui-utils.js';

const $ = id => document.getElementById(id);
const round1 = n => Math.round((+n || 0) * 10) / 10;
let deps;
export function setupReportsDetail(d) { deps = d; }

// ============================================================
// نافذة تفاصيل القياس: القراءة + الأصناف + التصحيح + علاج الهبوط
// ============================================================
const SLOT_FULL = {
  FASTING:'صائم / استيقاظ', WAKE:'استيقاظ', PRE_BREAKFAST:'قبل الفطار', POST_BREAKFAST:'بعد الفطار',
  PRE_LUNCH:'قبل الغداء', POST_LUNCH:'بعد الغداء', PRE_DINNER:'قبل العشاء', POST_DINNER:'بعد العشاء',
  SNACK:'سناك', BEDTIME:'قبل النوم', DURING_SLEEP:'أثناء النوم', NIGHT_AM:'بعد منتصف الليل'
};
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

function stateText(val, unit) {
  const L = deps.limitsInUnit(unit);
  if (val >= L.critHigh) return 'ارتفاع حرج';
  if (val > L.high) return 'ارتفاع';
  if (val <= L.critLow) return 'هبوط حرج';
  if (val < L.low) return 'هبوط';
  return 'في النطاق';
}

function kv(icon, label, value, cls = '') {
  return `<div class="md-kv ${cls}"><span>${icon} ${label}</span><b>${value}</b></div>`;
}

function measurementCardHTML(v, unit, isLatest = false) {
  const x = v.raw || {};
  let time = x.time;
  if (!time && v.when instanceof Date && !isNaN(v.when.getTime())) {
    time = v.when.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
  }
  const method = x.measureMethod === 'sensor' ? '📡 حساس' : x.measureMethod === 'blood' ? '🩸 وخز' : '';
  const latestBadge = (isLatest && !x.doseOnly) ? `<span class="u0a978c34">⚡ أحدث قياس مسجل</span>` : '';

  let html = `<div class="md-card ${isLatest ? 'is-latest' : ''}"><div class="md-card-head"><span class="md-time">🕒 ${esc(time || '—')}</span> <div class="u8834a2d0">${latestBadge}<span class="md-method">${method}</span></div></div>`;
  if (x.doseOnly) html += `<div class="md-muted u1ebab301">💉 جرعة مسجلة بدون قياس سكر</div>`;
  if (v.val !== null) {
    html += `<div class="md-bg-row"><span class="md-bg ${deps.classFor(v.val, unit)}">${esc(v.val)} <small>${esc(unit)}</small></span><span class="md-state">${stateText(v.val, unit)}</span></div>`;
  }

  if (x.hypoTreatment) html += `<div class="md-box md-hypo"><b>🧃 علاج الهبوط</b><div>${esc(x.hypoTreatment)}</div></div>`;

  if (x.bgTime && v.val !== null) html += `<div class="md-muted u5a467a26">🩸 وقت قياس السكر: ${esc(x.bgTime)}</div>`;
  const carbDose = num(x.carbDose), corr = num(x.correctionDose), earlier = num(x.earlierCorrectionDose);
  const total = num(x.totalDose ?? x.totalInsulin ?? x.dose), iob = num(x.iobUsed);
  const isMeal = !!(x.mealSaved || num(x.carbs) > 0 || carbDose > 0);
  let doses = '';
  if (isMeal) {
    if (carbDose > 0) doses += kv('🍽️', 'جرعة الأكل', `${round1(carbDose)} U`);
    if (corr > 0) doses += kv('💧', 'جرعة تصحيح', `${round1(corr)} U`, 'is-corr');
  } else if (corr > 0) {
    doses += kv('💧', 'جرعة تصحيح', `${round1(corr)} U`, 'is-corr');
  }
  if (earlier > 0) doses += kv('💧', 'تصحيح سابق (قبل الوجبة)', `${round1(earlier)} U`, 'is-corr');
  if (iob > 0) doses += kv('⏳', 'أنسولين نشط تم خصمه', `${round1(iob)} U`);
  if (total > 0) doses += kv('⚡', 'إجمالي الجرعة', `${round1(total)} U`, 'is-total');
  if (doses && x.doseTime) doses += kv('🕒', 'وقت الجرعة', esc(x.doseTime));
  if (doses) html += `<div class="md-box">${doses}</div>`;

  const items = Array.isArray(x.mealItemsRef) ? x.mealItemsRef : [];
  if (items.length) {
    html += `<div class="md-box"><b>🍔 الأصناف المختارة</b><table class="md-table"><thead><tr><th>الصنف</th><th>الكمية</th><th>كارب صافي</th></tr></thead><tbody>` +
      items.map(it => {
        const q = [it.qty, it.unit].filter(z => z !== undefined && z !== null && z !== '').join(' ');
        const net = it.netCarb_g != null ? `${round1(it.netCarb_g)}g` : '—';
        return `<tr><td>${esc(it.name)}</td><td>${esc(q)}</td><td>${net}</td></tr>`;
      }).join('') + `</tbody></table></div>`;
  }
  if (num(x.carbs) > 0 || num(x.calories) > 0) {
    let chips = '';
    if (num(x.carbs) > 0) chips += `<span class="md-chip">كارب ${round1(num(x.carbs))}g</span>`;
    if (num(x.calories) > 0) chips += `<span class="md-chip">${Math.round(num(x.calories))} kcal</span>`;
    if (num(x.protein) > 0) chips += `<span class="md-chip">بروتين ${round1(num(x.protein))}g</span>`;
    if (num(x.fat) > 0) chips += `<span class="md-chip">دهون ${round1(num(x.fat))}g</span>`;
    if (num(x.fiber) > 0) chips += `<span class="md-chip">ألياف ${round1(num(x.fiber))}g</span>`;
    html += `<div class="md-chips">${chips}</div>`;
    
  }

  if (!doses && !items.length && !x.hypoTreatment && !(num(x.carbs) > 0)) {
    html += `<div class="md-muted">لا توجد وجبة أو جرعة أو علاج مسجل لهذا القياس.</div>`;
  }
  if (x.notes) html += `<div class="md-notes">📝 ${esc(x.notes)}</div>`;
  return html + `</div>`;
}

function detailHTML(day, slot, unit) {
  const list = (day && day.slots[slot]) || [];
  const sorted = [...list].sort((a, b) => {
    const tA = a.when instanceof Date ? a.when.getTime() : (a.when ? new Date(a.when).getTime() : 0);
    const tB = b.when instanceof Date ? b.when.getTime() : (b.when ? new Date(b.when).getTime() : 0);
    return slot === 'NIGHT_AM' ? tA - tB : tB - tA;
  });
  return {
    title: SLOT_FULL[slot] || esc(slot),
    sub: `${deps.formatDate(day.date)}${sorted.length > 1 ? ` — مكتبة القياسات المسجلة (${sorted.length} قياسات)` : ''}`,
    body: sorted.map((v, idx) => (slot === 'NIGHT_AM' ? `<div class="md-sub u9ce6ba62">${esc(deps.SLOT_LABEL[v.slot] || v.slot)}</div>` : '') + measurementCardHTML(v, unit, slot !== 'NIGHT_AM' && idx === 0 && sorted.length > 1)).join('')
  };
}

export function ensureModal() {
  let m = $('mDetailModal'); if (m) return m;
  m = document.createElement('div');
  m.id = 'mDetailModal'; m.className = 'md-overlay hidden';
  m.innerHTML = `
    <div class="md-sheet" role="dialog" aria-modal="true" aria-labelledby="mdTitle">
      <div class="md-head">
        <div><div id="mdTitle" class="md-title"></div><div id="mdSub" class="md-sub"></div></div>
        <button type="button" class="md-close" aria-label="إغلاق">✕</button>
      </div>
      <div id="mdBody" class="md-body"></div>
    </div>`;
  document.body.appendChild(m);
  m.addEventListener('click', e => { if (e.target === m || e.target.closest('.md-close')) closeDetail(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDetail(); });
  return m;
}

let _lastFocus = null;
export function openDetail(dayKey, slot) {
  const day = deps.reportDays.find(d => d.key === dayKey);
  if (!day || !day.slots[slot]) return;
  const m = ensureModal();
  const d = detailHTML(day, slot, deps.unitSel.value);
  $('mdTitle').textContent = d.title;
  $('mdSub').textContent = d.sub;
  $('mdBody').innerHTML = d.body;
  _lastFocus = document.activeElement;
  m.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  m.querySelector('.md-close').focus();
}

function closeDetail() {
  const m = $('mDetailModal'); if (!m || m.classList.contains('hidden')) return;
  m.classList.add('hidden');
  document.body.style.overflow = '';
  if (_lastFocus && _lastFocus.focus) _lastFocus.focus();
}
