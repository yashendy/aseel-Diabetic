// js/ketone-ref.js - ketone bands for display only (no dosing, no Firebase, no DOM).
// Source: ISPAD Clinical Practice Consensus Guidelines 2022, Ch. 13 "Sick day management in children
// and adolescents with diabetes" (Phelan, Hanas, et al.), https://www.ispad.org/static/6551d05a-156c-4772-a32a6d663fcfc2d4/2022CGCh13PediatricDiabetes-2.pdf
//   - blood BOHB < 0.6 mmol/L is the aim; >= 0.6 is abnormal in children with diabetes
//   - BOHB 1-2.9 mmol/L may be treated at home per the sick-day plan
//   - blood ketones remain > 1.5 mmol/L (or urine large) despite extra insulin and fluids: urgent review
//   - BOHB >= 3 mmol/L: high DKA risk, refer to emergency assessment
//   - urine ketones can lag or disagree with blood BOHB; blood is preferred
// Informational only. The family's own doctor plan always wins. This file never suggests a dose.

export const BLOOD_BANDS = [
  { key: 'normal',   min: 0,   max: 0.6,      ar: 'طبيعي',          tone: 'ok' },
  { key: 'abnormal', min: 0.6, max: 1.0,      ar: 'مرتفع قليلاً',    tone: 'warn' },
  { key: 'elevated', min: 1.0, max: 1.5,      ar: 'مرتفع',          tone: 'warn' },
  { key: 'high',     min: 1.5, max: 3.0,      ar: 'مرتفع جداً',      tone: 'bad' },
  { key: 'urgent',   min: 3.0, max: Infinity, ar: 'خطر DKA',        tone: 'crit' },
];

export const URINE_LEVELS = [
  { key: 'negative', ar: 'سلبي',  band: 'normal' },
  { key: 'trace',    ar: 'أثر',   band: 'normal' },
  { key: 'small',    ar: 'قليل',  band: 'abnormal' },
  { key: 'moderate', ar: 'متوسط', band: 'elevated' },
  { key: 'large',    ar: 'كثير',  band: 'high' },
];

const ADVICE = {
  normal:   'ضمن المطلوب (أقل من 0.6 مليمول/ل). استمر في المتابعة حسب خطة الطبيب.',
  abnormal: 'غير طبيعي عند الأطفال المصابين بالسكري (0.6 فأكثر). افتح خطة أيام المرض عند الطبيب، وأعد الفحص مع قياس الجلوكوز كل 2 إلى 4 ساعات أثناء المرض.',
  elevated: 'مرتفع. اتبع خطة الطبيب لأيام المرض، واستمر في قياس الجلوكوز والكيتون، وتواصل مع الفريق الطبي.',
  high:     'مرتفع جداً. تواصل مع الطبيب الآن. إذا بقي أعلى من 1.5 رغم ما تفعله حسب الخطة، أو ظهرت علامات خطر، فالمطلوب مراجعة طبية عاجلة (ISPAD).',
  urgent:   'خطر DKA مرتفع (3 فأكثر). ISPAD يوصي بالتقييم الطبي الطارئ. تواصل مع الطبيب أو الطوارئ فوراً.',
};

// ISPAD ch.13 warning signs: urgent medical review in an emergency setting.
export const DANGER_SIGNS = [
  'قيء مستمر أو عدم القدرة على الشرب',
  'نَفَس سريع وعميق (تنفس كوسماول) أو رائحة الأسيتون في النفس',
  'ألم شديد في البطن',
  'خمول شديد أو ارتباك أو نعاس غير معتاد',
  'تشنجات أو فقدان وعي',
  'الجلوكوز يواصل الارتفاع رغم الخطة، أو الكيتون يبقى أعلى من 1.5 مليمول/ل (أو الكيتون في البول كثير)',
];

export function bandOfBlood(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return null;
  return BLOOD_BANDS.find(b => n >= b.min && n < b.max) || BLOOD_BANDS[BLOOD_BANDS.length - 1];
}

// entry: { type: 'blood'|'urine', value?: number (mmol/L), level?: 'negative'|...|'large' }
export function classifyKetone(entry) {
  if (!entry) return null;
  let band = null;
  if (entry.type === 'urine') {
    const lv = URINE_LEVELS.find(l => l.key === entry.level);
    if (!lv) return null;
    band = BLOOD_BANDS.find(b => b.key === lv.band);
  } else {
    band = bandOfBlood(entry.value);
  }
  if (!band) return null;
  const note = entry.type === 'urine'
    ? ' (الكيتون في البول قد يتأخر أو يختلف عن الدم، والفحص في الدم أفضل)' : '';
  return { key: band.key, ar: band.ar, tone: band.tone, advice: ADVICE[band.key] + note };
}

// true when this entry should be surfaced to the doctor (>= abnormal)
export const needsAttention = entry => {
  const c = classifyKetone(entry);
  return !!c && c.key !== 'normal';
};

export function formatKetone(entry) {
  if (!entry) return '—';
  if (entry.type === 'urine') {
    const lv = URINE_LEVELS.find(l => l.key === entry.level);
    return lv ? 'بول: ' + lv.ar : '—';
  }
  const n = Number(entry.value);
  return Number.isFinite(n) ? 'دم: ' + n.toFixed(1) + ' mmol/L' : '—';
}
