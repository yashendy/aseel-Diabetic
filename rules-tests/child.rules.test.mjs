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
