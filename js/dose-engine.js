// js/dose-engine.js
// ========================================================
// المحرك المشترك لحسابات الجرعات والسكر — تستخدمه meals / measurements / child-edit
// ملاحظة: هذه حسابات مساعدة وليست بديلاً عن تعليمات الطبيب المعالج.
// ========================================================

import { MGDL_PER_MMOL, getProtocol, toTherapy, classifyGlucose, glucoseMgdl, normGlucoseUnit } from './child-protocol.js';
export { glucoseMgdl };
export { MGDL_PER_MMOL };

// ---------- أدوات عامة ----------
const pad = n => String(n).padStart(2, '0');
export const round = (n, d = 1) => { const f = 10 ** d; return Math.round((Number(n) || 0) * f) / f; };

// تاريخ ووقت محليين (بدل toISOString الذي يرجع UTC ويُخطئ في اليوم بعد منتصف الليل)
export const localDateStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const localTimeStr = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export function whenFromParts(dateStr, timeStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const [hh, mm] = String(timeStr || '00:00').split(':').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0);
}
export function toDateObj(w) {
  if (!w) return null;
  if (w instanceof Date) return w;
  if (typeof w.toDate === 'function') return w.toDate();
  if (typeof w.seconds === 'number') return new Date(w.seconds * 1000);
  const d = new Date(w); return isNaN(d) ? null : d;
}

// منع حقن HTML (XSS) عند عرض نصوص مخزنة
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- تحويل الوحدات ----------
export const toMgdl = (v, unit) => normGlucoseUnit(unit) === 'mmol/L' ? v * MGDL_PER_MMOL : v;
export const convert = (v, from, to) => {
  const f = normGlucoseUnit(from), t = normGlucoseUnit(to);
  if (!f || !t || f === t) return v;
  return t === 'mmol/L' ? v / MGDL_PER_MMOL : v * MGDL_PER_MMOL;
};

// ---------- الوجبات والـ Slots ----------
export const SLOT_ORDER = { FASTING: 10, PRE_BREAKFAST: 20, POST_BREAKFAST: 25, PRE_LUNCH: 30, POST_LUNCH: 35, PRE_DINNER: 40, POST_DINNER: 45, SNACK: 50, EXERCISE: 60, BEDTIME: 90, DURING_SLEEP: 95, OTHER: 200 };
export function mealOfSlot(slotKey = '') {
  if (slotKey.includes('BREAKFAST')) return 'breakfast';
  if (slotKey.includes('LUNCH')) return 'lunch';
  if (slotKey.includes('DINNER')) return 'dinner';
  if (slotKey === 'SNACK') return 'snack';
  return null;
}

// ---------- إعدادات العلاج للطفل (مربوطة بـ child-protocol الموحد) ----------
export function getTherapy(c = {}) {
  return toTherapy(getProtocol(c));
}

export function roundToStep(x, step = 0.5) {
  if (!(x > 0)) return 0;
  return Math.round((Math.round(x / step) * step) * 100) / 100;
}

// ---------- حالة القراءة ----------
export function glucoseState(val, limits) {
  switch (classifyGlucose(val, limits)) {
    case 'critLow': return { key: 'critLow', dot: 'danger', bg: 'bg-danger', text: 'هبوط حرج' };
    case 'low': return { key: 'low', dot: 'warn', bg: 'bg-warn', text: 'هبوط' };
    case 'critHigh': return { key: 'critHigh', dot: 'danger', bg: 'bg-danger', text: 'ارتفاع حرج' };
    case 'high': return { key: 'high', dot: 'warn', bg: 'bg-warn', text: 'ارتفاع' };
    default: return { key: 'ok', dot: 'ok', bg: 'bg-ok', text: 'في النطاق' };
  }
}

// ---------- التحقق من إدخال قراءة السكر (رقم + وحدة + مدى معقول) ----------
// لا تُحفظ قراءة بلا قيمة أو بلا وحدة أو خارج المدى: 10–1000 mg/dL (0.6–55.5 mmol/L)
export const GLUCOSE_RANGE_MGDL = { min: 10, max: 1000 };
export function validateGlucoseEntry(value, unit) {
  const raw = typeof value === 'string' ? value.trim() : value;
  if (raw === '' || raw === null || raw === undefined) return { ok: false, error: 'يرجى إدخال قيمة السكر.' };
  const v = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(v)) return { ok: false, error: 'قيمة السكر غير صالحة. اكتب رقماً فقط.' };
  const u = normGlucoseUnit(unit);
  if (!u) return { ok: false, error: 'يرجى اختيار وحدة القياس (mg/dL أو mmol/L) قبل الحفظ.' };
  const mg = u === 'mmol/L' ? v * MGDL_PER_MMOL : v;
  if (!(v > 0) || mg < GLUCOSE_RANGE_MGDL.min || mg > GLUCOSE_RANGE_MGDL.max + 0.5) {
    const lo = u === 'mmol/L' ? '0.6' : String(GLUCOSE_RANGE_MGDL.min);
    const hi = u === 'mmol/L' ? '55.5' : String(GLUCOSE_RANGE_MGDL.max);
    return { ok: false, error: `القيمة ${v} ${u} خارج المدى المعقول (${lo} إلى ${hi} ${u}). راجع الرقم أو الوحدة.` };
  }
  return { ok: true, value: v, unit: u };
}

// حقول القراءة الموحدة (نفس الشكل من كل الصفحات + حقول يقرؤها analytics)
export function glucoseFields(value, unit, therapy) {
  // حاجز أخير: لا تُكتب قراءة غير صالحة أبداً (الصفحات تتحقق قبلها وتعرض الرسالة)
  const chk = validateGlucoseEntry(value, unit);
  if (!chk.ok) throw new Error('INVALID_GLUCOSE: ' + chk.error);
  unit = chk.unit;
  const v = Number(value);
  const mg = toMgdl(v, unit);
  const norm = convert(v, unit, therapy.unit);
  return {
    value: v, unit,
    normalizedValue: round(norm, 2), // للتوافق مع النسخ القديمة فقط: القراءة لم تعد تعتمد عليه
    value_mgdl: round(mg, 1),   // القيمة القانونية (mg/dL). value+unit = ما أُدخل أصلاً
    value_mmol: round(mg / MGDL_PER_MMOL, 2),
    state: glucoseState(norm, therapy.limits).text
  };
}

// ---------- الأنسولين النشط IOB (تقدير خطي على مدة DIA) ----------
export const isMealDoc = d => !!(d && (d.mealSaved || Number(d.carbs) > 0 || Number(d.carbDose) > 0));

export function extractDoseEntries(docs) {
  return docs.map(d => ({
    when: (d.doseTime && d.date) ? (whenFromParts(d.date, d.doseTime) || toDateObj(d.when)) : toDateObj(d.when),
    units: Number(d.totalDose) || Number(d.correctionDose) || 0
  })).filter(e => e.when && e.units > 0);
}

export function calcIOB(entries, at, diaHours = 4) {
  const dia = diaHours * 3600e3;
  let total = 0;
  for (const e of entries) {
    const el = at.getTime() - e.when.getTime();
    if (el < 0 || el >= dia) continue;
    total += e.units * (1 - el / dia);
  }
  return round(total, 2);
}

// ---------- محرك حساب الجرعة ----------
export function calcBolus({ therapy: t, slotKey, bg = 0, bgUnit, carbs = 0, iob = 0, trend = 0, stats = {} }) {
  const out = {
    blocked: null, isHypo: false, effectiveBg: 0, carbDose: 0, correction: 0, iobUsed: 0,
    rawDose: 0, finalDose: 0, capped: false, negativeCorrection: false,
    cr: null, cf: t.CF, target: t.target, alerts: []
  };
  const alert = (level, text) => out.alerts.push({ level, text });

  const meal = mealOfSlot(slotKey);
  const cr = meal ? t.CR[meal] : null;
  out.cr = cr;

  const unitMissing = Array.isArray(t.missingKeys) && t.missingKeys.includes('glucoseUnit');
  const hasBg = bg > 0;
  const bgC = hasBg ? convert(bg, bgUnit || t.unit, t.unit) : 0;
  const eff = hasBg ? bgC + convert(trend, 'mg/dL', t.unit) : 0;   // سهم الحساس يُقاس بـ mg/dL
  out.effectiveBg = eff;

  // 1) الهبوط أولاً — يعمل حتى لو إعدادات الجرعة ناقصة (بشرط معرفة وحدة السكر)
  if (hasBg && !unitMissing && eff < t.limits.low) {
    out.isHypo = true;
    alert('danger', `<strong>🚨 هبوط:</strong> عالج أولاً (${t.hypoCarbs} جم كارب سريع) وأعد القياس بعد 15 دقيقة قبل أي أنسولين.`);
    return out;
  }

  // 2) إعدادات ناقصة → لا نخمّن
  if (carbs > 0 && !cr) {
    out.blocked = 'لم يتم تحديد نسبة الكارب (CR) لهذه الوجبة. أكملها من إعدادات الطفل، أو أدخل الجرعة يدوياً بعد مراجعة الطبيب.';
    return out;
  }
  if (hasBg && (unitMissing || !t.CF || !t.target)) {
    out.blocked = `إعدادات ناقصة (${t.missing.join('، ')}). أكملها من إعدادات الطفل، أو أدخل الجرعة يدوياً بعد مراجعة الطبيب.`;
    return out;
  }

  // 3) الحساب
  out.carbDose = cr ? carbs / cr : 0;
  out.correction = hasBg ? (eff - t.target) / t.CF : 0;
  out.negativeCorrection = out.correction < 0;
  out.iobUsed = Math.max(0, iob || 0);
  out.rawDose = out.carbDose + out.correction - out.iobUsed;
  let final = roundToStep(Math.max(0, out.rawDose), t.step);

  if (t.maxDose && final > t.maxDose) {
    final = t.maxDose; out.capped = true;
    alert('danger', `<strong>⛔ تجاوز الحد الأقصى:</strong> الجرعة المحسوبة أعلى من الحد المحدد (${t.maxDose}U) فتم تحديدها به. راجع الإعدادات أو الطبيب.`);
  }
  out.finalDose = final;

  // 4) تنبيهات ذكية
  if (carbs > 0 && !hasBg) alert('info', '<strong>ℹ️ لا توجد قراءة سكر:</strong> الجرعة للكارب فقط بدون تصحيح.');
  if (out.iobUsed > 0) alert('info', `<strong>⏳ أنسولين نشط:</strong> تم خصم ${round(out.iobUsed, 2)}U من الجرعة.`);
  if (out.negativeCorrection) alert('info', `<strong>💡 تصحيح عكسي:</strong> السكر أقل من الهدف، تم خصم (${Math.abs(out.correction).toFixed(1)} U) من جرعة الأكل.`);
  if (trend < 0) alert('warn', '<strong>⬇️ سهم هبوط:</strong> تم خفض الجرعة لتفادي الهبوط المتوقع.');
  if (hasBg && !unitMissing && bgC > t.limits.critHigh) alert('warn', '<strong>🧪 ارتفاع حرج:</strong> اتبع تعليمات الطبيب بشأن فحص الكيتونات وطلب المساعدة.');
  if ((stats.fat || 0) > 30 || (stats.pro || 0) > 40) alert('info', '<strong>🍕 وجبة دسمة:</strong> قد تحتاج لتقسيم الجرعة لتجنب الارتفاع المتأخر (بحسب تعليمات الطبيب).');
  if ((stats.avgGI || 0) >= 70) alert('info', '<strong>📈 مؤشر جلايسيمي مرتفع:</strong> يُفضل حقن الأنسولين قبل الأكل.');
  return out;
}
