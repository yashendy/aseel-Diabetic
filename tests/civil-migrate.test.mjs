import test from 'node:test';
import assert from 'node:assert/strict';
import { runCivilMigration } from '../tools/migrate-civil.mjs';

// قاعدة بيانات وهمية صغيرة: مسار -> بيانات
function fakeDb(store) {
  const ref = (path) => ({
    path, id: path.split('/').pop(),
    get: async () => ({ exists: path in store, data: () => store[path] }),
    set: async (v) => { store[path] = v; },
    update: async (u) => { const c = store[path]; for (const k of Object.keys(u)) { if (u[k] === DEL) { if (k.startsWith('identity.')) { if (c.identity) delete c.identity[k.slice(9)]; } else delete c[k]; } } },
    collection: (n) => ({ doc: (i) => ref(`${path}/${n}/${i}`) }),
    parent: { parent: { id: path.split('/')[1] } },
  });
  return { collectionGroup: () => ({ get: async () => ({ docs: Object.keys(store).filter(p => /^parents\/[^/]+\/children\/[^/]+$/.test(p)).map(p => { const r = ref(p); return { id: r.id, ref: r, data: () => store[p] }; }) }) }) };
}
const DEL = Symbol('del');
const FV = { delete: () => DEL, serverTimestamp: () => 'TS' };

test('dry run changes nothing', async () => {
  const store = { 'parents/p1/children/c1': { name: 'a', identity: { civilId: '123456789', dob: 'x' } } };
  const r = await runCivilMigration({ db: fakeDb(store), FieldValue: FV, log: () => {} });
  assert.equal(r.summary.withCivil, 1); assert.equal(r.summary.migrated, 0);
  assert.equal(store['parents/p1/children/c1'].identity.civilId, '123456789');
  assert.ok(!('parents/p1/children/c1/private/identity' in store));
});
test('apply copies, verifies, then removes legacy fields, keeps other identity fields, writes backup', async () => {
  const store = { 'parents/p1/children/c1': { name: 'a', nationalId: '٩٨٧٦٥٤٣٢١', identity: { civilId: '123 456-789', dob: 'x' } }, 'parents/p2/children/c2': { name: 'b' } };
  let backupFile = null;
  const r = await runCivilMigration({ db: fakeDb(store), FieldValue: FV, apply: true, log: () => {}, write: (f, c) => { backupFile = [f, c]; }, mkdir: () => {} });
  assert.equal(r.summary.migrated, 1);
  assert.equal(store['parents/p1/children/c1/private/identity'].civilId, '123456789');
  const c = store['parents/p1/children/c1'];
  assert.equal(c.identity.civilId, undefined); assert.equal(c.nationalId, undefined); assert.equal(c.identity.dob, 'x');
  assert.match(backupFile[1], /123 456-789/);
});
test('invalid format is skipped and kept', async () => {
  const store = { 'parents/p1/children/c1': { identity: { civilId: 'abc' } } };
  const r = await runCivilMigration({ db: fakeDb(store), FieldValue: FV, apply: true, log: () => {}, write: () => {}, mkdir: () => {} });
  assert.equal(r.summary.invalid, 1); assert.equal(store['parents/p1/children/c1'].identity.civilId, 'abc');
});
test('rerun is idempotent', async () => {
  const store = { 'parents/p1/children/c1': { identity: { civilId: '123456789' } } };
  const o = { db: fakeDb(store), FieldValue: FV, apply: true, log: () => {}, write: () => {}, mkdir: () => {} };
  await runCivilMigration(o); const r2 = await runCivilMigration(o);
  assert.equal(r2.summary.withCivil, 0);
  assert.equal(store['parents/p1/children/c1/private/identity'].civilId, '123456789');
});
