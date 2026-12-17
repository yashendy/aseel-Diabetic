import test from 'node:test';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { setup, as, PARENT, DOC, STRANGER, CHILD_PATH } from './helpers.mjs';

// #83 slice 2: schema validation for measurements / meals / presetMeals / basalLogs.
// Payloads mirror the real UI writers (js/measurements.js, js/meals.js, js/child.js)
// with dummy data only. Compatibility rule: present fields on create, changed
// fields only on update — legacy docs must not break on unrelated saves.
const F = firebase.firestore;
const LOG = 'loggerUid', VIEW = 'viewerUid';
const M = `${CHILD_PATH}/measurements`;
const MEALS = `${CHILD_PATH}/meals`;
const PRESETS = `${CHILD_PATH}/presetMeals`;
const BASAL = `${CHILD_PATH}/basalLogs`;

let env;
test.before(async () => { env = await setup(); });
test.after(async () => { await env.cleanup(); });
const reset = async (o = {}) => { await env.cleanup(); env = await setup(o); };
const seed = async (path, data) => {
  await env.withSecurityRulesDisabled(async (c) => { await c.firestore().doc(path).set(data); });
};
const create = (uid, coll, id, data) => as(env, uid).doc(`${coll}/${id}`).set(data);

// الشكل الذي ينتجه js/measurements.js (glucoseFields + payload + stamp) ببيانات وهمية
const glucosePayload = (o = {}) => ({
  value: 180, unit: 'mg/dL', normalizedValue: 180, value_mgdl: 180, value_mmol: 10,
  state: 'ارتفاع', date: '2026-12-16', time: '08:30', when: new Date('2026-12-16T08:30:00'),
  slotKey: 'PRE_BREAKFAST', slotOrder: 20, correctionDose: 1.5, doseTime: '08:35',
  iobUsed: null, cfUsed: 50, targetUsed: 110, hypoTreatment: null, notes: null,
  createdAt: F.FieldValue.serverTimestamp(), createdBy: PARENT, createdByName: 'ولي وهمي',
  ...o,
});
// الشكل الذي ينتجه js/meals.js (وجبة + جرعة داخل measurements)
const mealPayload = (o = {}) => ({
  date: '2026-12-16', time: '13:00', when: new Date('2026-12-16T13:00:00'),
  slotKey: 'PRE_LUNCH', slotOrder: 30, mealSaved: true,
  carbs: 45, calories: 520.5, protein: 18.2, fat: 12.1, fiber: 4.3, avgGI: 55,
  carbDose: 3.75, correctionDose: 1, totalDose: 4.75, earlierCorrectionDose: null,
  suggestedDose: 4.5, doseOverridden: true, iobUsed: 0.25,
  cfUsed: 50, crUsed: 12, targetUsed: 110, netCarbRule: 'fullFiber',
  hypoTreatment: '', notes: '', doseTime: null, bgTime: '12:55',
  mealItemsRef: [{ name: 'صنف وهمي', foodId: 'f1', qty: 1, unit: '100 جرام', grams: 100, carbs_g: 45, netCarb_g: 41, fiber_g: 4, protein_g: 18, fat_g: 12, kcal: 520, gi: 55 }],
  value: 160, unit: 'mg/dL', normalizedValue: 160, value_mgdl: 160, value_mmol: 8.9,
  state: 'في النطاق', measureMethod: 'blood',
  createdAt: F.FieldValue.serverTimestamp(), createdBy: PARENT, createdByName: 'ولي وهمي',
  ...o,
});
// جرعة فقط من js/measurements.js saveDoseOnly
const doseOnlyPayload = (o = {}) => ({
  date: '2026-12-16', time: '21:00', when: new Date('2026-12-16T21:00:00'),
  createdBy: PARENT, createdByName: 'ولي وهمي', slotKey: 'OTHER', slotOrder: 200,
  reportSlot: 'BEDTIME', totalDose: 2, doseOnly: true, doseSource: 'user_reported',
  notes: null, createdAt: F.FieldValue.serverTimestamp(),
  ...o,
});

// ---- قبول: الأشكال الثلاثة المشروعة في measurements
test('create: glucose reading (mg/dL and mmol/L) succeeds', async () => {
  await reset();
  await assertSucceeds(create(PARENT, M, 'g1', glucosePayload()));
  await assertSucceeds(create(PARENT, M, 'g2', glucosePayload({
    value: 10, unit: 'mmol/L', normalizedValue: 10, value_mgdl: 180.2, value_mmol: 10,
  })));
  // قراءة هبوط مع علاج هبوط وبلا جرعة تصحيح
  // حد الواجهة الأعلى مع سماحيتها (1000.5) لا يُرفض
  await assertSucceeds(create(PARENT, M, 'gEdge', glucosePayload({
    value: 1000.4, normalizedValue: 1000.4, value_mgdl: 1000.4, value_mmol: 55.5, state: 'ارتفاع حرج',
  })));
  await assertSucceeds(create(PARENT, M, 'g3', glucosePayload({
    value: 62, normalizedValue: 62, value_mgdl: 62, value_mmol: 3.4, state: 'هبوط',
    correctionDose: null, doseTime: null, hypoTreatment: 'عصير 100مل',
  })));
});
test('create: meal + dose inside measurements succeeds, with and without a reading', async () => {
  await reset();
  await assertSucceeds(create(PARENT, M, 'meal1', mealPayload()));
  const noBg = mealPayload();
  delete noBg.value; delete noBg.unit; delete noBg.normalizedValue;
  delete noBg.value_mgdl; delete noBg.value_mmol; delete noBg.state; delete noBg.measureMethod;
  await assertSucceeds(create(PARENT, M, 'meal2', noBg));
  // جرعة مقسومة (splitBolus) كما يكتبها meals.js
  await assertSucceeds(create(PARENT, M, 'meal3', mealPayload({
    splitBolus: { enabled: true, ratio: 60, now: 2.85, later: 1.9, delayHours: 2 },
  })));
});
test('create: doseOnly succeeds', async () => {
  await reset();
  await assertSucceeds(create(PARENT, M, 'dose1', doseOnlyPayload()));
});
test('create: child maxDose is NOT enforced in rules (doseOverridden stays legal)', async () => {
  await reset({ maxDose: 5 });
  await assertSucceeds(create(PARENT, M, 'over1', mealPayload({ totalDose: 12, doseOverridden: true })));
  await assertSucceeds(create(PARENT, M, 'over2', doseOnlyPayload({ totalDose: 12 })));
});
test('create: doctor and logger create signed measurements; foreign signature is rejected', async () => {
  await reset({ caregivers: { [LOG]: { role: 'logger', name: 'l' }, [VIEW]: { role: 'viewer', name: 'v' } } });
  await assertSucceeds(create(DOC, M, 'doc1', glucosePayload({ createdBy: DOC, createdByName: 'طبيب وهمي' })));
  await assertSucceeds(create(LOG, M, 'log1', glucosePayload({ createdBy: LOG, createdByName: 'شريك وهمي' })));
  await assertFails(create(PARENT, M, 'forge1', glucosePayload({ createdBy: DOC })));
  await assertFails(create(LOG, M, 'forge2', glucosePayload({ createdBy: PARENT })));
  // الصلاحيات كما هي: المشاهد والغريب لا يكتبان أصلًا
  await assertFails(create(VIEW, M, 'view1', glucosePayload({ createdBy: VIEW })));
  await assertFails(create(STRANGER, M, 'str1', glucosePayload({ createdBy: STRANGER })));
});

// ---- رفض: نوع خاطئ / خارج المدى / نص أو قائمة ضخمة
test('create: wrong types and out-of-range values are rejected', async () => {
  await reset();
  const bad = [
    { value: '180' }, { value: -5 }, { value: 5000 },
    { value_mgdl: 5 }, { value_mgdl: 5000 }, { value_mgdl: '180' },
    { value_mmol: 0.1 }, { value_mmol: 100 }, { normalizedValue: 'x' },
    { unit: 'banana' }, { slotKey: 'BRUNCH' }, { reportSlot: 'BRUNCH' }, { slotOrder: '20' },
    { date: '16/12/2026' }, { time: '25:99' }, { doseTime: '8am' }, { when: '2026-12-16' },
    { correctionDose: -1 }, { correctionDose: '1.5' }, { totalDose: 101 },
    { carbDose: -0.5 }, { suggestedDose: 1000 }, { earlierCorrectionDose: 'x' },
    { carbs: -5 }, { carbs: '45' }, { calories: 100000 }, { protein: -1 },
    { avgGI: 500 }, { iobUsed: -1 }, { cfUsed: '50' }, { crUsed: 999 }, { targetUsed: -10 },
    { mealSaved: 'yes' }, { doseOnly: 'true' }, { doseOverridden: 1 },
    { netCarbRule: 'junk' }, { measureMethod: 'guess' },
    { notes: 'x'.repeat(2001) }, { hypoTreatment: 42 }, { createdByName: 'x'.repeat(81) },
    { mealItemsRef: 'x' }, { mealItemsRef: Array.from({ length: 51 }, () => ({ name: 'x' })) },
    { splitBolus: 'x' }, { splitBolus: { enabled: true, ratio: 200, now: 1, later: 1, delayHours: 2 } },
    { splitBolus: { enabled: 'yes', ratio: 60, now: 1, later: 1, delayHours: 2 } },
  ];
  for (let i = 0; i < bad.length; i++) {
    await assertFails(create(PARENT, M, 'bad' + i, glucosePayload(bad[i])))
      .catch(() => { throw new Error('accepted: ' + JSON.stringify(bad[i]).slice(0, 120)); });
  }
});

// ---- توافق: وثيقة قديمة تُعدّل في حقل آخر، وحذف الوجبة من meals.js
test('legacy measurement: unrelated update ignores untouched legacy values', async () => {
  await reset();
  await seed(`${M}/legacy1`, { value: 'old-string', slotKey: 'LEGACY', correctionDose: 'x', createdBy: LOG });
  // الأسرة تعدّل ملاحظة فقط: الحقول التاريخية غير الممسوسة لا تُفحص
  await assertSucceeds(as(env, PARENT).doc(`${M}/legacy1`).update({ notes: 'ملاحظة' }));
  // لكن تغيير الحقل نفسه لقيمة غير صالحة يُرفض، ولقيمة صالحة ينجح
  await assertFails(as(env, PARENT).doc(`${M}/legacy1`).update({ value: 'still-bad' }));
  await assertSucceeds(as(env, PARENT).doc(`${M}/legacy1`).update({ value: 120 }));
  await assertFails(as(env, PARENT).doc(`${M}/legacy1`).update({ correctionDose: -3 }));
});
test('meal merge-update and deleteMeal-style field removal succeed on a meal doc', async () => {
  await reset();
  await assertSucceeds(create(PARENT, M, 'mealU', mealPayload()));
  // meals.js يدمج payload جديدًا فوق الوثيقة نفسها بلا توقيع، مع updatedAt
  const merge = mealPayload({ carbs: 50, totalDose: 5 });
  delete merge.createdBy; delete merge.createdByName; delete merge.createdAt;
  merge.updatedAt = F.FieldValue.serverTimestamp();
  await assertSucceeds(as(env, PARENT).doc(`${M}/mealU`).set(merge, { merge: true }));
  // deleteMeal: حذف حقول الوجبة والإبقاء على القراءة
  const del = F.FieldValue.delete();
  await assertSucceeds(as(env, PARENT).doc(`${M}/mealU`).update({
    carbs: del, calories: del, protein: del, fat: del, fiber: del, avgGI: del,
    carbDose: del, totalDose: del, suggestedDose: del, doseOverridden: del,
    iobUsed: del, cfUsed: del, crUsed: del, targetUsed: del, netCarbRule: del,
    mealItemsRef: del, earlierCorrectionDose: del, mealSaved: del, correctionDose: del,
  }));
});

// ---- meals القديمة
test('legacy meals collection: same limits, legacy update stays compatible', async () => {
  await reset();
  await assertSucceeds(create(PARENT, MEALS, 'lm1', mealPayload()));
  await assertFails(create(PARENT, MEALS, 'lm2', mealPayload({ carbs: '45' })));
  await assertFails(create(PARENT, MEALS, 'lm3', mealPayload({ totalDose: 500 })));
  await seed(`${MEALS}/legacyMeal`, { carbs: 'old', slotKey: 'LEGACY' });
  await assertSucceeds(as(env, PARENT).doc(`${MEALS}/legacyMeal`).update({ notes: 'ok' }));
  await assertFails(as(env, PARENT).doc(`${MEALS}/legacyMeal`).update({ carbs: -1 }));
});

// ---- presetMeals
const presetPayload = (o = {}) => ({
  name: 'وجبة جاهزة وهمية',
  items: [{
    id: 'f1', name: 'صنف وهمي', mealQty: 1, selectedUnitIndex: 0,
    availableUnits: [{ label: '100 جرام', grams: 100 }],
    per100: { carbs_g: 45, cal_kcal: 520 },
    macros: { net: 41, kcal: 520, protein: 18, fat: 12, fiber: 4, gi: 55 },
  }],
  totalCarbs: 41, totalCalories: 520, createdAt: F.FieldValue.serverTimestamp(),
  ...o,
});
test('presetMeals: UI payload succeeds; bad types/ranges/sizes are rejected', async () => {
  await reset();
  await assertSucceeds(create(PARENT, PRESETS, 'p1', presetPayload()));
  const bad = [
    { name: 42 }, { name: 'x'.repeat(201) },
    { items: 'x' }, { items: Array.from({ length: 51 }, () => ({ name: 'x' })) },
    { totalCarbs: -1 }, { totalCarbs: '41' }, { totalCalories: 100000 }, { totalCalories: 'x' },
    { createdAt: 'today' },
  ];
  for (let i = 0; i < bad.length; i++) {
    await assertFails(create(PARENT, PRESETS, 'pbad' + i, presetPayload(bad[i])))
      .catch(() => { throw new Error('accepted: ' + JSON.stringify(bad[i]).slice(0, 120)); });
  }
});
test('presetMeals: legacy preset renames fine and delete still works', async () => {
  await reset();
  await seed(`${PRESETS}/legacyP`, { name: 'قديمة', totalCarbs: 'old-string' });
  await assertSucceeds(as(env, PARENT).doc(`${PRESETS}/legacyP`).update({ name: 'اسم جديد' }));
  await assertFails(as(env, PARENT).doc(`${PRESETS}/legacyP`).update({ totalCarbs: -5 }));
  await assertSucceeds(as(env, PARENT).doc(`${PRESETS}/legacyP`).delete());
});

// ---- basalLogs
const basalPayload = (o = {}) => ({
  taken: true, date: '2026-12-16', dose: 10, time: '22:00',
  insulin: 'glargine', recordedAt: F.FieldValue.serverTimestamp(),
  ...o,
});
test('basalLogs: confirm payload succeeds and undo {taken:false} always succeeds', async () => {
  await reset();
  await assertSucceeds(create(PARENT, BASAL, '2026-12-16', basalPayload()));
  // التراجع كما يكتبه child.js: { taken: false } merge فوق وثيقة فيها جرعة سابقة
  await assertSucceeds(as(env, PARENT).doc(`${BASAL}/2026-12-16`).set({ taken: false }, { merge: true }));
  // تراجع على يوم بلا وثيقة أصلًا (إنشاء بـ taken:false فقط)
  await assertSucceeds(as(env, PARENT).doc(`${BASAL}/2026-12-15`).set({ taken: false }, { merge: true }));
  // إعادة التأكيد بعد التراجع
  await assertSucceeds(as(env, PARENT).doc(`${BASAL}/2026-12-16`).set(basalPayload({ dose: 11 }), { merge: true }));
});
test('basalLogs: bad dose/taken/time/date are rejected when written', async () => {
  await reset();
  const bad = [
    { dose: 0 }, { dose: -2 }, { dose: '10' }, { dose: 101 },
    { taken: 'yes' }, { time: '10pm' }, { date: '16-12-2026' },
    { date: '2026-12-15' }, // التاريخ لا يطابق معرّف الوثيقة
    { insulin: 42 }, { insulin: 'x'.repeat(101) }, { recordedAt: 'now' },
  ];
  for (let i = 0; i < bad.length; i++) {
    await assertFails(create(PARENT, BASAL, '2026-12-16', basalPayload(bad[i])))
      .catch(() => { throw new Error('accepted: ' + JSON.stringify(bad[i]).slice(0, 120)); });
  }
});
test('basalLogs: legacy doc undo ignores untouched legacy dose; logger signed create works', async () => {
  await reset({ caregivers: { [LOG]: { role: 'logger', name: 'l' } } });
  await seed(`${BASAL}/2026-12-10`, { taken: true, dose: 'old-string', time: 'legacy' });
  await assertSucceeds(as(env, PARENT).doc(`${BASAL}/2026-12-10`).set({ taken: false }, { merge: true }));
  await assertFails(as(env, PARENT).doc(`${BASAL}/2026-12-10`).update({ dose: -1 }));
  // شريك الرعاية المسجِّل ينشئ بتوقيعه كما تفرض القاعدة الحالية
  await assertSucceeds(create(LOG, BASAL, '2026-12-16', basalPayload({ createdBy: LOG })));
  await assertFails(create(LOG, BASAL, '2026-12-17', basalPayload({ date: '2026-12-17' })));
});
