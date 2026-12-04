import test from 'node:test';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { setup, as, PARENT, DOC, OTHER_DOC, STRANGER, CHILD_PATH } from './helpers.mjs';

const lab = (o = {}) => ({
  date: '2026-11-01', type: 'full',
  hba1c: { value: 7.2, note: null },
  lipid: { tc: 150, ldl: null, hdl: null, tg: null, note: null },
  thyroid: { tsh: 2.1, ft4: null, note: null },
  renal: { microalb_creat: 10, creatinine: null, note: null },
  celiac: { ttg: null, result: 'negative', iga: null, note: null },
  ...o,
});
let env;
test.before(async () => { env = await setup(); });
test.after(async () => { await env.cleanup(); });

const path = `${CHILD_PATH}/labs/l1`;

test('parent can write a normal lab doc', async () => {
  await assertSucceeds(as(env, PARENT).doc(path).set(lab()));
});
test('lab with all-null numeric fields and missing groups is fine', async () => {
  await assertSucceeds(as(env, PARENT).doc(`${CHILD_PATH}/labs/l2`).set({ date: '2026-11-01', hba1c: { value: null } }));
  await assertSucceeds(as(env, PARENT).doc(`${CHILD_PATH}/labs/l3`).set({ date: '2026-11-01', hba1c: null }));
});
test('string in hba1c.value is rejected (create)', async () => {
  await assertFails(as(env, PARENT).doc(`${CHILD_PATH}/labs/x1`).set(lab({ hba1c: { value: '<img src=x onerror=alert(1)>' } })));
});
test('strings in thyroid, renal, lipid, celiac numeric fields are rejected', async () => {
  const db = as(env, PARENT);
  await assertFails(db.doc(`${CHILD_PATH}/labs/x2`).set(lab({ thyroid: { tsh: '<b>' } })));
  await assertFails(db.doc(`${CHILD_PATH}/labs/x3`).set(lab({ renal: { microalb_creat: '<b>' } })));
  await assertFails(db.doc(`${CHILD_PATH}/labs/x4`).set(lab({ lipid: { tc: 'x' } })));
  await assertFails(db.doc(`${CHILD_PATH}/labs/x5`).set(lab({ celiac: { ttg: 'x' } })));
});
test('group that is not a map is rejected', async () => {
  await assertFails(as(env, PARENT).doc(`${CHILD_PATH}/labs/x6`).set(lab({ hba1c: 'x' })));
});
test('merge-update with a bad value is rejected, with a good value allowed', async () => {
  const d = as(env, PARENT).doc(path);
  await assertFails(d.set({ hba1c: { value: 'bad' } }, { merge: true }));
  await assertSucceeds(d.set({ hba1c: { value: 6.9 } }, { merge: true }));
});
test('linked doctor can write a valid lab, a bad one is rejected', async () => {
  const db = as(env, DOC);
  await assertSucceeds(db.doc(`${CHILD_PATH}/labs/d1`).set({ ...lab(), createdByUid: DOC }));
  await assertFails(db.doc(`${CHILD_PATH}/labs/d2`).set({ ...lab({ hba1c: { value: "x" } }), createdByUid: DOC }));
});
test('unlinked doctor and stranger still cannot write or read', async () => {
  await assertFails(as(env, OTHER_DOC).doc(`${CHILD_PATH}/labs/z1`).set(lab()));
  await assertFails(as(env, STRANGER).doc(`${CHILD_PATH}/labs/z2`).set(lab()));
  await assertFails(as(env, STRANGER).doc(path).get());
});
test('reads and deletes keep working for the family', async () => {
  await assertSucceeds(as(env, DOC).doc(path).get());
  await assertFails(as(env, DOC).doc(path).delete());
  await assertSucceeds(as(env, PARENT).doc(path).delete());
});
