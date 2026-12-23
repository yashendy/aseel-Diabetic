import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { setup, as, PARENT, DOC, STRANGER, CHILD_PATH } from './helpers.mjs';

const VIEW = 'viewerUid', LOG = 'loggerUid', NEW = 'newCgUid';
const CODE = 'CARE-ABCDEFGH', CODE2 = 'CARE-JKLMNPQR', USED = 'CARE-STUVWXYZ', OLD = 'CARE-23456789';
const F = firebase.firestore;
const ts = () => F.FieldValue.serverTimestamp();
const inH = (h) => F.Timestamp.fromDate(new Date(Date.now() + h * 3600e3));
let env;
const M = `${CHILD_PATH}/measurements`, MEALS = `${CHILD_PATH}/meals`, BASAL = `${CHILD_PATH}/basalLogs`;

async function fresh(care = { [VIEW]: { role: 'viewer', name: 'v' }, [LOG]: { role: 'logger', name: 'l' } }) {
  if (env) await env.cleanup();
  env = await setup({ caregivers: care });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc(`${M}/own`).set({ value: 100, createdBy: LOG });
    await db.doc(`${M}/other`).set({ value: 120, createdBy: PARENT });
    await db.doc(`${MEALS}/own`).set({ carbs: 10, createdBy: LOG });
    await db.doc(`${MEALS}/other`).set({ carbs: 20 });
    await db.doc(`${BASAL}/b1`).set({ dose: 5 });
    await db.doc(`${CHILD_PATH}/presetMeals/p1`).set({ name: 'x' });
    await db.doc(`${CHILD_PATH}/labs/l1`).set({ when: '2026-01-01' });
    await db.doc(`${CHILD_PATH}/visits/v1`).set({ type: 'x' });
    await db.doc(`${CHILD_PATH}/ketones/k1`).set({ v: 1 });
    await db.doc(`caregiverInvites/${CODE}`).set({ parentId: PARENT, childId: 'c1', role: 'logger', used: false, expiresAt: inH(24), createdAt: new Date() });
    await db.doc(`caregiverInvites/${CODE2}`).set({ parentId: PARENT, childId: 'c1', role: 'viewer', used: false, expiresAt: inH(24), createdAt: new Date() });
    await db.doc(`caregiverInvites/${USED}`).set({ parentId: PARENT, childId: 'c1', role: 'logger', used: true, redeemedBy: STRANGER, expiresAt: inH(24) });
    await db.doc(`caregiverInvites/${OLD}`).set({ parentId: PARENT, childId: 'c1', role: 'logger', used: false, expiresAt: F.Timestamp.fromDate(new Date(Date.now() - 3600e3)) });
    await db.doc('parents/otherParent/children/x1').set({ name: 'other child' });
    await db.doc(`caregiverInvites/CARE-ZZZZZZZZ`).set({ parentId: 'otherParent', childId: 'x1', role: 'logger', used: false, expiresAt: inH(24) });
  });
}
test.before(async () => { await fresh(); });
test.after(async () => { await env.cleanup(); });

// join helper: redeem invite + add own key in one batch
const join = (uid, code, role, extra = {}, entry = {}) => {
  const db = as(env, uid);
  const b = db.batch();
  b.update(db.doc(`caregiverInvites/${code}`), { used: true, redeemedBy: uid, redeemedAt: ts() });
  b.update(db.doc(CHILD_PATH), { [`caregivers.${uid}`]: { role, name: 'n', addedAt: ts(), inviteCode: code, ...entry }, ...extra });
  return b.commit();
};

// ---- reading
test('nonexistent invite code: get is a clean miss for a signed-in user, denied when signed out', async () => {
  const snap = await assertSucceeds(as(env, STRANGER).doc('caregiverInvites/CARE-NOSUCHXX').get());
  assert.equal(snap.exists, false);
  await assertFails(env.unauthenticatedContext().firestore().doc('caregiverInvites/CARE-NOSUCHXX').get());
});
test('viewer and logger read child, measurements, meals, basal, presets', async () => {
  await fresh();
  for (const uid of [VIEW, LOG]) {
    const d = as(env, uid);
    await assertSucceeds(d.doc(CHILD_PATH).get());
    await assertSucceeds(d.doc(`${M}/own`).get());
    await assertSucceeds(d.collection(M).get());
    await assertSucceeds(d.collection(MEALS).get());
    await assertSucceeds(d.collection(BASAL).get());
    await assertSucceeds(d.collection(`${CHILD_PATH}/presetMeals`).get());
  }
});
test('caregivers cannot read labs, visits, ketones, regimen history, lab orders', async () => {
  for (const uid of [VIEW, LOG]) {
    const d = as(env, uid);
    await assertFails(d.doc(`${CHILD_PATH}/labs/l1`).get());
    await assertFails(d.doc(`${CHILD_PATH}/visits/v1`).get());
    await assertFails(d.doc(`${CHILD_PATH}/ketones/k1`).get());
    await assertFails(d.collection(`${CHILD_PATH}/regimen_history`).get());
    await assertFails(d.collection(`${CHILD_PATH}/lab_orders`).get());
  }
});
test('stranger reads nothing', async () => {
  const d = as(env, STRANGER);
  await assertFails(d.doc(CHILD_PATH).get());
  await assertFails(d.collection(M).get());
});
test('doctor and owner reads are unchanged', async () => {
  await assertSucceeds(as(env, DOC).collection(M).get());
  await assertSucceeds(as(env, PARENT).collection(MEALS).get());
});

// ---- viewer is read-only
test('viewer cannot create measurement, meal or basal log', async () => {
  const d = as(env, VIEW);
  await assertFails(d.collection(M).add({ value: 1, createdBy: VIEW }));
  await assertFails(d.collection(MEALS).add({ carbs: 1, createdBy: VIEW }));
  await assertFails(d.collection(BASAL).add({ dose: 1, createdBy: VIEW }));
});

// ---- logger
test('logger creates records signed with own uid', async () => {
  const d = as(env, LOG);
  await assertSucceeds(d.collection(M).add({ value: 1, createdBy: LOG }));
  await assertSucceeds(d.collection(MEALS).add({ carbs: 1, createdBy: LOG, dose: 2 }));
  await assertSucceeds(d.collection(BASAL).add({ dose: 1, createdBy: LOG }));
});
test('logger cannot create unsigned or wrongly signed records', async () => {
  const d = as(env, LOG);
  await assertFails(d.collection(M).add({ value: 1 }));
  await assertFails(d.collection(M).add({ value: 1, createdBy: PARENT }));
  await assertFails(d.collection(MEALS).add({ carbs: 1 }));
  await assertFails(d.collection(BASAL).add({ dose: 1, createdBy: DOC }));
});
test('logger edits and deletes only own records', async () => {
  await fresh();
  const d = as(env, LOG);
  await assertSucceeds(d.doc(`${M}/own`).update({ value: 101 }));
  await assertFails(d.doc(`${M}/other`).update({ value: 1 }));
  await assertFails(d.doc(`${M}/own`).update({ createdBy: PARENT }));
  await assertSucceeds(d.doc(`${MEALS}/own`).update({ carbs: 11 }));
  await assertFails(d.doc(`${MEALS}/other`).update({ carbs: 1 }));
  await assertFails(d.doc(`${M}/other`).delete());
  await assertFails(d.doc(`${BASAL}/b1`).delete());
  await assertSucceeds(d.doc(`${M}/own`).delete());
  await assertSucceeds(d.doc(`${MEALS}/own`).delete());
});
test('viewer cannot edit or delete anything', async () => {
  const d = as(env, VIEW);
  await assertFails(d.doc(`${M}/other`).update({ value: 1 }));
  await assertFails(d.doc(`${M}/other`).delete());
});
test('logger cannot change child settings, delete child, write presets or other subcollections', async () => {
  const d = as(env, LOG);
  await assertFails(d.doc(CHILD_PATH).update({ cf: 40 }));
  await assertFails(d.doc(CHILD_PATH).update({ sharingConsent: { doctor: false } }));
  await assertFails(d.doc(CHILD_PATH).update({ assignedDoctor: LOG }));
  await assertFails(d.doc(CHILD_PATH).delete());
  await assertFails(d.doc(`${CHILD_PATH}/presetMeals/p1`).update({ name: 'y' }));
  await assertFails(d.collection(`${CHILD_PATH}/ketones`).add({ v: 1 }));
  await assertFails(d.collection(`${CHILD_PATH}/labs`).add({ when: '2026-01-01', createdByUid: LOG }));
  await assertFails(d.doc(`parents/${PARENT}`).get());
});
test('logger cannot promote own role or add another caregiver', async () => {
  const d = as(env, LOG);
  await assertFails(d.doc(CHILD_PATH).update({ [`caregivers.${LOG}.role`]: 'viewer' }));
  await assertFails(d.doc(CHILD_PATH).update({ [`caregivers.${VIEW}.role`]: 'logger' }));
  await assertFails(d.doc(CHILD_PATH).update({ [`caregivers.${NEW}`]: { role: 'logger', inviteCode: CODE } }));
});

// ---- parent changes a caregiver's role (caregiver-ui.js role selector)
test('parent can change a caregiver role both ways, and the new role takes effect', async () => {
  await fresh();
  const p = as(env, PARENT);
  await assertSucceeds(p.doc(CHILD_PATH).update({ [`caregivers.${VIEW}.role`]: 'logger' }));
  await assertSucceeds(as(env, VIEW).collection(M).add({ value: 90, createdBy: VIEW }));
  await assertSucceeds(p.doc(CHILD_PATH).update({ [`caregivers.${LOG}.role`]: 'viewer' }));
  await assertFails(as(env, LOG).collection(M).add({ value: 95, createdBy: LOG }));
  await assertSucceeds(as(env, LOG).collection(M).get()); // ما زال يقرأ
});
test('only the parent can change roles: caregivers, doctor and strangers cannot', async () => {
  await fresh();
  for (const uid of [VIEW, LOG, DOC, STRANGER]) {
    await assertFails(as(env, uid).doc(CHILD_PATH).update({ [`caregivers.${VIEW}.role`]: 'logger' }));
  }
});

// ---- join via invite
test('join: valid invite redeemed in the same batch adds the caregiver', async () => {
  await fresh();
  await assertSucceeds(join(NEW, CODE, 'logger'));
  await assertSucceeds(as(env, NEW).collection(M).get());
  await assertSucceeds(as(env, NEW).collection(M).add({ value: 5, createdBy: NEW }));
});
test('join: viewer invite gives a read-only role', async () => {
  await fresh();
  await assertSucceeds(join(NEW, CODE2, 'viewer'));
  await assertFails(as(env, NEW).collection(M).add({ value: 5, createdBy: NEW }));
});
test('join: adding the key without redeeming the invite is denied', async () => {
  await fresh();
  await assertFails(as(env, NEW).doc(CHILD_PATH).update({ [`caregivers.${NEW}`]: { role: 'logger', name: 'n', inviteCode: CODE } }));
});
test('join: redeeming only (no key) leaves no access', async () => {
  await fresh();
  const d = as(env, NEW);
  await assertSucceeds(d.doc(`caregiverInvites/${CODE}`).update({ used: true, redeemedBy: NEW, redeemedAt: ts() }));
  await assertFails(d.doc(CHILD_PATH).get());
});
test('join: role must match the invite', async () => {
  await fresh();
  await assertFails(join(NEW, CODE2, 'logger'));
});
test('join: invite for another child is rejected', async () => {
  await fresh();
  await assertFails(join(NEW, 'CARE-ZZZZZZZZ', 'logger'));
});
test('join: used invite cannot be redeemed again', async () => {
  await fresh();
  await assertFails(join(NEW, USED, 'logger'));
});
test('join: expired invite is rejected', async () => {
  await fresh();
  await assertFails(join(NEW, OLD, 'logger'));
});
test('join: cannot add a key for someone else', async () => {
  await fresh();
  const db = as(env, NEW);
  const b = db.batch();
  b.update(db.doc(`caregiverInvites/${CODE}`), { used: true, redeemedBy: NEW, redeemedAt: ts() });
  b.update(db.doc(CHILD_PATH), { [`caregivers.${STRANGER}`]: { role: 'logger', name: 'x', addedAt: ts(), inviteCode: CODE } });
  await assertFails(b.commit());
});
test('join: cannot touch other child fields in the same write', async () => {
  await fresh();
  await assertFails(join(NEW, CODE, 'logger', { cf: 10 }));
  await assertFails(join(NEW, CODE, 'logger', { assignedDoctor: NEW }));
});
test('join: extra fields in the caregiver entry are rejected', async () => {
  await fresh();
  await assertFails(join(NEW, CODE, 'logger', {}, { isAdmin: true }));
});
test('join: sixth caregiver is rejected', async () => {
  const five = {};
  for (let i = 1; i <= 5; i++) five['cg' + i] = { role: 'viewer' };
  await fresh(five);
  await assertFails(join(NEW, CODE, 'logger'));
});

// ---- leave and owner management
test('caregiver can remove only own key', async () => {
  await fresh();
  const d = as(env, LOG);
  await assertFails(d.doc(CHILD_PATH).update({ [`caregivers.${VIEW}`]: F.FieldValue.delete() }));
  await assertSucceeds(d.doc(CHILD_PATH).update({ [`caregivers.${LOG}`]: F.FieldValue.delete() }));
  await assertFails(d.collection(M).get());
});
test('owner removes a caregiver and adds up to five', async () => {
  await fresh();
  const d = as(env, PARENT);
  await assertSucceeds(d.doc(CHILD_PATH).update({ [`caregivers.${VIEW}`]: F.FieldValue.delete() }));
  await assertFails(as(env, VIEW).collection(M).get());
  const six = {};
  for (let i = 1; i <= 6; i++) six['cg' + i] = { role: 'viewer' };
  await assertFails(d.doc(CHILD_PATH).update({ caregivers: six }));
});

// ---- invites
const inv = (o = {}) => ({ parentId: PARENT, childId: 'c1', role: 'viewer', inviterName: 'p', childName: 'c', createdAt: ts(), expiresAt: inH(72 - 1), used: false, ...o });
test('owner creates a valid invite for own child', async () => {
  await assertSucceeds(as(env, PARENT).doc('caregiverInvites/CARE-HHHHHHHH').set(inv()));
});
test('invite creation limits', async () => {
  const d = as(env, PARENT);
  await assertFails(d.doc('caregiverInvites/CARE-HHHHHHH2').set(inv({ expiresAt: inH(73) })));
  await assertFails(d.doc('caregiverInvites/CARE-HHHHHHH3').set(inv({ role: 'admin' })));
  await assertFails(d.doc('caregiverInvites/CARE-HHHHHHH4').set(inv({ childId: 'nochild' })));
  await assertFails(d.doc('caregiverInvites/CARE-HHHHHHH5').set(inv({ used: true })));
  await assertFails(d.doc('caregiverInvites/BAD-CODE').set(inv()));
  await assertFails(d.doc('caregiverInvites/CARE-HHHHHHH6').set(inv({ extra: 1 })));
});
test('only the owner can create an invite for a child', async () => {
  await assertFails(as(env, STRANGER).doc('caregiverInvites/CARE-HHHHHHH7').set(inv()));
  await assertFails(as(env, LOG).doc('caregiverInvites/CARE-HHHHHHH8').set(inv()));
  await assertFails(as(env, STRANGER).doc('caregiverInvites/CARE-HHHHHHH9').set(inv({ parentId: STRANGER })));
});
test('invite read: unused is gettable by a signed-in user, never listable by others', async () => {
  await fresh();
  await assertSucceeds(as(env, NEW).doc(`caregiverInvites/${CODE}`).get());
  await assertFails(as(env, NEW).collection('caregiverInvites').get());
  await assertFails(as(env, NEW).doc(`caregiverInvites/${USED}`).get());
  await assertSucceeds(as(env, PARENT).collection('caregiverInvites').where('parentId', '==', PARENT).get());
  await assertFails(env.unauthenticatedContext().firestore().doc(`caregiverInvites/${CODE}`).get());
});
test('owner revokes an unused invite; others cannot delete', async () => {
  await assertFails(as(env, NEW).doc(`caregiverInvites/${CODE}`).delete());
  await assertSucceeds(as(env, PARENT).doc(`caregiverInvites/${CODE}`).delete());
});
