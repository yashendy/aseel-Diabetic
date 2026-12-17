import test from 'node:test';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { setup, as, PARENT, DOC, STRANGER, CHILD_PATH } from './helpers.mjs';

// #83 slice 3: schema validation for ketones / labs / visits / lab_orders.
// Payloads mirror the real UI writers (js/ketones.js, js/labs.js, js/visits.js,
// lab order in js/doctor-child.js) with dummy data only. Compatibility rule:
// present fields on create, changed fields only on update.
const F = firebase.firestore;
const KET = `${CHILD_PATH}/ketones`;
const LABS = `${CHILD_PATH}/labs`;
const VISITS = `${CHILD_PATH}/visits`;
const ORDERS = `${CHILD_PATH}/lab_orders`;

let env;
test.before(async () => { env = await setup(); });
test.after(async () => { await env.cleanup(); });
const reset = async () => { await env.cleanup(); env = await setup(); };
const seed = async (path, data) => {
  await env.withSecurityRulesDisabled(async (c) => { await c.firestore().doc(path).set(data); });
};
const create = (uid, coll, id, data) => as(env, uid).doc(`${coll}/${id}`).set(data);

// ---- ketones (js/ketones.js)
const ketoneBlood = (o = {}) => ({
  type: 'blood', value: 1.2, state: 'elevated',
  glucose: 250, glucoseUnit: 'mg/dL', context: 'illness', notes: null,
  when: F.Timestamp.fromDate(new Date('2026-12-16T10:00:00')),
  createdAt: F.FieldValue.serverTimestamp(), createdBy: PARENT,
  ...o,
});
test('ketones: blood and urine UI payloads succeed', async () => {
  await reset();
  await assertSucceeds(create(PARENT, KET, 'k1', ketoneBlood()));
  const urine = ketoneBlood({ type: 'urine', level: 'moderate', state: 'elevated', context: null });
  delete urine.value;
  await assertSucceeds(create(PARENT, KET, 'k2', urine));
  await assertSucceeds(create(PARENT, KET, 'k3', ketoneBlood({ value: 8, state: 'urgent' })));
});
test('ketones: bad type/value/level/state/context are rejected', async () => {
  await reset();
  const bad = [
    { type: 'saliva' }, { value: 8.1 }, { value: -0.1 }, { value: '1.2' },
    { level: 'huge' }, { state: 'fine' }, { context: 'bored' },
    { glucose: 'high' }, { glucoseUnit: 'banana' },
    { notes: 'x'.repeat(2001) }, { when: '2026-12-16' },
  ];
  for (let i = 0; i < bad.length; i++) {
    await assertFails(create(PARENT, KET, 'bad' + i, ketoneBlood(bad[i])));
  }
  // permissions unchanged: doctor reads but does not write ketones
  await assertFails(create(DOC, KET, 'doc1', ketoneBlood({ createdBy: DOC })));
});
test('ketones: legacy doc unrelated update succeeds, bad change rejected', async () => {
  await reset();
  await seed(`${KET}/legacy`, { type: 'blood', value: 'old', state: 'LEGACY' });
  await assertSucceeds(as(env, PARENT).doc(`${KET}/legacy`).update({ notes: 'ok' }));
  await assertFails(as(env, PARENT).doc(`${KET}/legacy`).update({ value: 99 }));
  await assertSucceeds(as(env, PARENT).doc(`${KET}/legacy`).delete());
});

// ---- labs (js/labs.js buildDocFromForm)
const labPayload = (o = {}) => ({
  when: F.Timestamp.fromDate(new Date('2026-12-01T00:00:00')),
  date: '2026-12-01',
  nextDue: F.Timestamp.fromDate(new Date('2027-03-01T00:00:00')),
  type: 'full',
  hba1c: { value: 7.4, note: null },
  lipid: { tc: 150, ldl: 90, hdl: 45, tg: 110, note: null },
  thyroid: { tsh: 2.1, ft4: 1.2, note: null },
  renal: { microalb_creat: 10, creatinine: 0.5, note: null },
  celiac: { ttg: 3, result: 'negative', iga: 80, note: null },
  preventive: {
    eye_status: 'normal', eye_date: '2026-11-01', eye_note: null,
    foot_status: 'normal', foot_date: '2026-11-01', foot_note: null,
  },
  generalNote: null,
  createdAt: F.FieldValue.serverTimestamp(), updatedAt: F.FieldValue.serverTimestamp(),
  createdByUid: PARENT,
  ...o,
});
test('labs: full UI payload succeeds for parent and signed doctor', async () => {
  await reset();
  await assertSucceeds(create(PARENT, LABS, 'l1', labPayload()));
  await assertSucceeds(create(DOC, LABS, 'l2', labPayload({ createdByUid: DOC })));
  // minimal/legacy shapes stay fine, including string `when` from old docs/tests
  await assertSucceeds(create(PARENT, LABS, 'l3', { when: '2026-03-03' }));
  await assertSucceeds(create(DOC, LABS, 'l4', { createdByUid: DOC, when: '2026-02-02' }));
});
test('labs: bad date/note/result/preventive shapes are rejected', async () => {
  await reset();
  const bad = [
    { date: '01/12/2026' }, { generalNote: 42 }, { generalNote: 'x'.repeat(2001) },
    { hba1c: { value: 7, note: 42 } }, { celiac: { ttg: 3, result: 42, iga: null, note: null } },
    { preventive: 'x' }, { nextDue: '2027-03-01' }, { when: 12345 },
    { hba1c: { value: '7.4', note: null } },
  ];
  for (let i = 0; i < bad.length; i++) {
    await assertFails(create(PARENT, LABS, 'bad' + i, labPayload(bad[i])));
  }
});
test('labs: legacy doc unrelated update succeeds; merge save still works', async () => {
  await reset();
  await seed(`${LABS}/legacy`, { date: 'bad-date', generalNote: 42, hba1c: { value: 7, note: 42 } });
  await assertSucceeds(as(env, PARENT).doc(`${LABS}/legacy`).update({ note: 'n' }));
  await assertFails(as(env, PARENT).doc(`${LABS}/legacy`).update({ generalNote: 43 }));
  // labs.js saves edits with setDoc merge of the whole form
  await assertSucceeds(create(PARENT, LABS, 'm1', labPayload()));
  await assertSucceeds(as(env, PARENT).doc(`${LABS}/m1`).set(labPayload({ generalNote: 'ok' }), { merge: true }));
});

// ---- visits (js/visits.js handleSaveVisit + applied/labsCompleted/attachments updates)
const visitPayload = (o = {}) => ({
  date: '2026-12-10', time: '11:30', type: 'متابعة دورية', doctorName: 'طبيب وهمي',
  reason: 'متابعة', summary: 'ملخص وهمي', recommendations: 'توصيات وهمية',
  longActingChange: '', mealDosesChange: '',
  labsRequested: ['HbA1c', 'TSH'], followUpDate: '2027-03-10',
  applied: false, weight: 45, height: 140, bmi: 23, bloodPressure: '110/70',
  createdAt: F.FieldValue.serverTimestamp(), updatedAt: F.FieldValue.serverTimestamp(),
  createdByUid: PARENT,
  ...o,
});
test('visits: full UI payload succeeds; attachments update succeeds', async () => {
  await reset();
  await assertSucceeds(create(PARENT, VISITS, 'v1', visitPayload()));
  await assertSucceeds(as(env, PARENT).doc(`${VISITS}/v1`).update({
    attachments: [{ name: 'report.pdf', url: 'https://example.invalid/r', path: 'parents/x/visits/v1/report.pdf' }],
  }));
  await assertSucceeds(create(DOC, VISITS, 'v2', visitPayload({ createdByUid: DOC })));
  await assertSucceeds(create(PARENT, VISITS, 'v3', { when: '2026-03-03' }));
});
test('visits: bad types/ranges/sizes are rejected', async () => {
  await reset();
  const bad = [
    { date: '10/12/2026' }, { time: '25:99' }, { applied: 'true' },
    { weight: '45' }, { weight: 500 }, { height: 10 }, { bmi: 200 },
    { summary: 'x'.repeat(2001) }, { doctorName: 42 },
    { labsRequested: 'HbA1c' }, { labsRequested: Array.from({ length: 51 }, () => 'x') },
    { attachments: Array.from({ length: 21 }, () => ({ name: 'x' })) },
    { followUpDate: 'soon' },
  ];
  for (let i = 0; i < bad.length; i++) {
    await assertFails(create(PARENT, VISITS, 'bad' + i, visitPayload(bad[i])));
  }
});
test('visits: applied/labsCompleted separate updates succeed on legacy doc', async () => {
  await reset();
  await seed(`${VISITS}/legacy`, { type: 'x', date: 'bad', weight: 'old', applied: false, labsRequested: ['HbA1c'] });
  await assertSucceeds(as(env, PARENT).doc(`${VISITS}/legacy`).update({ applied: true }));
  await assertSucceeds(as(env, PARENT).doc(`${VISITS}/legacy`).update({ labsCompleted: ['HbA1c'] }));
  await assertFails(as(env, PARENT).doc(`${VISITS}/legacy`).update({ applied: 'yes' }));
  await assertFails(as(env, PARENT).doc(`${VISITS}/legacy`).update({ labsCompleted: 'HbA1c' }));
});

// ---- lab_orders (js/doctor-child.js sendLabOrder; family updates/deletes)
const orderPayload = (o = {}) => ({
  tests: ['HbA1c', 'TSH'], notes: null,
  orderedByDoctorId: DOC, orderedByDoctorName: 'طبيب وهمي',
  status: 'pending', dateStr: '2026-12-16',
  createdAt: F.FieldValue.serverTimestamp(),
  ...o,
});
test('lab_orders: doctor creates pending order signed with own uid', async () => {
  await reset();
  await assertSucceeds(create(DOC, ORDERS, 'o1', orderPayload()));
  await assertFails(create(DOC, ORDERS, 'o2', orderPayload({ orderedByDoctorId: PARENT })));
  await assertFails(create(STRANGER, ORDERS, 'o3', orderPayload({ orderedByDoctorId: STRANGER })));
});
test('lab_orders: empty tests / non-pending start / bad shapes are rejected', async () => {
  await reset();
  const bad = [
    { tests: [] }, { tests: 'HbA1c' },
    { tests: Array.from({ length: 51 }, () => 'x') },
    { status: 'done' }, { status: 42 }, { dateStr: '16/12/2026' },
    { notes: 'x'.repeat(2001) }, { orderedByDoctorName: 42 },
  ];
  for (let i = 0; i < bad.length; i++) {
    await assertFails(create(DOC, ORDERS, 'bad' + i, orderPayload(bad[i])));
  }
});
test('lab_orders: family status update and delete succeed; legacy doc compatible', async () => {
  await reset();
  await assertSucceeds(create(DOC, ORDERS, 'o1', orderPayload()));
  await assertSucceeds(as(env, PARENT).doc(`${ORDERS}/o1`).update({ status: 'done' }));
  await assertFails(as(env, PARENT).doc(`${ORDERS}/o1`).update({ tests: [] }));
  await seed(`${ORDERS}/legacy`, { tests: 'old', status: 'pending' });
  await assertSucceeds(as(env, PARENT).doc(`${ORDERS}/legacy`).update({ status: 'done' }));
  await assertSucceeds(as(env, PARENT).doc(`${ORDERS}/legacy`).delete());
  // doctor still cannot update/delete orders (permission unchanged)
  await assertFails(as(env, DOC).doc(`${ORDERS}/o1`).update({ status: 'pending' }));
});
