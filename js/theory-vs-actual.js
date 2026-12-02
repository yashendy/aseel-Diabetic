// قسم "الهدف مقابل الواقعي" + تنبيه اكتمال البيانات في التقرير
// للمقارنة والتعليم فقط. لا يقترح جرعات ولا يعدّل أي قيمة في الملف الطبي.
import { MGDL_PER_MMOL } from './child-protocol.js';

export const ISPAD_URL = 'https://www.ispad.org/static/683e33fd-2575-46e6-854de074e692451e/Ch9-InsulinISPAD2022.pdf';
const H = 3600000;

// إجمالي الأنسولين الذي أُخذ فعلاً في وثيقة واحدة (وجبة + تصحيح، بدون عدّ مزدوج).
// totalDose في وثائق الوجبة يشمل التصحيح أصلاً، فنأخذه كما هو. وإلا: totalInsulin القديم، ثم أجزاء الجرعة.
export function docInsulin(x) {
  x = x || {};
  const num = v => { const q = Number(v); return Number.isFinite(q) && q > 0 ? q : 0; };
  if (num(x.totalDose)) return num(x.totalDose);
  if (num(x.totalInsulin)) return num(x.totalInsulin);
  const parts = (num(x.mealDose) || num(x.carbDose)) + num(x.correctionDose);
  if (parts) return parts;
  return num(x.dose);
}

const n = v => { const x = Number(v); return Number.isFinite(x) ? x : null; };
const r1 = v => Math.round(v * 10) / 10;
const r2 = v => Math.round(v * 100) / 100;
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;

function mmolOf(r) {
  const x = r.raw || {};
  let v = n(x.value_mmol);
  if (v === null) {
    const base = n(x.value);
    if (base === null) return null;
    v = x.unit === 'mg/dL' ? base / MGDL_PER_MMOL : base;
  }
  return v;
}
const hasReading = r => !r.doseOnly && n(r.raw?.value) !== null || n(r.raw?.value_mmol) !== null;

function mealOfSlot(slot = '') {
  if (slot.includes('BREAKFAST')) return 'breakfast';
  if (slot.includes('LUNCH')) return 'lunch';
  if (slot.includes('DINNER')) return 'dinner';
  if (slot === 'SNACK') return 'snack';
  return null;
}
const MEAL_AR = { breakfast: 'الفطار', lunch: 'الغداء', dinner: 'العشاء', snack: 'السناك' };

// وقت الجرعة: doseTime إن وُجد (HH:MM) مع التصحيح لو عدّى منتصف الليل، وإلا وقت القياس
function doseWhen(r) {
  const t = /^(\d{1,2}):(\d{2})$/.exec(String(r.raw?.doseTime || '').trim());
  if (!t) return r.when;
  const d = new Date(r.date + 'T00:00:00');
  d.setHours(+t[1], +t[2], 0, 0);
  if (d.getTime() < r.when.getTime() - 6 * H) d.setDate(d.getDate() + 1);
  return d;
}

function readingsAfter(list, from, toMs, after) {
  const lo = from.getTime() + after[0] * H, hi = from.getTime() + after[1] * H, mid = from.getTime() + ((after[0] + after[1]) / 2) * H;
  const c = list.filter(x => hasReading(x) && x.when.getTime() >= lo && x.when.getTime() <= hi);
  c.sort((a, b) => Math.abs(a.when - mid) - Math.abs(b.when - mid));
  return c[0] || null;
}


// اكتمال تسجيل يوم واحد.
// أساسي (يُستبعد اليوم من المقارنة لو ناقص): الجرعة مسجلة، والنشويات بالجرام لو مفيش أصناف وجبة.
// ثانوي (تنبيه فقط): قياس قبل كل وجبة رئيسية.
export function dayCompleteness(day, highMmol = null) {
  const primary = [], secondary = [];
  const all = Object.values(day.slots || {}).flat();
  const doseOf = x => docInsulin(x);
  if (all.length && !all.some(r => doseOf(r.raw || {}) > 0)) primary.push('لا جرعة أنسولين مسجلة لهذا اليوم');
  for (const meal of ['breakfast', 'lunch', 'dinner']) {
    const label = MEAL_AR[meal];
    const pre = (day.slots['PRE_' + meal.toUpperCase()] || []);
    const mealDocs = all.filter(r => mealOfSlot(r.slot) === meal && (r.raw?.mealSaved || (n(r.raw?.carbs) || 0) > 0 || (n(r.raw?.carbDose) || 0) > 0 || (r.raw?.mealItemsRef || []).length));
    if (!(pre.some(hasReading) || mealDocs.some(hasReading))) secondary.push(`قياس قبل ${label}`);
    for (const m of mealDocs) {
      const x = m.raw || {};
      const hasItems = (x.mealItemsRef || []).length > 0;
      if (!(n(x.carbs) > 0) && !hasItems) primary.push(`نشويات ${label} بالجرام`);
      if (hasItems || (n(x.carbs) > 0)) { if (doseOf(x) <= 0) primary.push(`جرعة ${label}`); }
    }
  }
  if (highMmol !== null) {
    const hiNoDose = all.filter(r => hasReading(r) && !String(r.slot).startsWith('POST_') && r.slot !== 'SNACK' && r.slot !== 'EXERCISE' && mmolOf(r) > highMmol && doseOf(r.raw || {}) <= 0
      && !all.some(z => z !== r && z.when - r.when >= 0 && z.when - r.when <= H && doseOf(z.raw || {}) > 0));
    if (hiNoDose.length) primary.push('قراءة مرتفعة (غير بعد الوجبة) بدون جرعة مسجلة بعدها');
  }
  return { primary: [...new Set(primary)], secondary: [...new Set(secondary)] };
}

// ---------------- الحساب ----------------
export function computeTheoryVsActual({ data, days, proto, todayISO }) {
  // الأيام ذات التسجيل الناقص تُستبعد من كل الحسابات أدناه
  const hi0 = n(proto?.limits?.high);
  const hiM = hi0 === null ? null : (proto.unit === 'mg/dL' ? hi0 / MGDL_PER_MMOL : hi0);
  const excluded = (days || []).filter(d => d.key !== todayISO).map(d => ({ key: d.key, miss: dayCompleteness(d, hiM).primary })).filter(x => x.miss.length);
  const exSet = new Set(excluded.map(x => x.key));
  const usedDays = (days || []).filter(d => d.key !== todayISO && !exSet.has(d.key)).length;

  // 1) متوسط إجمالي الجرعة اليومية الفعلي (قاعدي مؤكد + سريع مسجل)، بدون اليوم الجاري
  const tddDays = (days || []).filter(d => d.basalConfirmed && d.dailyTDD > 0 && d.key !== todayISO && !exSet.has(d.key));
  const tdd = mean(tddDays.map(d => d.dailyTDD));
  const theory = tdd ? {
    tdd: r1(tdd), n: tddDays.length,
    icr: { std: r1(500 / tdd), pre: [r1(330 / tdd), r1(250 / tdd)] },
    isf: { mmol: r2(100 / tdd), mg: Math.round(1800 / tdd), mgRes: Math.round(1500 / tdd) }
  } : null;

  // 2) المعتمد (من ملف الطفل، كما كتبه الدكتور)
  const cfRaw = n(proto?.CF);
  const cfMmol = cfRaw === null ? null : (proto.unit === 'mg/dL' ? cfRaw / MGDL_PER_MMOL : cfRaw);
  const approved = { cfMmol, cr: proto?.CR || {} };

  // 3) الواقعي: التصحيح
  const sorted = [...data].sort((a, b) => a.when - b.when);
  const corrEvents = [];
  for (const r of sorted) {
    const x = r.raw || {};
    if (exSet.has(r.date)) continue;
    const u = n(x.correctionDose);
    if (!u || u <= 0) continue;
    if ((n(x.carbs) || 0) > 0 || (n(x.carbDose) || 0) > 0) continue; // تصحيح خالص فقط
    const before = hasReading(r) ? mmolOf(r) : null;
    const t0 = doseWhen(r);
    const aft = readingsAfter(sorted.filter(z => z !== r), t0, 0, [1.5, 3.5]);
    const after = aft ? mmolOf(aft) : null;
    const ev = { id: r.id, date: r.date, time: x.time || '', units: u, before, after, afterTime: aft ? aft.when : null };
    if (before !== null && after !== null) { ev.drop = before - after; ev.perUnit = (before - after) / u; }
    corrEvents.push(ev);
  }

  // 4) الواقعي: الوجبات
  const mealEvents = [];
  for (const r of sorted) {
    const x = r.raw || {};
    const carbs = n(x.carbs) || 0;
    if (carbs <= 0 || exSet.has(r.date)) continue;
    const cd = n(x.carbDose) ?? n(x.mealDose);
    const before = hasReading(r) ? mmolOf(r) : null;
    const aft = readingsAfter(sorted.filter(z => z !== r), doseWhen(r), 0, [1.5, 3]);
    const after = aft ? mmolOf(aft) : null;
    const meal = mealOfSlot(r.slot);
    const ev = { id: r.id, date: r.date, time: x.time || '', meal, carbs, carbDose: cd && cd > 0 ? cd : null, before, after };
    if (ev.carbDose) ev.icr = carbs / ev.carbDose;
    if (before !== null && after !== null) ev.rise = after - before;
    mealEvents.push(ev);
  }

  // 5) اكتمال البيانات
  const hi = n(proto?.limits?.high);
  const hiMmol = hi === null ? null : (proto.unit === 'mg/dL' ? hi / MGDL_PER_MMOL : hi);
  const notes = [];
  const dayKeys = [...new Set((days || []).map(d => d.key))];
  const preSlots = ['PRE_BREAKFAST', 'PRE_LUNCH', 'PRE_DINNER'];
  const noPre = (days || []).filter(d => d.key !== todayISO && !preSlots.some(s => (d.slots[s] || []).length));
  if (noPre.length) notes.push({ k: 'pre', count: noPre.length, text: `${noPre.length} يوم بدون أي قياس قبل الوجبات (${noPre.slice(0, 5).map(d => d.key.slice(5)).join('، ')}${noPre.length > 5 ? '…' : ''}). القياس قبل الوجبة ضروري لحساب الجرعة والمقارنة.` });
  if (hiMmol !== null) {
    const highNoDose = sorted.filter(r => hasReading(r) && !String(r.slot).startsWith('POST_') && r.slot !== 'SNACK' && r.slot !== 'EXERCISE' && mmolOf(r) > hiMmol && !(n(r.raw?.correctionDose) > 0) && !(n(r.raw?.totalDose) > 0) && !(n(r.raw?.carbDose) > 0)
      && !sorted.some(z => z !== r && z.when - r.when >= 0 && z.when - r.when <= 1 * H && (n(z.raw?.correctionDose) > 0 || n(z.raw?.totalDose) > 0)));
    if (highNoDose.length) notes.push({ k: 'high', count: highNoDose.length, text: `${highNoDose.length} قراءة مرتفعة بدون جرعة مسجلة بعدها. لو اتاخدت جرعة لازم تتسجل، وإلا الحساب هيطلع غلط. لو ما اتاخدتش سيبها زي ما هي.` });
  }
  const noCarbDose = sorted.filter(r => (n(r.raw?.carbDose) > 0) && !(n(r.raw?.carbs) > 0));
  if (noCarbDose.length) notes.push({ k: 'carbs', count: noCarbDose.length, text: `${noCarbDose.length} جرعة وجبة بدون نشويات مسجلة. لو مفيش أصناف تفصيلية، سجّل على الأقل إجمالي النشويات بالجرام.` });
  const noBasal = (days || []).filter(d => d.key !== todayISO && !d.basalConfirmed);
  if (noBasal.length) notes.push({ k: 'basal', count: noBasal.length, text: `${noBasal.length} يوم بدون جرعة قاعدي مؤكدة، فمش داخل في متوسط الجرعة اليومية.` });
  if (!dayKeys.length) notes.push({ k: 'empty', count: 0, text: 'لا توجد بيانات في الفترة المختارة.' });

  return { theory, approved, corrEvents, mealEvents, notes, excluded, usedDays };
}

// ---------------- العرض ----------------
const box = 'background:#fff;border-radius:14px;box-shadow:var(--shadow);padding:16px;margin:16px 0;';
const th = 'padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:center;font-size:13px;background:#f8fafc;';
const td = 'padding:6px 8px;border-bottom:1px solid #f1f5f9;text-align:center;font-size:13px;';
const fmt = (v, d = 1) => v === null || v === undefined || !Number.isFinite(v) ? '—' : String(Math.round(v * 10 ** d) / 10 ** d);

export function renderTheoryVsActual(el, ctx) {
  if (!el) return;
  const { unit } = ctx;
  const res = computeTheoryVsActual(ctx);
  const mg = unit === 'mg/dL';
  const toU = v => v === null || v === undefined ? null : (mg ? v * MGDL_PER_MMOL : v);
  const dd = mg ? 0 : 1;
  const { theory, approved, corrEvents, mealEvents, notes, excluded, usedDays } = res;

  const isfTheory = theory ? (mg ? `${theory.isf.mg} <span style="color:#64748b">(للأكثر مقاومة: ${theory.isf.mgRes})</span>` : `${theory.isf.mmol}`) : '—';
  const icrTheory = theory ? `${theory.icr.std} <span style="color:#64748b">(صغار السن: ${theory.icr.pre[0]} / ${theory.icr.pre[1]})</span>` : '—';
  const cfAppr = approved.cfMmol === null ? '—' : fmt(toU(approved.cfMmol), mg ? 0 : 1);
  const crAppr = Object.entries(MEAL_AR).map(([k, l]) => approved.cr[k] ? `${l}: ${approved.cr[k]}` : null).filter(Boolean).join(' | ') || '—';

  // الهدف حسب الوزن: إرشاد ISPAD العام لإجمالي الجرعة اليومية للأطفال قبل البلوغ (0.7–1.0 وحدة/كجم/يوم) — للمقارنة فقط
  const wKg = n(ctx.proto?.weightKg);
  const tddTarget = wKg
    ? 'حوالي ' + fmt(wKg * 0.7, 1) + '–' + fmt(wKg * 1.0, 1) + ' وحدة/يوم<br><small>الوزن المسجل ' + wKg + ' كجم × 0.7–1.0 وحدة/كجم (إرشاد ISPAD العام، والطبيب يحدد الهدف الفعلي)</small>'
    : 'غير متاح: الوزن غير مسجل<br><small>سجّل الوزن في ملف الطفل ليظهر الهدف حسب الوزن</small>';
  const goalCell = (appr, theoryHtml) =>
    (appr !== '—' ? '<b>' + appr + '</b> <small>(ملف الطفل)</small>' : 'غير مسجل في ملف الطفل') + '<br><small>تقدير ISPAD: ' + theoryHtml + '</small>';

  const cp = corrEvents.filter(e => e.perUnit !== undefined).map(e => e.perUnit);
  const medPer = median(cp);
  const ip = mealEvents.filter(e => e.icr !== undefined).map(e => e.icr);
  const rs = mealEvents.filter(e => e.rise !== undefined).map(e => e.rise);

  const maxDet = ctx.print ? 4 : Infinity;
  const truncNote = (list, label) => list.length > maxDet ? `<div style="font-size:11px;color:#64748b;margin-top:3px;">يُعرض أول ${maxDet} ${label} في الطباعة — القائمة الكاملة على شاشة التقارير.</div>` : '';
  const corrRows = corrEvents.slice(0, maxDet).map(e => `<tr><td style="${td}">${e.date} ${e.time}</td><td style="${td}">${e.units}</td><td style="${td}">${fmt(toU(e.before), dd)}</td><td style="${td}">${fmt(toU(e.after), dd)}</td><td style="${td}">${e.perUnit === undefined ? 'لا قياس بعد 2–3 س' : fmt(toU(e.perUnit), dd)}</td></tr>`).join('');
  const mealRows = mealEvents.slice(0, maxDet).map(e => `<tr><td style="${td}">${e.date} ${e.time}</td><td style="${td}">${MEAL_AR[e.meal] || '—'}</td><td style="${td}">${fmt(e.carbs, 0)}</td><td style="${td}">${e.carbDose ?? '—'}</td><td style="${td}">${e.icr === undefined ? '—' : fmt(e.icr, 1)}</td><td style="${td}">${e.rise === undefined ? '—' : fmt(toU(e.rise), dd)}</td></tr>`).join('');

  const noteHtml = notes.length
    ? `<ul style="margin:6px 0 0 0;padding-inline-start:20px;line-height:1.9;">${notes.map(x => `<li>${x.text}</li>`).join('')}</ul>`
    : '<div style="color:#166534;">✅ لا توجد ملاحظات: القياسات قبل الوجبات والجرعات والنشويات مسجلة في الفترة.</div>';

  el.innerHTML = `
  <div style="${box}">
    <h3 style="margin:0 0 6px 0;">📐 الهدف مقابل الواقعي (للمقارنة والتعليم فقط)</h3>
    <div style="background:#fef3c7;border:1px solid #fcd34d;border-radius:10px;padding:8px 12px;font-size:13px;margin-bottom:10px;">
      هذا القسم مقارنة تعليمية ولمناقشة الدكتور، وليس توصية بجرعة. لا يغيّر أي قيمة في ملف الطفل. الجرعات المعتمدة هي التي كتبها الدكتور.
      المرجع: <a href="ispad-reference.html" target="_blank" rel="noopener">صفحة مرجع ISPAD</a>.
    </div>
    <div style="background:${excluded.length ? '#fee2e2' : '#f0fdf4'};border:1px solid ${excluded.length ? '#fca5a5' : '#bbf7d0'};border-radius:10px;padding:8px 12px;font-size:13px;margin-bottom:10px;">
      الأيام المستخدمة في الحساب: <b>${usedDays}</b>${excluded.length ? ` | الأيام المستبعدة لأن تسجيلها ناقص: <b>${excluded.length}</b> (${excluded.slice(0, 8).map(x => x.key.slice(5) + ': ' + x.miss.join('، ')).join(' / ')}${excluded.length > 8 ? '…' : ''})` : ''}
    </div>
    <div style="overflow-x:auto;">
    <table style="width:100%;border-collapse:collapse;min-width:520px;">
      <thead><tr><th style="${th}"></th><th style="${th}">الهدف</th><th style="${th}">الواقعي (من التسجيل)</th></tr></thead>
      <tbody>
        <tr><td style="${td}"><b>إجمالي الجرعة اليومية</b></td><td style="${td}">${tddTarget}</td><td style="${td}">${theory ? theory.tdd + ' وحدة (متوسط ' + theory.n + ' يوم)' : 'لا أيام مكتملة'}</td></tr>
        <tr><td style="${td}"><b>معامل الكارب</b> (جم لكل وحدة)</td><td style="${td}">${goalCell(crAppr, icrTheory)}</td><td style="${td}">${ip.length ? fmt(median(ip), 1) + ' (وسيط ' + ip.length + ' وجبة)' : 'لا وجبات بجرعة وكارب مسجلين'}</td></tr>
        <tr><td style="${td}"><b>معامل التصحيح</b> (${mg ? 'مجم/دل' : 'مليمول'} لكل وحدة)</td><td style="${td}">${goalCell(cfAppr, isfTheory)}</td><td style="${td}">${medPer === null ? 'لا تصحيحات بقياس بعدها' : fmt(toU(medPer), dd) + ' (وسيط ' + cp.length + ' تصحيح)'}</td></tr>
        <tr><td style="${td}"><b>ارتفاع بعد الوجبة</b> (بعد 1.5–3 س)</td><td style="${td}">—</td><td style="${td}">${rs.length ? fmt(toU(median(rs)), dd) + ' (وسيط ' + rs.length + ' وجبة)' : '—'}</td></tr>
      </tbody>
    </table></div>
    <div style="font-size:12px;color:#64748b;margin-top:6px;line-height:1.7;">
      الهدف هو المكتوب في ملف الطفل أو إرشاد ISPAD العام (حسب الوزن أو متوسط الجرعة اليومية)، وهو للمقارنة والمناقشة مع الطبيب فقط وليس توصية بجرعة. الواقعي يتأثر بالأكل والنشاط والقاعدي والتأخر في القياس، فهو تقريب وليس قياساً دقيقاً. التصحيح الخالص فقط (بدون وجبة) يدخل الحساب.
    </div>
    ${corrRows ? `<h4 style="margin:14px 0 6px;">التصحيحات المسجلة</h4><div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;min-width:480px;"><thead><tr><th style="${th}">الوقت</th><th style="${th}">الوحدات</th><th style="${th}">قبل</th><th style="${th}">بعد 2–3 س</th><th style="${th}">الانخفاض لكل وحدة</th></tr></thead><tbody>${corrRows}</tbody></table></div>${truncNote(corrEvents, 'تصحيحات')}` : ''}
    ${mealRows ? `<h4 style="margin:14px 0 6px;">الوجبات المسجلة بنشويات</h4><div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;min-width:520px;"><thead><tr><th style="${th}">الوقت</th><th style="${th}">الوجبة</th><th style="${th}">نشويات (جم)</th><th style="${th}">جرعة الوجبة</th><th style="${th}">جم/وحدة</th><th style="${th}">الارتفاع بعدها</th></tr></thead><tbody>${mealRows}</tbody></table></div>${truncNote(mealEvents, 'وجبات')}` : ''}
  </div>
  <div style="${box}border:1px solid ${notes.length ? '#fdba74' : '#bbf7d0'};">
    <h3 style="margin:0 0 4px 0;">🧾 اكتمال البيانات</h3>
    <div style="font-size:13px;color:#475569;">لحساب صحيح لازم تكون القياسات قبل الوجبات مسجلة، وأي جرعة بعد قراءة مرتفعة تكون مسجلة، وأي وجبة لها نشويات بالجرام على الأقل.</div>
    ${noteHtml}
  </div>`;
}

// ---------------- المقارنة اليومية لآخر 7 أيام (للطبيب) ----------------
// جدول إضافي: صف لكل يوم، بدون تفاصيل وجبات. الهدف محسوب من معاملات ملف الطفل
// (أو قواعد 500/100 التقديرية مع علامة "تقديري")، والواقعي من التسجيل. ليس توصية بجرعة.
export function renderDailyComparison(el, ctx) {
  if (!el) return;
  const { data, days, proto, unit, todayISO } = ctx;
  const mg = unit === 'mg/dL';
  const toU = v => v === null || v === undefined ? null : (mg ? v * MGDL_PER_MMOL : v);
  const dd = mg ? 0 : 1;

  const t0 = n(proto?.limits?.target);
  const tgtMmol = !(t0 > 0) ? 8.0 : (proto.unit === 'mg/dL' ? t0 / MGDL_PER_MMOL : t0);
  const lo0 = n(proto?.limits?.low), hi0 = n(proto?.limits?.high);
  const loM = !(lo0 > 0) ? 3.9 : (proto.unit === 'mg/dL' ? lo0 / MGDL_PER_MMOL : lo0);
  const hiM = !(hi0 > 0) ? 10.0 : (proto.unit === 'mg/dL' ? hi0 / MGDL_PER_MMOL : hi0);
  const cfRaw = n(proto?.CF);
  const cfFile = cfRaw === null ? null : (proto.unit === 'mg/dL' ? cfRaw / MGDL_PER_MMOL : cfRaw);
  const crFile = proto?.CR || {};

  // متوسط الجرعة اليومية من الأيام المكتملة (للتقدير 500/100 عند غياب المعاملات)
  const tddDays = (days || []).filter(d => d.key !== todayISO && d.basalConfirmed && d.dailyTDD > 0);
  const tddAvg = mean(tddDays.map(d => d.dailyTDD));
  const icrEst = tddAvg ? r1(500 / tddAvg) : null;
  const isfEst = tddAvg ? r2(100 / tddAvg) : null;
  let estUsed = false;

  const week = (days || []).filter(d => d.key !== todayISO).slice(-7);
  if (!week.length) { el.innerHTML = ''; return; }

  const rowsHtml = week.map(d => {
    let rowEst = false;
    const rows = (data || []).filter(r => r.date === d.key);
    const carbs = r1(rows.reduce((a, r) => a + (n(r.raw?.carbs) || 0), 0));
    const actMeal = r1(rows.reduce((a, r) => a + (n(r.raw?.carbDose) ?? n(r.raw?.mealDose) ?? 0), 0));
    const actCorr = r1(rows.reduce((a, r) => a + (n(r.raw?.correctionDose) || 0), 0));
    const actBolus = d.dailyBolus ? r1(d.dailyBolus) : (actMeal + actCorr ? r1(actMeal + actCorr) : 0);

    // هدف الوجبات: كارب كل وجبة ÷ معاملها (أو التقدير)
    let tMeal = null;
    for (const r of rows) {
      const c = n(r.raw?.carbs);
      if (!(c > 0)) continue;
      const meal = mealOfSlot(r.slot);
      let icr = meal ? n(crFile[meal]) : null;
      if (icr === null) { icr = icrEst; estUsed = true; rowEst = true; }
      if (icr === null || !(icr > 0)) continue;
      tMeal = (tMeal || 0) + c / icr;
    }
    // هدف التصحيح: (السكر قبل الوجبة − الهدف) ÷ معامل التصحيح
    let tCorr = null;
    for (const r of rows) {
      if (!String(r.slot).startsWith('PRE_')) continue;
      if (!hasReading(r)) continue;
      const g = mmolOf(r);
      if (g === null || g <= tgtMmol) continue;
      let cf = cfFile;
      if (cf === null) { cf = isfEst; estUsed = true; rowEst = true; }
      if (cf === null || !(cf > 0)) continue;
      tCorr = (tCorr || 0) + (g - tgtMmol) / cf;
    }
    const tTot = (tMeal !== null || tCorr !== null) ? r1((tMeal || 0) + (tCorr || 0)) : null;

    const gs = rows.filter(hasReading).map(mmolOf).filter(v => v !== null);
    const lows = gs.filter(v => v < loM).length;
    const highs = gs.filter(v => v > hiM).length;
    const avg = gs.length ? fmt(toU(mean(gs)), dd) : '—';

    const miss = dayCompleteness(d, hiM).primary;
    const ex = miss.length > 0;
    const dim = ex ? ' style="opacity:.55;"' : '';
    const star = rowEst ? '*' : '';
    const status = ex ? ('<span style="color:#b91c1c;">خارج المقارنة: ' + miss.join('، ') + '</span>') : '<span style="color:#166534;">مكتمل ✅</span>';

    return `<tr${dim}><td style="${td}">${d.key.slice(5)}</td><td style="${td}">${carbs || '—'}</td>`
      + `<td style="${td}">${ex || tMeal === null ? '—' : r1(tMeal) + star}</td><td style="${td}">${actMeal || '—'}</td>`
      + `<td style="${td}">${ex || tCorr === null ? '—' : r1(tCorr) + star}</td><td style="${td}">${actCorr || '—'}</td>`
      + `<td style="${td}"><b>${ex || tTot === null ? '—' : tTot + star}</b> / ${actBolus || '—'}</td>`
      + `<td style="${td}">${d.basalConfirmed ? r1(d.dailyBasal) : 'غير مؤكدة'}</td>`
      + `<td style="${td}">${lows ? '<span style="color:#b91c1c;">' + lows + '</span>' : '0'} / ${highs ? '<span style="color:#b45309;">' + highs + '</span>' : '0'}</td>`
      + `<td style="${td}">${avg}</td><td style="${td};font-size:11px;">${status}</td></tr>`;
  }).join('');

  el.innerHTML = `
  <div style="${box}">
    <h3 style="margin:0 0 6px 0;">📅 المقارنة اليومية — آخر 7 أيام (للطبيب)</h3>
    <div style="background:#fef3c7;border:1px solid #fcd34d;border-radius:10px;padding:8px 12px;font-size:13px;margin-bottom:10px;">
      مقارنة تعليمية تساعد الدكتور في القرار، وليست توصية بجرعة ولا تغيّر أي قيمة في ملف الطفل.
      الهدف محسوب من معاملات ملف الطفل (معامل الكارب لكل وجبة، ومعامل التصحيح مقابل هدف ${fmt(toU(tgtMmol), dd)} ${mg ? 'مجم/دل' : 'مليمول'}).
    </div>
    <div style="overflow-x:auto;">
    <table style="width:100%;border-collapse:collapse;min-width:640px;">
      <thead><tr>
        <th style="${th}">اليوم</th><th style="${th}">كارب (جم)</th>
        <th style="${th}">هدف الوجبات</th><th style="${th}">واقعي الوجبات</th>
        <th style="${th}">هدف التصحيح</th><th style="${th}">واقعي التصحيح</th>
        <th style="${th}">إجمالي السريع هدف/واقعي</th><th style="${th}">قاعدي (تريسيبا)</th>
        <th style="${th}">تحت ${fmt(toU(loM), dd)} / فوق ${fmt(toU(hiM), dd)}</th><th style="${th}">متوسط السكر</th><th style="${th}">الحالة</th>
      </tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table></div>
    <div style="font-size:12px;color:#64748b;margin-top:6px;line-height:1.7;">
      ${estUsed ? '* تقديري: المعامل غير مسجل في ملف الطفل، فحُسب بقاعدة 500 ÷ الجرعة اليومية للكارب و100 ÷ الجرعة اليومية للتصحيح (بالمليمول). ' : ''}
      الأيام ناقصة التسجيل تظهر باهتة وخارج المقارنة. هدف التصحيح يُحسب من قراءات قبل الوجبات فقط.
    </div>
  </div>`;
}

// محوّل لصفحة الطباعة: وثائق القياس الخام -> نفس شكل صفوف/أيام التقرير على الشاشة
export function adaptRawDocs(docs) {
  return (docs || []).map((x, i) => ({
    id: x.id || String(i), date: x.date,
    when: x.when && x.when.toDate ? x.when.toDate() : new Date((x.date || '') + 'T' + (x.time || '00:00') + ':00'),
    slot: x.normalizedSlot || x.slotKey || x.slot || 'OTHER', doseOnly: !!x.doseOnly, raw: x
  }));
}
export function daysFromRows(rows, basalMap, dates) {
  const doseOf = r => docInsulin(r.raw);
  return (dates || []).map(k => {
    const mine = rows.filter(r => r.date === k);
    const slots = {};
    mine.forEach(r => { (slots[r.slot] = slots[r.slot] || []).push(r); });
    const basalConfirmed = basalMap[k] != null;
    const bolus = mine.reduce((a, r) => a + doseOf(r), 0);
    return { key: k, slots, basalConfirmed, dailyBasal: basalConfirmed ? basalMap[k] : 0, dailyBolus: bolus, dailyTDD: basalConfirmed ? r1((basalMap[k] || 0) + bolus) : 0, _n: mine.length };
  });
}
