import test from 'node:test';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { setup, as, PARENT, DOC, STRANGER, CHILD_PATH } from './helpers.mjs';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';

let env;
test.before(async () => {
  env = await setup({ caregivers: { careUid: { role: 'viewer' } } });
});
test.after(async () => { await env.cleanup(); });

const tok = (o = {}) => ({
  token: 'x'.repeat(64), out: true, review: true,
  quietFrom: '23:00', quietTo: '07:00', tz: 'Asia/Kuwait',
  updatedAt: firebase.firestore.FieldValue.serverTimestamp(), ...o,
});
const p = (uid, id = 'a1') => `users/${uid}/pushTokens/${id}`;

test('owner can register their own device token', async () => {
  await assertSucceeds(as(env, PARENT).doc(p(PARENT)).set(tok()));
});
test('owner can update prefs and delete their token', async () => {
  const db = as(env, PARENT);
  await assertSucceeds(db.doc(p(PARENT)).set(tok({ out: false })));
  await assertSucceeds(db.doc(p(PARENT)).delete());
});
test('quiet hours and tz are optional', async () => {
  const { quietFrom, quietTo, tz, ...bare } = tok();
  await assertSucceeds(as(env, PARENT).doc(p(PARENT, 'b1')).set(bare));
});
test('nobody else can read or write a user token: stranger, doctor, caregiver', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => { await ctx.firestore().doc(p(PARENT, 'c1')).set({ token: 'y'.repeat(64), out: true, review: true }); });
  for (const uid of [STRANGER, DOC, 'careUid']) {
    const db = as(env, uid);
    await assertFails(db.doc(p(PARENT, 'c1')).get());
    await assertFails(db.doc(p(PARENT, 'c2')).set(tok()));
    await assertFails(db.doc(p(PARENT, 'c1')).delete());
  }
});
test('a user cannot register a token under another user', async () => {
  await assertFails(as(env, STRANGER).doc(p(PARENT, 'd1')).set(tok()));
});
test('unknown keys are rejected', async () => {
  await assertFails(as(env, PARENT).doc(p(PARENT, 'e1')).set(tok({ childName: 'x' })));
});
test('missing required keys / wrong types are rejected', async () => {
  const db = as(env, PARENT);
  await assertFails(db.doc(p(PARENT, 'f1')).set(tok({ out: 'yes' })));
  await assertFails(db.doc(p(PARENT, 'f2')).set(tok({ token: 'short' })));
  await assertFails(db.doc(p(PARENT, 'f3')).set(tok({ token: 5 })));
  await assertFails(db.doc(p(PARENT, 'f4')).set(tok({ tz: 'z'.repeat(65) })));
  await assertFails(db.doc(p(PARENT, 'f5')).set(tok({ quietFrom: '123456' })));
  const { review, ...noReview } = tok();
  await assertFails(db.doc(p(PARENT, 'f6')).set(noReview));
});
test('updatedAt must be the server time', async () => {
  await assertFails(as(env, PARENT).doc(p(PARENT, 'g1')).set(tok({ updatedAt: new Date('2020-01-01') })));
});
test('oversized doc id is rejected', async () => {
  await assertFails(as(env, PARENT).doc(p(PARENT, 'i'.repeat(65))).set(tok()));
});
test('push state doc under a child is not reachable by any client', async () => {
  const path = `${CHILD_PATH}/private/pushState`;
  await env.withSecurityRulesDisabled(async (ctx) => { await ctx.firestore().doc(path).set({ lastOut: 1 }); });
  for (const uid of [PARENT, DOC, STRANGER, 'careUid']) {
    await assertFails(as(env, uid).doc(path).get());
    await assertFails(as(env, uid).doc(path).set({ lastOut: 0 }));
  }
});

test('severeEpisodes is server-only: no client (parent, caregiver, doctor, stranger) can read or write it', async () => {
  const path = `severeEpisodes/${PARENT}__child1`;
  for (const uid of [PARENT, 'careUid', DOC, STRANGER]) {
    const db = as(env, uid);
    await assertFails(db.doc(path).get());
    await assertFails(db.doc(path).set({ open: true, parentId: PARENT, childId: 'child1' }));
    await assertFails(db.doc(path).delete());
  }
});

test('basal pref is an optional boolean on the token', async () => {
  const db = as(env, PARENT);
  await assertSucceeds(db.doc(p(PARENT, 'c1')).set(tok({ basal: true })));
  await assertSucceeds(db.doc(p(PARENT, 'c2')).set(tok({ basal: false })));
  await assertFails(db.doc(p(PARENT, 'c3')).set(tok({ basal: 'yes' })));
});

test('basalEpisodes is server-only: no client can read or write it', async () => {
  const path = `basalEpisodes/2026-12-22__${PARENT}__child1`;
  for (const uid of [PARENT, 'careUid', DOC, STRANGER]) {
    const db = as(env, uid);
    await assertFails(db.doc(path).get());
    await assertFails(db.doc(path).set({ open: true, parentId: PARENT, childId: 'child1' }));
    await assertFails(db.doc(path).delete());
  }
});
