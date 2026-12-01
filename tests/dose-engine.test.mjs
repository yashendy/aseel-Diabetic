// اختبارات محرك الجرعات (dose-engine.js) - قراءة فقط، لا تغيّر أي كود حي
// التشغيل:  node tests/dose-engine.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// dose-engine يستورد child-protocol بمسار نسبي، فنحمّل الوحدتين عبر data: URL
// (يعمل على أي إصدار Node دون إعداد package.json) ونستبدل سطر الاستيراد فقط داخل الذاكرة.
const here = dirname(fileURLToPath(import.meta.url));
const read = f => readFileSync(join(here, '..', 'js', f), 'utf8');
const dataUrl = s => 'data:text/javascript;base64,' + Buffer.from(s).toString('base64');
const protoUrl = dataUrl(read('child-protocol.js'));
const engineSrc = read('dose-engine.js').replace(/from\s+['"]\.\/child-protocol\.js['"]/, `from '${protoUrl}'`);
assert.ok(engineSrc.includes(protoUrl.slice(0, 40)), 'استبدال الاستيراد فشل: تغيّر شكل سطر import في dose-engine.js');
const E = await import(dataUrl(engineSrc));
const { convert, glucoseState, glucoseFields, extractDoseEntries, calcIOB, calcBolus, roundToStep, getTherapy, MGDL_PER_MMOL } = E;

let passed = 0;
const t = (name, fn) => { try { fn(); passed++; } catch (e) { console.error('✗', name, '\n ', e.message); process.exitCode = 1; } };
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
const hasAlert = (r, level, frag) => r.alerts.some(a => (!level || a.level === level) && a.text.includes(frag));

// ---- بروتوكولات اختبار (عبر getTherapy الحقيقي حتى يُختبر التكامل مع child-protocol) ----
const mmolChild = (over = {}) => ({
  glucoseUnit: 'mmol/L', cr: { breakfast: 11, lunch: 10, dinner: 12, snack: 12 }, cf: 3,
  glucose_limits: { target: 6 }, insulinStep: 0.5, maxDose: 20, hypoCarbs: 15, diaHours: 4, ...over
});
const mgdlChild = (over = {}) => ({
  glucoseUnit: 'mg/dL', cr: { breakfast: 15, lunch: 15, dinner: 15, snack: 15 }, cf: 50,
  glucose_limits: { target: 110 }, insulinStep: 1, maxDose: 15, ...over
});
const T = (c = mmolChild()) => getTherapy(c);

// ================= convert / ثابت التحويل =================
t('MGDL_PER_MMOL = 18.0182', () => assert.equal(MGDL_PER_MMOL, 18.0182));
t('convert: نفس الوحدة أو وحدة ناقصة ترجع القيمة كما هي', () => {
  assert.equal(convert(5, 'mmol/L', 'mmol/L'), 5);
  assert.equal(convert(5, null, 'mmol/L'), 5);
  assert.equal(convert(5, 'mg/dL', undefined), 5);
});
t('convert: mg/dL <-> mmol/L', () => {
  near(convert(180.182, 'mg/dL', 'mmol/L'), 10, 1e-9);
  near(convert(10, 'mmol/L', 'mg/dL'), 180.182, 1e-9);
  near(convert(convert(7.3, 'mmol/L', 'mg/dL'), 'mg/dL', 'mmol/L'), 7.3, 1e-12);
});

// ================= roundToStep =================
t('roundToStep: صفر/سالب/غير رقم = 0', () => {
  assert.equal(roundToStep(0), 0); assert.equal(roundToStep(-3), 0);
  assert.equal(roundToStep(NaN), 0); assert.equal(roundToStep(undefined), 0);
});
t('roundToStep: تدرج 0.5 / 1 / 0.1', () => {
  assert.equal(roundToStep(4.7, 0.5), 4.5); assert.equal(roundToStep(4.8, 0.5), 5);
  assert.equal(roundToStep(2.24, 0.5), 2); assert.equal(roundToStep(2.25, 0.5), 2.5);
  assert.equal(roundToStep(4.7, 1), 5); assert.equal(roundToStep(4.4, 1), 4);
  assert.equal(roundToStep(4.73, 0.1), 4.7); assert.equal(roundToStep(0.36, 0.1), 0.4);
  assert.equal(roundToStep(0.2, 0.5), 0); assert.equal(roundToStep(0.3, 0.5), 0.5);
});

// ================= glucoseState (الحدود الرسمية ISPAD/ADA: < و> صارمة، والقيمة على الحد في الفئة الأخف) =================
t('glucoseState mmol/L: كل الحدود', () => {
  const L = T().limits;   // critLow 3.0, low 3.9, high 10, critHigh 13.9
  assert.deepEqual([L.critLow, L.low, L.high, L.critHigh], [3.0, 3.9, 10.0, 13.9]);
  assert.equal(glucoseState(3.0, L).key, 'low', '3.0 بالضبط = هبوط (<3.0 حرج)');
  assert.equal(glucoseState(2.1, L).key, 'critLow');
  assert.equal(glucoseState(3.1, L).key, 'low');
  assert.equal(glucoseState(3.89, L).key, 'low');
  assert.equal(glucoseState(3.9, L).key, 'ok');
  assert.equal(glucoseState(10.0, L).key, 'ok');
  assert.equal(glucoseState(10.1, L).key, 'high');
  assert.equal(glucoseState(13.8, L).key, 'high');
  assert.equal(glucoseState(13.9, L).key, 'high', '13.9 بالضبط = ارتفاع (>13.9 حرج)');
  assert.equal(glucoseState(14.0, L).key, 'critHigh');
});
t('glucoseState mg/dL: كل الحدود', () => {
  const L = T(mgdlChild()).limits;
  assert.deepEqual([L.critLow, L.low, L.high, L.critHigh], [54, 70, 180, 250]);
  assert.equal(glucoseState(53.9, L).key, 'critLow');
  assert.equal(glucoseState(54, L).key, 'low', '54 بالضبط = هبوط (<54 حرج)');
  assert.equal(glucoseState(55, L).key, 'low');
  assert.equal(glucoseState(70, L).key, 'ok');
  assert.equal(glucoseState(180, L).key, 'ok');
  assert.equal(glucoseState(181, L).key, 'high');
  assert.equal(glucoseState(250, L).key, 'high', '250 بالضبط = ارتفاع (>250 حرج)');
  assert.equal(glucoseState(251, L).key, 'critHigh');
});
t('glucoseState: النص العربي والألوان', () => {
  const L = T().limits;
  assert.equal(glucoseState(2, L).text, 'هبوط حرج'); assert.equal(glucoseState(3.5, L).text, 'هبوط');
  assert.equal(glucoseState(6, L).text, 'في النطاق'); assert.equal(glucoseState(11, L).text, 'ارتفاع');
  assert.equal(glucoseState(15, L).text, 'ارتفاع حرج');
  assert.equal(glucoseState(2, L).dot, 'danger'); assert.equal(glucoseState(3.5, L).dot, 'warn'); assert.equal(glucoseState(6, L).dot, 'ok');
});
t('glucoseState: حدود مخصصة للطفل تُحترم', () => {
  const th = T(mmolChild({ glucose_limits: { target: 6, low: 4.4, high: 8.0 } }));
  assert.equal(glucoseState(4.2, th.limits).key, 'low');
  assert.equal(glucoseState(8.5, th.limits).key, 'high');
});

// ================= glucoseFields =================
t('glucoseFields: نفس الوحدة (mmol/L)', () => {
  const f = glucoseFields(5.5, 'mmol/L', T());
  assert.equal(f.value, 5.5); assert.equal(f.unit, 'mmol/L'); assert.equal(f.normalizedValue, 5.5);
  assert.equal(f.value_mgdl, 99.1); assert.equal(f.value_mmol, 5.5); assert.equal(f.state, 'في النطاق');
});
t('glucoseFields: قراءة mg/dL لطفل بوحدة mmol/L', () => {
  const f = glucoseFields(100, 'mg/dL', T());
  assert.equal(f.value_mgdl, 100); assert.equal(f.value_mmol, 5.55); assert.equal(f.normalizedValue, 5.55);
  assert.equal(f.state, 'في النطاق');
});
t('glucoseFields: قراءة mmol/L لطفل بوحدة mg/dL + حالة هبوط', () => {
  const f = glucoseFields(2.9, 'mmol/L', T(mgdlChild()));
  assert.equal(f.value_mgdl, 52.3); assert.equal(f.normalizedValue, 52.25); assert.equal(f.state, 'هبوط حرج');
});
t('glucoseFields: قيمة نصية تتحول لرقم', () => {
  const f = glucoseFields('7.2', 'mmol/L', T());
  assert.equal(f.value, 7.2); assert.equal(f.value_mgdl, 129.7);
});

// ================= extractDoseEntries =================
t('extractDoseEntries: totalDose ثم correctionDose، وتجاهل الصفر', () => {
  const when = new Date(2026, 0, 5, 12, 0);
  const r = extractDoseEntries([
    { when, totalDose: 4 }, { when, correctionDose: 1.5 }, { when, totalDose: 0, correctionDose: 2 },
    { when, totalDose: 0 }, { when }, { when, totalDose: 'abc' }
  ]);
  assert.deepEqual(r.map(e => e.units), [4, 1.5, 2]);
});
t('extractDoseEntries: doseTime + date يغلب when (وقت محلي)', () => {
  const r = extractDoseEntries([{ date: '2026-03-10', doseTime: '13:30', when: new Date(2000, 0, 1), totalDose: 3 }]);
  const w = r[0].when;
  assert.deepEqual([w.getFullYear(), w.getMonth(), w.getDate(), w.getHours(), w.getMinutes()], [2026, 2, 10, 13, 30]);
});
t('extractDoseEntries: صيغ when (Timestamp.toDate / seconds / نص) وتجاهل الناقص', () => {
  const base = new Date(2026, 5, 1, 8, 0);
  const r = extractDoseEntries([
    { when: { toDate: () => base }, totalDose: 1 },
    { when: { seconds: Math.floor(base.getTime() / 1000) }, totalDose: 2 },
    { when: base.toISOString(), totalDose: 3 },
    { when: 'تاريخ غلط', totalDose: 4 }, { totalDose: 5 }
  ]);
  assert.deepEqual(r.map(e => e.units), [1, 2, 3]);
  r.forEach(e => assert.equal(e.when.getTime(), base.getTime()));
});

// ================= calcIOB (تلاشي خطي) =================
const at = new Date(2026, 0, 5, 12, 0);
const ago = h => new Date(at.getTime() - h * 3600e3);
t('calcIOB: بلا جرعات = 0', () => assert.equal(calcIOB([], at), 0));
t('calcIOB: تلاشي خطي على 4 ساعات', () => {
  assert.equal(calcIOB([{ when: ago(0), units: 4 }], at), 4);
  assert.equal(calcIOB([{ when: ago(1), units: 4 }], at), 3);
  assert.equal(calcIOB([{ when: ago(2), units: 4 }], at), 2);
  assert.equal(calcIOB([{ when: ago(3), units: 4 }], at), 1);
});
t('calcIOB: منتهية المفعول (>= DIA) أو مستقبلية تُتجاهل', () => {
  assert.equal(calcIOB([{ when: ago(4), units: 4 }], at), 0);
  assert.equal(calcIOB([{ when: ago(9), units: 4 }], at), 0);
  assert.equal(calcIOB([{ when: ago(-1), units: 4 }], at), 0);
});
t('calcIOB: DIA مخصص والجمع والتقريب لخانتين', () => {
  assert.equal(calcIOB([{ when: ago(1), units: 3 }], at, 3), 2);
  assert.equal(calcIOB([{ when: ago(1), units: 4 }, { when: ago(3), units: 2 }, { when: ago(5), units: 9 }], at), 3.5);
  assert.equal(calcIOB([{ when: ago(1), units: 1 }], at, 3), 0.67);
});

// ================= calcBolus: المعادلة والتقريب =================
t('calcBolus: كارب + تصحيح (mmol/L)', () => {
  const r = calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', bg: 9, bgUnit: 'mmol/L', carbs: 50 });
  assert.equal(r.carbDose, 5); near(r.correction, 1); assert.equal(r.rawDose, 6); assert.equal(r.finalDose, 6);
  assert.equal(r.blocked, null); assert.equal(r.isHypo, false); assert.equal(r.capped, false); assert.equal(r.cr, 10);
});
t('calcBolus: mg/dL بنفس المعادلة', () => {
  const r = calcBolus({ therapy: T(mgdlChild()), slotKey: 'PRE_DINNER', bg: 210, bgUnit: 'mg/dL', carbs: 60 });
  assert.equal(r.carbDose, 4); assert.equal(r.correction, 2); assert.equal(r.finalDose, 6);
});
t('calcBolus: قراءة بوحدة تختلف عن وحدة الطفل تتحول أولاً', () => {
  const r = calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', bg: 162, bgUnit: 'mg/dL', carbs: 0 });   // 8.99 mmol/L
  near(r.effectiveBg, 162 / 18.0182, 1e-9); near(r.correction, (162 / 18.0182 - 6) / 3, 1e-9);
});
t('calcBolus: تقريب لتدرج القلم 0.5 و1 و0.1', () => {
  assert.equal(calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', carbs: 47 }).finalDose, 4.5);
  assert.equal(calcBolus({ therapy: T(mmolChild({ insulinStep: 1 })), slotKey: 'PRE_LUNCH', carbs: 47 }).finalDose, 5);
  assert.equal(calcBolus({ therapy: T(mmolChild({ insulinStep: 0.1 })), slotKey: 'PRE_LUNCH', carbs: 47 }).finalDose, 4.7);
});
t('calcBolus: خصم IOB، ولا يصبح سالباً', () => {
  const r = calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', bg: 9, bgUnit: 'mmol/L', carbs: 50, iob: 2 });
  assert.equal(r.iobUsed, 2); assert.equal(r.rawDose, 4); assert.equal(r.finalDose, 4);
  assert.ok(hasAlert(r, 'info', 'أنسولين نشط'));
  const r2 = calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', bg: 9, bgUnit: 'mmol/L', carbs: 10, iob: 50 });
  assert.ok(r2.rawDose < 0); assert.equal(r2.finalDose, 0);
  assert.equal(calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', carbs: 30, iob: -5 }).iobUsed, 0);
});
t('calcBolus: كل وجبة بنسبتها (فطار 11 / غداء 10 / عشاء 12 / سناك 12)', () => {
  const d = slot => calcBolus({ therapy: T(), slotKey: slot, carbs: 60 }).carbDose;
  near(d('PRE_BREAKFAST'), 60 / 11); near(d('POST_LUNCH'), 6); near(d('PRE_DINNER'), 5); near(d('SNACK'), 5);
});

// ================= التصحيح العكسي =================
t('calcBolus: تصحيح عكسي يخصم من جرعة الأكل', () => {
  const r = calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', bg: 4.5, bgUnit: 'mmol/L', carbs: 30 });
  near(r.correction, -0.5); assert.equal(r.negativeCorrection, true); assert.equal(r.rawDose, 2.5); assert.equal(r.finalDose, 2.5);
  assert.ok(hasAlert(r, 'info', 'تصحيح عكسي'));
});
t('calcBolus: تصحيح عكسي أكبر من الأكل -> 0 (لا جرعة سالبة) وليس هبوطاً', () => {
  const r = calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', bg: 4.0, bgUnit: 'mmol/L', carbs: 0 });
  assert.equal(r.isHypo, false); assert.equal(r.negativeCorrection, true); assert.ok(r.rawDose < 0); assert.equal(r.finalDose, 0);
});
t('calcBolus: قراءة عند الهدف تماماً لا تصحيح ولا تصحيح عكسي', () => {
  const r = calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', bg: 6, bgUnit: 'mmol/L', carbs: 20 });
  assert.equal(r.correction, 0); assert.equal(r.negativeCorrection, false); assert.equal(r.finalDose, 2);
});

// ================= أولوية الهبوط =================
t('calcBolus: هبوط -> لا أنسولين + تنبيه كارب الطوارئ', () => {
  const r = calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', bg: 3.5, bgUnit: 'mmol/L', carbs: 60 });
  assert.equal(r.isHypo, true); assert.equal(r.finalDose, 0); assert.equal(r.carbDose, 0); assert.equal(r.blocked, null);
  assert.ok(hasAlert(r, 'danger', 'هبوط')); assert.ok(hasAlert(r, 'danger', '15 جم'));
});
t('calcBolus: هبوط حتى مع نقص CR/CF/target', () => {
  const th = T(mmolChild({ cr: {}, cf: undefined, glucose_limits: {} }));
  assert.ok(th.missingKeys.includes('cf') && th.missingKeys.includes('target') && th.missingKeys.includes('cr.lunch'));
  const r = calcBolus({ therapy: th, slotKey: 'PRE_LUNCH', bg: 3.0, bgUnit: 'mmol/L', carbs: 40 });
  assert.equal(r.isHypo, true); assert.equal(r.blocked, null); assert.equal(r.finalDose, 0);
});
t('calcBolus: حد الهبوط بالضبط (3.9) ليس هبوطاً، وتحته هبوط (mmol/L و mg/dL)', () => {
  assert.equal(calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', bg: 3.9, bgUnit: 'mmol/L' }).isHypo, false);
  assert.equal(calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', bg: 3.8, bgUnit: 'mmol/L' }).isHypo, true);
  assert.equal(calcBolus({ therapy: T(mgdlChild()), slotKey: 'PRE_LUNCH', bg: 70, bgUnit: 'mg/dL' }).isHypo, false);
  assert.equal(calcBolus({ therapy: T(mgdlChild()), slotKey: 'PRE_LUNCH', bg: 69, bgUnit: 'mg/dL' }).isHypo, true);
});
t('calcBolus: هبوط بقراءة وحدتها تختلف عن وحدة الطفل', () => {
  assert.equal(calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', bg: 60, bgUnit: 'mg/dL' }).isHypo, true);   // 3.33 mmol/L
});
t('calcBolus: سهم الحساس يخلق هبوطاً متوقعاً حتى لو القراءة نفسها فوق الحد', () => {
  const r = calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', bg: 4.2, bgUnit: 'mmol/L', carbs: 30, trend: -18 });
  assert.equal(r.isHypo, true); assert.equal(r.finalDose, 0); near(r.effectiveBg, 4.2 - 18 / 18.0182, 1e-9);
});
t('calcBolus: سهم صاعد يرفع القيمة الفعالة', () => {
  const r = calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', bg: 8, bgUnit: 'mmol/L', trend: 18 });
  near(r.effectiveBg, 8 + 18 / 18.0182, 1e-9); assert.ok(!hasAlert(r, null, 'سهم هبوط'));
});
t('calcBolus: سهم هبوط يخفض التصحيح وينبّه (بدون هبوط)', () => {
  const r = calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', bg: 8, bgUnit: 'mmol/L', trend: -18 });
  assert.equal(r.isHypo, false); near(r.correction, (8 - 18 / 18.0182 - 6) / 3, 1e-9);
  assert.ok(hasAlert(r, 'warn', 'سهم هبوط'));
});
t('calcBolus: هبوط مع وحدة سكر ناقصة لا يُعلَّم هبوطاً بل يُحجب (سلوك حالي موثّق)', () => {
  const th = T(mmolChild({ glucoseUnit: undefined }));
  assert.ok(th.missingKeys.includes('glucoseUnit'));
  const r = calcBolus({ therapy: th, slotKey: 'PRE_LUNCH', bg: 3.0, bgUnit: 'mmol/L', carbs: 30 });
  assert.equal(r.isHypo, false); assert.ok(r.blocked); assert.equal(r.finalDose, 0);
});

// ================= منع التخمين (blocked) =================
t('calcBolus: CR ناقص للوجبة + كارب -> blocked ولا جرعة', () => {
  const th = T(mmolChild({ cr: { breakfast: 11, dinner: 12, snack: 12 } }));   // بدون غداء
  const r = calcBolus({ therapy: th, slotKey: 'PRE_LUNCH', carbs: 30 });
  assert.ok(r.blocked && r.blocked.includes('CR')); assert.equal(r.finalDose, 0);
});
t('calcBolus: CF أو target أو الوحدة ناقصة + قراءة سكر -> blocked', () => {
  const noCF = calcBolus({ therapy: T(mmolChild({ cf: undefined })), slotKey: 'PRE_LUNCH', bg: 9, bgUnit: 'mmol/L', carbs: 20 });
  const noTarget = calcBolus({ therapy: T(mmolChild({ glucose_limits: {} })), slotKey: 'PRE_LUNCH', bg: 9, bgUnit: 'mmol/L', carbs: 20 });
  const noUnit = calcBolus({ therapy: T(mmolChild({ glucoseUnit: undefined })), slotKey: 'PRE_LUNCH', bg: 9, bgUnit: 'mmol/L', carbs: 20 });
  [noCF, noTarget, noUnit].forEach(r => { assert.ok(r.blocked); assert.equal(r.finalDose, 0); });
  assert.ok(noCF.blocked.includes('معامل التصحيح')); assert.ok(noTarget.blocked.includes('هدف السكر'));
});
t('calcBolus: بلا قراءة سكر، CF/target الناقصين لا يحجبان جرعة الكارب', () => {
  const r = calcBolus({ therapy: T(mmolChild({ cf: undefined, glucose_limits: {} })), slotKey: 'PRE_LUNCH', carbs: 30 });
  assert.equal(r.blocked, null); assert.equal(r.finalDose, 3); assert.ok(hasAlert(r, 'info', 'لا توجد قراءة سكر'));
});
t('calcBolus: بلا كارب وبلا قراءة -> جرعة 0 بدون حجب', () => {
  const r = calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH' });
  assert.equal(r.blocked, null); assert.equal(r.finalDose, 0);
});
t('calcBolus: slot غير وجبة (مثلاً BEDTIME) مع كارب -> blocked (لا نسبة)', () => {
  const r = calcBolus({ therapy: T(), slotKey: 'BEDTIME', carbs: 20 });
  assert.equal(r.cr, null); assert.ok(r.blocked);
});

// ================= سقف الأمان =================
t('calcBolus: قص الجرعة عند maxDose + capped + تحذير حرج', () => {
  const r = calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', carbs: 300 });   // 30U
  assert.equal(r.rawDose, 30); assert.equal(r.finalDose, 20); assert.equal(r.capped, true);
  assert.ok(hasAlert(r, 'danger', 'الحد الأقصى') && hasAlert(r, 'danger', '20U'));
});
t('calcBolus: الجرعة = maxDose بالضبط لا تُقصّ', () => {
  const r = calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', carbs: 200 });
  assert.equal(r.finalDose, 20); assert.equal(r.capped, false);
});
t('calcBolus: السقف يُطبَّق بعد التقريب', () => {
  const th = T(mmolChild({ maxDose: 4.5, insulinStep: 0.5 }));
  const r = calcBolus({ therapy: th, slotKey: 'PRE_LUNCH', carbs: 47 });   // 4.7 -> 4.5
  assert.equal(r.finalDose, 4.5); assert.equal(r.capped, false);
});
t('calcBolus: maxDose غير محدد = بلا سقف (سلوك حالي موثّق، getProtocol يعرض تحذير maxDose)', () => {
  const th = T(mmolChild({ maxDose: undefined }));
  assert.ok(th.warnings.includes('maxDose'));
  const r = calcBolus({ therapy: th, slotKey: 'PRE_LUNCH', carbs: 800 });
  assert.equal(r.finalDose, 80); assert.equal(r.capped, false);
});

// ================= التنبيهات الذكية =================
t('تنبيه ارتفاع حرج (كيتونات): mmol/L و mg/dL وعند الحد', () => {
  assert.ok(hasAlert(calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', bg: 14, bgUnit: 'mmol/L' }), 'warn', 'ارتفاع حرج'));
  assert.ok(!hasAlert(calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', bg: 13.9, bgUnit: 'mmol/L' }), null, 'ارتفاع حرج'));
  assert.ok(!hasAlert(calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', bg: 13.8, bgUnit: 'mmol/L' }), null, 'ارتفاع حرج'));
  assert.ok(hasAlert(calcBolus({ therapy: T(mgdlChild()), slotKey: 'PRE_LUNCH', bg: 251, bgUnit: 'mg/dL' }), 'warn', 'ارتفاع حرج'));
  assert.ok(!hasAlert(calcBolus({ therapy: T(mgdlChild()), slotKey: 'PRE_LUNCH', bg: 250, bgUnit: 'mg/dL' }), null, 'ارتفاع حرج'));
});
t('تنبيه وجبة دسمة: دهون > 30 أو بروتين > 40', () => {
  const f = stats => calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', carbs: 20, stats });
  assert.ok(hasAlert(f({ fat: 31 }), 'info', 'وجبة دسمة')); assert.ok(hasAlert(f({ pro: 41 }), 'info', 'وجبة دسمة'));
  assert.ok(!hasAlert(f({ fat: 30, pro: 40 }), null, 'وجبة دسمة')); assert.ok(!hasAlert(f({}), null, 'وجبة دسمة'));
});
t('تنبيه مؤشر جلايسيمي: avgGI >= 70', () => {
  const f = avgGI => calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', carbs: 20, stats: { avgGI } });
  assert.ok(hasAlert(f(70), 'info', 'مؤشر جلايسيمي')); assert.ok(hasAlert(f(85), 'info', 'مؤشر جلايسيمي'));
  assert.ok(!hasAlert(f(69.9), null, 'مؤشر جلايسيمي'));
});
t('تنبيه الدهون/GI لا يظهر في حالة الهبوط (الخروج المبكر)', () => {
  const r = calcBolus({ therapy: T(), slotKey: 'PRE_LUNCH', bg: 3, bgUnit: 'mmol/L', carbs: 20, stats: { fat: 50, avgGI: 90 } });
  assert.equal(r.alerts.length, 1);
});

// ================= خصائص عامة (شبكة قيم) =================
t('خصائص: الجرعة النهائية دائماً >= 0، مضاعف التدرج، <= maxDose، ولا جرعة مع الهبوط', () => {
  let n = 0;
  for (const mk of [mmolChild, mgdlChild]) {
    const th = T(mk()); const bgUnit = th.unit;
    const bgs = bgUnit === 'mmol/L' ? [0, 2, 3.8, 3.9, 5, 6, 8, 12, 14, 25] : [0, 36, 69, 70, 100, 110, 150, 250, 450];
    for (const bg of bgs) for (const carbs of [0, 5, 33, 60, 150, 400]) for (const iob of [0, 1.3, 9]) for (const trend of [-36, 0, 18]) {
      const r = calcBolus({ therapy: th, slotKey: 'PRE_LUNCH', bg, bgUnit, carbs, iob, trend });
      n++;
      assert.ok(Number.isFinite(r.finalDose) && r.finalDose >= 0, JSON.stringify({ bg, carbs, iob, trend, r: r.finalDose }));
      assert.ok(r.finalDose <= th.maxDose, 'تجاوز السقف');
      const k = r.finalDose / th.step; assert.ok(Math.abs(k - Math.round(k)) < 1e-6, 'ليست مضاعف التدرج: ' + r.finalDose);
      if (r.isHypo) assert.equal(r.finalDose, 0);
      if (r.blocked) assert.equal(r.finalDose, 0);
    }
  }
  assert.ok(n > 1000);
});

console.log(`dose-engine: ${passed} اختبار نجح` + (process.exitCode ? ' (مع إخفاقات)' : ''));
