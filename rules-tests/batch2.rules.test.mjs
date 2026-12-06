import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { setup, as, PARENT, DOC, OTHER_DOC, STRANGER, CHILD_PATH } from './helpers.mjs';

let env;
const CODE = 'DOC-ABCDEFGH';
test.before(async () => {
  env = await setup();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('users/adminUid').set({ role: 'admin' });
    await db.doc(`parents/${PARENT}/children/c2`).set({ name: 'second', gender: 'male', birthDate: '2016-01-01' });
    await db.doc(`${CHILD_PATH}/visits/old`).set({ type: 'x' });
    await db.doc(`${CHILD_PATH}/visits/byDoc`).set({ type: 'x', createdByUid: DOC });
    await db.doc(`${CHILD_PATH}/labs/old`).set({ when: '2026-01-01' });
    await db.doc(`${CHILD_PATH}/labs/byDoc`).set({ when: '2026-01-01', createdByUid: DOC });
    await db.doc(`linkCodes/${CODE}`).set({ doctorId: OTHER_DOC, used: false, expiresAt: new Date(Date.now() + 3600e3) });
    await db.doc('linkCodes/DOC-USEDUSED').set({ doctorId: OTHER_DOC, used: true, parentId: STRANGER });
  });
});
test.after(async () => { await env.cleanup(); });
const ts = () => firebase.firestore.FieldValue.serverTimestamp();

// ---- opt-in consent
test('doctor reads child with explicit consent {doctor:true}', async () => {
  await assertSucceeds(as(env, DOC).doc(CHILD_PATH).get());
});
test('doctor reads child with consent === true (legacy boolean)', async () => {
  await env.withSecurityRulesDisabled(async (c) => c.firestore().doc(CHILD_PATH).update({ sharingConsent: true }));
  await assertSucceeds(as(env, DOC).doc(CHILD_PATH).get());
  await env.withSecurityRulesDisabled(async (c) => c.firestore().doc(CHILD_PATH).update({ sharingConsent: { doctor: true } }));
});
test('doctor cannot read child with no sharingConsent field', async () => {
  await env.withSecurityRulesDisabled(async (c) => c.firestore().doc(CHILD_PATH).update({ sharingConsent: firebase.firestore.FieldValue.delete() }));
  await assertFails(as(env, DOC).doc(CHILD_PATH).get());
  await env.withSecurityRulesDisabled(async (c) => c.firestore().doc(CHILD_PATH).update({ sharingConsent: { doctor: true } }));
});
test('doctor cannot read child with consent false', async () => {
  await env.withSecurityRulesDisabled(async (c) => c.firestore().doc(CHILD_PATH).update({ sharingConsent: { doctor: false } }));
  await assertFails(as(env, DOC).doc(CHILD_PATH).get());
  await env.withSecurityRulesDisabled(async (c) => c.firestore().doc(CHILD_PATH).update({ sharingConsent: { doctor: true } }));
});
test('parent can toggle consent on and off', async () => {
  await assertSucceeds(as(env, PARENT).doc(CHILD_PATH).update({ sharingConsent: { doctor: false } }));
  await assertSucceeds(as(env, PARENT).doc(CHILD_PATH).update({ sharingConsent: { doctor: true } }));
});

// ---- assignedDoctor only via a used link code
const link = (extra = {}) => ({
  assignedDoctor: OTHER_DOC, assignedDoctorInfo: { uid: OTHER_DOC, name: 'd' },
  parentId: PARENT, linkCode: CODE, sharingConsent: { doctor: true }, ...extra,
});
test('parent sets assignedDoctor with no link code: denied', async () => {
  await assertFails(as(env, PARENT).doc(`parents/${PARENT}/children/c2`).update({ assignedDoctor: OTHER_DOC }));
});
test('parent sets assignedDoctor with a code that is not used: denied', async () => {
  await assertFails(as(env, PARENT).doc(`parents/${PARENT}/children/c2`).update(link()));
});
test('parent sets assignedDoctor citing a code used by someone else: denied', async () => {
  await assertFails(as(env, PARENT).doc(`parents/${PARENT}/children/c2`).update(link({ linkCode: 'DOC-USEDUSED' })));
});
test('parent redeems code in one batch and links child: allowed', async () => {
  const db = as(env, PARENT);
  const b = db.batch();
  b.update(db.doc(`parents/${PARENT}/children/c2`), link());
  b.update(db.doc(`linkCodes/${CODE}`), { used: true, parentId: PARENT, usedAt: ts() });
  await assertSucceeds(b.commit());
});
test('after redeem, code doc is unreadable to a stranger but readable to its parent and doctor', async () => {
  await assertFails(as(env, STRANGER).doc(`linkCodes/${CODE}`).get());
  await assertSucceeds(as(env, PARENT).doc(`linkCodes/${CODE}`).get());
  await assertSucceeds(as(env, OTHER_DOC).doc(`linkCodes/${CODE}`).get());
});
test('parent links with a code naming a different doctor than assignedDoctor: denied', async () => {
  await assertFails(as(env, PARENT).doc(`parents/${PARENT}/children/c2`).update(link({ assignedDoctor: DOC, assignedDoctorInfo: { uid: DOC } })));
});
test('parent removes assignedDoctor: allowed', async () => {
  await assertSucceeds(as(env, PARENT).doc(`parents/${PARENT}/children/c2`).update({
    assignedDoctor: firebase.firestore.FieldValue.delete(), assignedDoctorInfo: firebase.firestore.FieldValue.delete() }));
});
test('admin assigns a doctor with no code: allowed', async () => {
  await assertSucceeds(as(env, 'adminUid').doc(`parents/${PARENT}/children/c2`).update({ assignedDoctor: DOC, assignedDoctorInfo: { uid: DOC } }));
});
test('nonexistent link code: get is a clean miss for a signed-in user, denied when signed out', async () => {
  const snap = await assertSucceeds(as(env, STRANGER).doc('linkCodes/DOC-NOSUCHXX').get());
  assert.equal(snap.exists, false);
  await assertFails(env.unauthenticatedContext().firestore().doc('linkCodes/DOC-NOSUCHXX').get());
});
test('unused code is readable by any signed-in user (needed to redeem)', async () => {
  await env.withSecurityRulesDisabled(async (c) => c.firestore().doc('linkCodes/DOC-FRESHFRE').set({ doctorId: DOC, used: false }));
  await assertSucceeds(as(env, STRANGER).doc('linkCodes/DOC-FRESHFRE').get());
});

// ---- visits / labs: doctor edits only what he created
for (const col of ['visits', 'labs']) {
  test(`${col}: doctor creates with own createdByUid: allowed`, async () => {
    await assertSucceeds(as(env, DOC).collection(`${CHILD_PATH}/${col}`).add({ createdByUid: DOC, when: '2026-02-02' }));
  });
  test(`${col}: doctor creates without createdByUid: denied`, async () => {
    await assertFails(as(env, DOC).collection(`${CHILD_PATH}/${col}`).add({ when: '2026-02-02' }));
  });
  test(`${col}: doctor creates with someone else's createdByUid: denied`, async () => {
    await assertFails(as(env, DOC).collection(`${CHILD_PATH}/${col}`).add({ createdByUid: PARENT }));
  });
  test(`${col}: doctor updates own doc: allowed`, async () => {
    await assertSucceeds(as(env, DOC).doc(`${CHILD_PATH}/${col}/byDoc`).update({ note: 'n' }));
  });
  test(`${col}: doctor updates an older doc without createdByUid: denied`, async () => {
    await assertFails(as(env, DOC).doc(`${CHILD_PATH}/${col}/old`).update({ note: 'n' }));
  });
  test(`${col}: doctor cannot take over a doc by setting createdByUid`, async () => {
    await assertFails(as(env, DOC).doc(`${CHILD_PATH}/${col}/old`).update({ createdByUid: DOC }));
  });
  test(`${col}: other doctor cannot update`, async () => {
    await assertFails(as(env, OTHER_DOC).doc(`${CHILD_PATH}/${col}/byDoc`).update({ note: 'n' }));
  });
  test(`${col}: parent creates and updates anything`, async () => {
    await assertSucceeds(as(env, PARENT).collection(`${CHILD_PATH}/${col}`).add({ when: '2026-03-03' }));
    await assertSucceeds(as(env, PARENT).doc(`${CHILD_PATH}/${col}/old`).update({ note: 'p' }));
  });
}
