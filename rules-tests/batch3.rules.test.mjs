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
