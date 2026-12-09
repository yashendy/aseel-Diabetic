// js/display-unit.js
// وحدة عرض السكر للطبيب (عرض فقط). لا تغيّر أي بيان للطفل: الوحدة المخزّنة والحدود وCF تبقى كما هي.
// التفضيل يُحفظ على مستند الطبيب نفسه: users/{uid}.displayGlucoseUnit  ('mmol/L' | 'mg/dL' | غائب = وحدة الطفل).
// التصنيف (هبوط/مرتفع...) يتم دائماً بقيم الطفل الأصلية؛ التحويل للرقم المعروض فقط.
import { MGDL_PER_MMOL } from './child-protocol.js';

export const DISPLAY_UNITS = ['mmol/L', 'mg/dL'];

export function normDisplayUnit(u) {
  const s = String(u ?? '').toLowerCase();
  if (s.includes('mmol')) return 'mmol/L';
  if (s.includes('mg')) return 'mg/dL';
  return null;
}

// الوحدة المعروضة: تفضيل الطبيب إن وُجد وإلا وحدة الطفل
export function effectiveUnit(pref, childUnit) {
  return normDisplayUnit(pref) || normDisplayUnit(childUnit) || 'mg/dL';
}

// تحويل رقم للعرض: mmol/L خانة عشرية واحدة، mg/dL عدد صحيح
export function convertGlucose(v, fromUnit, toUnit) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const from = normDisplayUnit(fromUnit), to = normDisplayUnit(toUnit);
  if (!from || !to || from === to) return n;
  return from === 'mg/dL' ? Math.round((n / MGDL_PER_MMOL) * 10) / 10 : Math.round(n * MGDL_PER_MMOL);
}

// نص للعرض
export function fmtGlucose(v, fromUnit, toUnit) {
  const c = convertGlucose(v, fromUnit, toUnit);
  if (c === null) return '—';
  return normDisplayUnit(toUnit) === 'mmol/L' ? c.toFixed(1) : String(Math.round(c));
}

// ---- التخزين (يُمرّر Firestore من الصفحة ليبقى الملف قابلاً للاختبار) ----
export async function loadDisplayPref(fs, db, uid) {
  try {
    const s = await fs.getDoc(fs.doc(db, 'users', uid));
    return s.exists() ? normDisplayUnit(s.data().displayGlucoseUnit) : null;
  } catch (e) { return null; }
}

export async function saveDisplayPref(fs, db, uid, unit) {
  const u = normDisplayUnit(unit);
  if (!u) return false;
  await fs.updateDoc(fs.doc(db, 'users', uid), { displayGlucoseUnit: u });
  return true;
}

// زر تبديل صغير: يعرض الوحدة الحالية ويبدّل بين mmol/L و mg/dL
export function mountUnitToggle(host, { getUnit, childUnitOf, onChange }) {
  if (!host) return null;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'displayUnitToggle';
  btn.className = 'btn sm';
  btn.style.cssText = 'margin-inline-start:8px;';
  const paint = () => {
    const cu = childUnitOf ? childUnitOf() : null;
    const u = getUnit();
    btn.textContent = `🔁 العرض بوحدة: ${u}` + (cu && normDisplayUnit(cu) !== u ? ` (وحدة الطفل: ${normDisplayUnit(cu)})` : '');
    btn.title = 'عرض فقط: لا يغيّر وحدة الطفل ولا حدوده ولا معامل التصحيح';
  };
  btn.onclick = () => { onChange(getUnit() === 'mmol/L' ? 'mg/dL' : 'mmol/L'); paint(); };
  paint();
  host.appendChild(btn);
  return { btn, paint };
}
