import test from 'node:test';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { setup, as, PARENT, DOC, OTHER_DOC, STRANGER, CHILD_PATH } from './helpers.mjs';

let env;
test.before(async () => {
  env = await setup();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('users/adminUid').set({ role: 'admin' });
    await db.doc('admin/global/foodItems/f1').set({ name: 'x' });
    await db.doc('admin/global/foodItems/f1/history/h1').set({ by: 'adminUid', byName: 'Admin' });
  });
});
test.after(async () => { await env.cleanup(); });
const ts = () => firebase.firestore.FieldValue.serverTimestamp();
const hist = (uid) => as(env, uid).collection(`${CHILD_PATH}/regimen_history`);

// ---- regimen_history identity is enforced
test('parent log with own uid, byRole parent, server time: allowed', async () => {
  await assertSucceeds(hist(PARENT).add({ at: ts(), by: PARENT, byRole: 'parent', byName: 'p', changes: [] }));
});
test('parent log carrying doctorName is rejected (spoof)', async () => {
  await assertFails(hist(PARENT).add({ at: ts(), by: PARENT, byRole: 'parent', byName: 'p', doctorName: 'Dr X', changes: [] }));
});
test('parent log carrying doctorId is rejected', async () => {
  await assertFails(hist(PARENT).add({ at: ts(), by: PARENT, byRole: 'parent', doctorId: DOC }));
});
test('parent log with another uid in by is rejected', async () => {
  await assertFails(hist(PARENT).add({ at: ts(), by: DOC, byRole: 'parent' }));
});
test('parent log with forged client time is rejected', async () => {
  await assertFails(hist(PARENT).add({ at: new Date('2020-01-01'), by: PARENT, byRole: 'parent' }));
});
test('parent log claiming byRole doctor is rejected', async () => {
  await assertFails(hist(PARENT).add({ at: ts(), by: PARENT, byRole: 'doctor', doctorName: 'Dr X' }));
});
test('linked doctor log with own uid and server time: allowed (the real client shape)', async () => {
  await assertSucceeds(hist(DOC).add({ at: ts(), timestamp: ts(), by: DOC, byRole: 'doctor', byName: 'd', doctorId: DOC, doctorName: 'd', doctorNote: 'n', cf: 50 }));
});
test('linked doctor cannot sign as another doctor or as parent', async () => {
  await assertFails(hist(DOC).add({ at: ts(), by: OTHER_DOC, byRole: 'doctor', doctorId: OTHER_DOC }));
  await assertFails(hist(DOC).add({ at: ts(), by: DOC, byRole: 'doctor', doctorId: OTHER_DOC }));
  await assertFails(hist(DOC).add({ at: ts(), by: DOC, byRole: 'parent' }));
});
test('doctor log with forged time is rejected', async () => {
  await assertFails(hist(DOC).add({ at: new Date('2020-01-01'), by: DOC, byRole: 'doctor' }));
});
test('unlinked doctor and stranger cannot write history', async () => {
  await assertFails(hist(OTHER_DOC).add({ at: ts(), by: OTHER_DOC, byRole: 'doctor' }));
  await assertFails(hist(STRANGER).add({ at: ts(), by: STRANGER, byRole: 'parent' }));
});
test('admin can still write history; nobody but admin can edit or delete it', async () => {
  await assertSucceeds(hist('adminUid').add({ at: ts(), by: 'adminUid', byRole: 'admin' }));
  const ref = await hist(PARENT).add({ at: ts(), by: PARENT, byRole: 'parent' });
  await assertFails(ref.update({ byRole: 'doctor' }));
  await assertFails(ref.delete());
});
test('family and doctor can still read history', async () => {
  await assertSucceeds(hist(PARENT).get());
  await assertSucceeds(hist(DOC).get());
  await assertFails(hist(STRANGER).get());
});

// ---- food library history is admin only; the library stays readable
test('signed-in user reads food item but not its history', async () => {
  await assertSucceeds(as(env, PARENT).doc('admin/global/foodItems/f1').get());
  await assertFails(as(env, PARENT).doc('admin/global/foodItems/f1/history/h1').get());
  await assertFails(as(env, PARENT).collection('admin/global/foodItems/f1/history').get());
});
test('admin reads and writes food item history', async () => {
  await assertSucceeds(as(env, 'adminUid').doc('admin/global/foodItems/f1/history/h1').get());
  await assertSucceeds(as(env, 'adminUid').collection('admin/global/foodItems/f1/history').add({ by: 'adminUid' }));
  await assertSucceeds(as(env, 'adminUid').doc('admin/global/foodItems/f2').set({ name: 'y' }));
});
test('non-admin cannot write food items', async () => {
  await assertFails(as(env, PARENT).doc('admin/global/foodItems/f3').set({ name: 'z' }));
});
