import test from 'node:test';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { setup, as, PARENT, DOC, OTHER_DOC, CHILD_PATH } from './helpers.mjs';

let env;
test.before(async () => { env = await setup(); });
test.after(async () => { await env.cleanup(); });
const reset = async (o = {}) => { await env.cleanup(); env = await setup(o); };
const upd = (uid, data) => as(env, uid).doc(CHILD_PATH).update(data);

// ---- glucoseUnit: doctor can't change it, only set it when absent
test('doctor cannot flip an existing glucoseUnit (unit alone)', async () => {
  await reset();
  await assertFails(upd(DOC, { glucoseUnit: 'mmol/L' }));
});
test('doctor cannot flip the unit even together with a converted cf', async () => {
  await reset();
  await assertFails(upd(DOC, { glucoseUnit: 'mmol/L', cf: 2.8 }));
});
test('doctor can set glucoseUnit when it is absent (legacy child)', async () => {
  await reset({ glucoseUnit: null });
  await env.withSecurityRulesDisabled(async (c) => { await c.firestore().doc(CHILD_PATH).update({ glucoseUnit: (await import('firebase/firestore')).deleteField() }); });
  await assertSucceeds(upd(DOC, { glucoseUnit: 'mg/dL' }));
});
test('doctor rewriting the same unit is not a change and passes', async () => {
  await reset();
  await assertSucceeds(upd(DOC, { glucoseUnit: 'mg/dL', cf: 45 }));
});
test('doctor still can not set a junk unit', async () => {
  await reset({ glucoseUnit: null });
  await assertFails(upd(DOC, { glucoseUnit: 'banana' }));
});

// ---- parent can change unit only with consistent cf and limits
test('parent unit flip with unconverted cf/limits is rejected (18x error)', async () => {
  await reset();
  await assertFails(upd(PARENT, { glucoseUnit: 'mmol/L' })); // cf 50 and limits 54..250 are mg/dL values
});
test('parent unit flip together with converted cf and limits is accepted', async () => {
  await reset();
  await assertSucceeds(upd(PARENT, {
    glucoseUnit: 'mmol/L', cf: 2.8,
    glucose_limits: { critical_low: 3, low: 3.9, high: 10, critical_high: 13.9, target: 6.1 },
  }));
});
test('mmol child: cf in mg/dL scale is rejected, limits in mg/dL scale are rejected', async () => {
  await reset({ glucoseUnit: 'mmol/L', cf: 3, glucose_limits: { critical_low: 3, low: 3.9, high: 10, critical_high: 13.9, target: 8 } });
  await assertFails(upd(DOC, { cf: 50 }));
  await assertFails(upd(DOC, { glucose_limits: { low: 70, high: 180 } }));
  await assertSucceeds(upd(DOC, { cf: 2.5 }));
});

// ---- types and ranges on dose-related fields (doctor and parent)
test('doctor writes of bad dose fields are rejected', async () => {
  await reset();
  const bad = [
    { cf: -5 }, { cf: 'x' }, { cf: 100000 },
    { cr: { breakfast: -1 } }, { cr: { lunch: 'abc' } }, { cr: 'x' },
    { basalDose: -2 }, { basalDose: 5000 }, { basalDose: '10' },
    { maxDose: 0 }, { maxDose: 'big' },
    { insulinStep: 0.3 }, { insulinStep: 'a' },
    { diaHours: 20 }, { hypoCarbs: 1 }, { weight: -1 }, { weight: 'x' }, { height: 1000 },
    { vitals: 'x' }, { insulin: 'x' }, { glucose_limits: 'x' }, { vitals: { weight: 'x' } }, { vitals: { height: -3 } },
    { 'insulin.basalDose': 900 },
    { glucose_limits: { low: -4 } }, { glucose_limits: { low: 'x' } },
  ];
  for (const b of bad) { await assertFails(upd(DOC, b)).catch((e) => { throw new Error('accepted: ' + JSON.stringify(b)); }); }
});
test('parent writes of bad dose fields are rejected too', async () => {
  await reset();
  await assertFails(upd(PARENT, { cf: -5 }));
  await assertFails(upd(PARENT, { basalDose: 1e9 }));
  await assertFails(upd(PARENT, { weight: 'abc' }));
});
test('normal doctor protocol update passes (what doctor-child.js writes)', async () => {
  await reset();
  await assertSucceeds(upd(DOC, {
    glucoseUnit: 'mg/dL', cf: 45,
    cr: { breakfast: 11, lunch: 12, dinner: 12, snack: 15 },
    glucose_limits: { critical_low: 54, low: 70, high: 180, critical_high: 250, target: 110 },
    basalDose: 12, 'insulin.basalDose': 12, maxDose: 15, insulinStep: 0.5, diaHours: 4, hypoCarbs: 15,
    netCarbRule: 'fullFiber', weight: 46, 'vitals.weight': 46, 'vitals.height': 141, 'vitals.bmi': 23.1,
    'vitals.measurementDate': '2026-12-03', updatedAt: new Date(), lastMedicalUpdate: new Date(),
  }));
});
test('basalTime: parent and linked doctor may set HH:MM, bad formats are rejected', async () => {
  await reset();
  await assertSucceeds(upd(PARENT, { basalTime: '21:00', 'insulin.basalTime': '21:00' }));
  await assertSucceeds(upd(DOC, { basalTime: '07:30', 'insulin.basalTime': '07:30', updatedAt: new Date() }));
  for (const bad of ['24:00', '9:00', 'مساءً', 900, '21:60']) {
    await assertFails(upd(PARENT, { basalTime: bad }));
    await assertFails(upd(DOC, { basalTime: bad }));
  }
});
test('unrelated saves are not blocked by other fields (partial-update friendly)', async () => {
  await reset({ cf: 'legacy-string', weight: 'old' });
  await assertSucceeds(upd(PARENT, { name: 'renamed' }));
  await assertSucceeds(upd(DOC, { doctor_note: { text: 'ok' } }));
  await assertSucceeds(upd(DOC, { updatedAt: new Date() }));
});
test('doctor-only fields restriction still holds and strangers are blocked', async () => {
  await reset();
  await assertFails(upd(DOC, { name: 'hack' }));
  await assertFails(upd(OTHER_DOC, { cf: 40 }));
});
test('null and deleteField clear a value', async () => {
  await reset();
  await assertSucceeds(upd(DOC, { cf: null }));
});

// ---- display-only unit preference on the doctor's own users doc
const userUpd = (uid, target, data) => as(env, uid).doc(`users/${target}`).update(data);
test('doctor can save displayGlucoseUnit on own users doc', async () => {
  await reset();
  await assertSucceeds(userUpd(DOC, DOC, { displayGlucoseUnit: 'mmol/L' }));
});
test('doctor cannot write the preference on another doctor or change role/isApproved', async () => {
  await reset();
  await assertFails(userUpd(DOC, OTHER_DOC, { displayGlucoseUnit: 'mmol/L' }));
  await assertFails(userUpd(DOC, DOC, { displayGlucoseUnit: 'mmol/L', role: 'admin' }));
  await assertFails(userUpd(DOC, DOC, { isApproved: false }));
});
test('saving the preference does not touch the child doc', async () => {
  await reset();
  await assertSucceeds(userUpd(DOC, DOC, { displayGlucoseUnit: 'mmol/L' }));
  await env.withSecurityRulesDisabled(async (c) => {
    const d = (await c.firestore().doc(CHILD_PATH).get()).data();
    if (d.glucoseUnit !== 'mg/dL' || d.cf !== 50 || d.glucose_limits.low !== 70) throw new Error('child changed');
  });
});

// ---- #83 slice 1: child creation schema (present fields only, no completeness required)
const newChild = (id) => `parents/${PARENT}/children/${id}`;
const create = (id, data) => as(env, PARENT).doc(newChild(id)).set(data);
// الشكل الذي تنتجه صفحة إضافة طفل (js/add-child.js + toMergeData) ببيانات وهمية
const addChildPayload = (o = {}) => ({
  glucoseUnit: 'mg/dL', cf: 50,
  cr: { breakfast: 12, lunch: 12, dinner: 12, snack: 15 },
  glucose_limits: { target: 110, critical_low: 54, low: 70, high: 180, critical_high: 250 },
  insulin: { basal: 'glargine', bolus: 'aspart', basalDose: 10 },
  basalDose: 10, weight: 40,
  vitals: { weight: 40, height: 140, bmi: 20.4, measurementDate: '2026-12-16' },
  protocolVersion: 2, name: 'طفل وهمي', gender: 'female', birthDate: '2016-05-01',
  identity: { name: 'طفل وهمي', gender: 'female', dob: '2016-05-01' },
  medical_history: { diagnosisDate: '2024-03-01', comorbidities: [] },
  injection_map: { abd_bottom_left: 'normal' },
  createdAt: new Date(), updatedAt: new Date(),
  ...o,
});
test('create: add-child payload succeeds', async () => {
  await reset();
  await assertSucceeds(create('new1', addChildPayload()));
});
test('create: incomplete profile with missing/null protocol fields succeeds', async () => {
  await reset();
  await assertSucceeds(create('new2', {
    name: 'طفل وهمي', gender: 'male', birthDate: '2018-01-01',
    glucoseUnit: 'mg/dL', cf: null, cr: { breakfast: null },
    glucose_limits: { target: null }, weight: null,
    medical_history: { diagnosisDate: null, comorbidities: [] },
  }));
  await assertSucceeds(create('new3', { name: 'طفل وهمي' }));
});
test('create: mmol/L child with matching cf and netCarbRule succeeds', async () => {
  await reset();
  await assertSucceeds(create('new4', addChildPayload({
    glucoseUnit: 'mmol/L', cf: 3, netCarbRule: 'halfFiber',
    glucose_limits: { target: 6.1, critical_low: 3, low: 3.9, high: 10, critical_high: 13.9 },
  })));
});
test('create: cf in the wrong unit scale is rejected both ways', async () => {
  await reset();
  await assertFails(create('bad1', addChildPayload({ cf: 2.8 }))); // mmol value, mg/dL child
  await assertFails(create('bad2', addChildPayload({
    glucoseUnit: 'mmol/L', cf: 50,
    glucose_limits: { target: 6.1, critical_low: 3, low: 3.9, high: 10, critical_high: 13.9 },
  })));
});
test('create: out-of-range or wrongly-typed protocol values are rejected', async () => {
  await reset();
  const bad = [
    { cr: { breakfast: 200 } }, { cr: { lunch: 0 } }, { cr: 'x' },
    { weight: '40' }, { weight: 500 }, { basalDose: -1 }, { maxDose: 0 },
    { insulinStep: 0.3 }, { diaHours: 20 }, { hypoCarbs: 1 },
    { vitals: { weight: 'x' } }, { glucose_limits: { low: 'x' } },
    { glucoseUnit: 'banana' }, { netCarbRule: 'junk' },
  ];
  for (let i = 0; i < bad.length; i++) {
    await assertFails(create('badp' + i, addChildPayload(bad[i])))
      .catch(() => { throw new Error('accepted: ' + JSON.stringify(bad[i])); });
  }
});
test('create: bad identity text/date values are rejected', async () => {
  await reset();
  const bad = [
    { name: 42 }, { name: 'x'.repeat(101) }, { gender: 'x' },
    { birthDate: '01/05/2016' }, { identity: { name: 'x', gender: 'x', dob: '2016-05-01' } },
    { identity: 'x' }, { medical_history: { diagnosisDate: 'yesterday' } },
  ];
  for (let i = 0; i < bad.length; i++) {
    await assertFails(create('badi' + i, addChildPayload(bad[i])))
      .catch(() => { throw new Error('accepted: ' + JSON.stringify(bad[i])); });
  }
});
test('legacy doc: unrelated update ignores untouched legacy protocol values', async () => {
  await reset({ glucoseUnit: 'mmol', netCarbRule: 'legacy-junk', cf: 'legacy-string' });
  await assertSucceeds(upd(PARENT, { name: 'renamed' }));
  // لكن تغيير الحقل نفسه لقيمة غير صالحة يُرفض
  await assertFails(upd(PARENT, { netCarbRule: 'junk' }));
  await assertSucceeds(upd(PARENT, { netCarbRule: 'none' }));
});
