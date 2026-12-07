import test from 'node:test';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { setup, as, PARENT, DOC, OTHER_DOC, STRANGER, CHILD_PATH } from './helpers.mjs';

const VIEW = 'viewerUid', LOG = 'loggerUid', ADMIN = 'adminUid';
const ID = `${CHILD_PATH}/private/identity`;
let env;
async function fresh(over = {}) {
  if (env) await env.cleanup();
  env = await setup({ caregivers: { [VIEW]: { role: 'viewer' }, [LOG]: { role: 'logger' } }, ...over });
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await db.doc(`users/${ADMIN}`).set({ role: 'admin' });
    await db.doc(ID).set({ civilId: '123456789012' });
  });
}
test.before(async () => { await fresh(); });
test.after(async () => { await env.cleanup(); });
const ts = () => firebase.firestore.FieldValue.serverTimestamp();

test('family reads and writes the civil id doc', async () => {
  await assertSucceeds(as(env, PARENT).doc(ID).get());
  await assertSucceeds(as(env, PARENT).doc(ID).set({ civilId: '987654321', updatedAt: ts() }));
});
test('linked doctor with consent reads it, cannot write it', async () => {
  await assertSucceeds(as(env, DOC).doc(ID).get());
  await assertFails(as(env, DOC).doc(ID).set({ civilId: '111111' }));
});
test('admin reads it', async () => { await assertSucceeds(as(env, ADMIN).doc(ID).get()); });
test('viewer and logger caregivers cannot read or write it', async () => {
  for (const u of [VIEW, LOG]) {
    await assertFails(as(env, u).doc(ID).get());
    await assertFails(as(env, u).doc(ID).set({ civilId: '222222' }));
  }
});
test('stranger and unrelated doctor cannot read it; signed-out cannot', async () => {
  await assertFails(as(env, STRANGER).doc(ID).get());
  await assertFails(as(env, OTHER_DOC).doc(ID).get());
  await assertFails(env.unauthenticatedContext().firestore().doc(ID).get());
});
test('doctor loses access when consent is off', async () => {
  await fresh({ sharingConsent: { doctor: false } });
  await assertFails(as(env, DOC).doc(ID).get());
  await assertSucceeds(as(env, PARENT).doc(ID).get());
  await fresh();
});
test('family cannot store extra fields or a non-numeric id; other doc names are denied', async () => {
  await assertFails(as(env, PARENT).doc(ID).set({ civilId: 'abc123', updatedAt: ts() }));
  await assertFails(as(env, PARENT).doc(ID).set({ civilId: '123456', extra: 1 }));
  await assertFails(as(env, PARENT).doc(`${CHILD_PATH}/private/other`).set({ civilId: '123456' }));
  await assertFails(as(env, PARENT).doc(`${CHILD_PATH}/private/other`).get());
});
test('family can delete it', async () => { await assertSucceeds(as(env, PARENT).doc(ID).delete()); await fresh(); });
test('caregiver can still read the child doc (unchanged) but it no longer has to hold the civil id', async () => {
  await assertSucceeds(as(env, VIEW).doc(CHILD_PATH).get());
});
