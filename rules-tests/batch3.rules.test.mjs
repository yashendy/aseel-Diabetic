import test from 'node:test';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { setup, as, PARENT } from './helpers.mjs';

let env;
test.before(async () => { env = await setup(); });
test.after(async () => { await env.cleanup(); });
const ts = () => firebase.firestore.FieldValue.serverTimestamp();
const req = (extra = {}) => ({ name: 'x', category: 'y', notes: 'n', status: 'pending', requestedByUid: PARENT, createdAt: ts(), ...extra });
const col = () => as(env, PARENT).collection('admin/global/foodRequests');

test('foodRequests: per100 with carbs_g number ok', async () => { await assertSucceeds(col().add(req({ per100: { carbs_g: 12 } }))); });
test('foodRequests: per100 with null carbs ok', async () => { await assertSucceeds(col().add(req({ per100: { carbs_g: null } }))); });
test('foodRequests: no per100 ok', async () => { await assertSucceeds(col().add(req())); });
test('foodRequests: per100 string rejected', async () => { await assertFails(col().add(req({ per100: 'x'.repeat(500) }))); });
test('foodRequests: per100 list rejected', async () => { await assertFails(col().add(req({ per100: [1, 2] }))); });
test('foodRequests: per100 with 13 keys rejected', async () => {
  const m = {}; for (let i = 0; i < 13; i++) m['k' + i] = i;
  await assertFails(col().add(req({ per100: m })));
});

// ── بلاغات الأصناف (type = report) ──
const rep = (extra = {}) => req({ type: 'report', foodId: 'f1', reason: 'no-gi', ...extra });
test('foodRequests report: valid report ok', async () => { await assertSucceeds(col().add(rep())); });
test('foodRequests report: all reasons ok', async () => {
  for (const reason of ['wrong-value', 'no-gi', 'allergens', 'image', 'other']) await assertSucceeds(col().add(rep({ reason })));
});
test('foodRequests report: missing foodId rejected', async () => { await assertFails(col().add(req({ type: 'report', reason: 'no-gi' }))); });
test('foodRequests report: unknown reason rejected', async () => { await assertFails(col().add(rep({ reason: 'zzz' }))); });
test('foodRequests report: empty foodId rejected', async () => { await assertFails(col().add(rep({ foodId: '' }))); });
test('foodRequests report: unknown type rejected', async () => { await assertFails(col().add(req({ type: 'hack' }))); });
test('foodRequests: add request cannot carry foodId or reason', async () => {
  await assertFails(col().add(req({ foodId: 'f1' })));
  await assertFails(col().add(req({ reason: 'other' })));
});
test('foodRequests: explicit type add ok', async () => { await assertSucceeds(col().add(req({ type: 'add' }))); });
test('foodRequests report: extra key rejected', async () => { await assertFails(col().add(rep({ extra: 1 }))); });
