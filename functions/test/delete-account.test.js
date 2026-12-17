"use strict";

// اختبارات حذف حساب ولي الأمر (#84 شريحة 3) — بيانات وهمية بالكامل.

const test = require("node:test");
const assert = require("node:assert");
const { deleteParentAccount } = require("../delete-account");

const UID = "parent-dummy";
const NOW = 1_800_000_000_000;

function fakeDb(seed = {}) {
  const store = new Map(Object.entries(seed));
  const snapOf = (path) => ({ exists: store.has(path), data: () => store.get(path), ref: docRef(path) });
  function docRef(path) {
    return {
      path, id: path.split("/").pop(),
      get: async () => snapOf(path),
      set: async (data, opts) => store.set(path, opts && opts.merge ? { ...(store.get(path) || {}), ...data } : data),
      update: async (fields) => {
        const cur = { ...(store.get(path) || {}) };
        for (const [k, v] of Object.entries(fields)) {
          const parts = k.split(".");
          let o = cur;
          for (const p of parts.slice(0, -1)) o = o[p] = { ...(o[p] || {}) };
          if (v === "__DELETE__") delete o[parts.pop()]; else o[parts.pop()] = v;
        }
        store.set(path, cur);
      },
      delete: async () => store.delete(path),
      collection: (name) => colRef(`${path}/${name}`),
      listCollections: async () => {
        const names = new Set();
        for (const p of store.keys()) if (p.startsWith(path + "/")) names.add(p.slice(path.length + 1).split("/")[0]);
        return [...names].map((n) => colRef(`${path}/${n}`));
      },
    };
  }
  function queryOf(paths) {
    return { get: async () => ({ size: paths.length, docs: paths.map((p) => ({ ref: docRef(p), data: () => store.get(p) })) }) };
  }
  const direct = (path) => [...store.keys()].filter((p) => p.startsWith(path + "/") && !p.slice(path.length + 1).includes("/"));
  function colRef(path) {
    return {
      id: path.split("/").pop(), path,
      where: (field, _op, value) => queryOf(direct(path).filter((p) => store.get(p) && store.get(p)[field] === value)),
      count: () => ({ get: async () => ({ data: () => ({ count: direct(path).length }) }) }),
      get: async () => queryOf(direct(path)).get(),
    };
  }
  return {
    store, doc: docRef, collection: colRef,
    collectionGroup: (name) => ({
      where: (field, _op, value) => queryOf([...store.keys()].filter((p) =>
        p.split("/").slice(-2, -1)[0] === name && store.get(p) && store.get(p)[field] === value)),
    }),
    batch: () => {
      const ops = [];
      return { delete: (ref) => ops.push(ref.path), commit: async () => ops.forEach((p) => store.delete(p)) };
    },
    recursiveDelete: async (ref) => {
      for (const p of [...store.keys()]) if (p === ref.path || p.startsWith(ref.path + "/")) store.delete(p);
    },
  };
}

function fakeBucket(names = []) {
  const files = new Set(names);
  return {
    files,
    getFiles: async ({ prefix }) => [[...files].filter((n) => n.startsWith(prefix)).map((name) => ({ name }))],
    deleteFiles: async ({ prefix }) => { for (const n of [...files]) if (n.startsWith(prefix)) files.delete(n); },
  };
}

function seed() {
  return {
    [`users/${UID}`]: { role: "parent", name: "وهمي" },
    [`parents/${UID}`]: { name: "وهمي" },
    [`parents/${UID}/children/k1`]: { name: "طفل 1", assignedDoctor: "doc-dummy" },
    [`parents/${UID}/children/k1/measurements/m1`]: { value: 120 },
    [`parents/${UID}/children/k1/private/identity`]: { civilId: "000" },
    [`parents/${UID}/children/k2`]: { name: "طفل 2" },
    [`parents/${UID}/children/k2/labs/l1`]: { hba1c: 7 },
    [`doctors/doc-dummy/patients/k1`]: { childId: "k1", parentId: UID },
    "parents/other-dummy/children/k9": { name: "طفل أسرة أخرى", caregivers: { [UID]: { role: "viewer", name: "وهمي" }, keep: { role: "logger" } } },
    "caregiverInvites/inv-out": { parentId: UID, childId: "k1", childName: "طفل 1" },
    "caregiverInvites/inv-in": { parentId: "other-dummy", childId: "k9", redeemedBy: UID },
    "admin/global/foodRequests/r1": { requestedByUid: UID, childId: "k1" },
    "admin/global/featureSuggestions/s1": { requestedByUid: UID },
    "admin/global/foodRequests/r2": { requestedByUid: "someone-else" },
    [`aiUsage/${UID}`]: { count: 3 },
    [`aiUsage/usda_${UID}`]: { count: 1 },
    "aiUsage/global-2026-12-17": { count: 99 },
  };
}

function deps(db, bucket, authAdmin) {
  return { db, bucket, authAdmin, serverTimestamp: () => "TS", deleteField: () => "__DELETE__", now: () => NOW };
}

test("full account deletion leaves no remnants, other family intact", async () => {
  const db = fakeDb(seed());
  const bucket = fakeBucket([`parents/${UID}/children/k1/visits/v1/a.pdf`]);
  const deleted = [];
  const authAdmin = { deleteUser: async (u) => deleted.push(u) };
  const r = await deleteParentAccount(deps(db, bucket, authAdmin), { uid: UID, authTime: NOW / 1000 - 60 });
  assert.equal(r.deleted, true);
  assert.equal(r.counts.children, 2);
  assert.deepEqual(deleted, [UID]);
  const left = [...db.store.keys()];
  assert.ok(!left.some((p) => p.includes(UID) && !p.startsWith("deletionAudit/")), left.join(","));
  assert.ok(left.includes("parents/other-dummy/children/k9"));
  assert.deepEqual(db.store.get("parents/other-dummy/children/k9").caregivers, { keep: { role: "logger" } });
  assert.ok(left.includes("admin/global/foodRequests/r2"));
  assert.ok(left.includes("aiUsage/global-2026-12-17"));
  assert.equal(bucket.files.size, 0);
  const audit = left.find((p) => p.startsWith("deletionAudit/"));
  assert.ok(audit && !JSON.stringify(db.store.get(audit)).includes(UID));
});

test("stale auth_time is rejected before any deletion", async () => {
  const db = fakeDb(seed());
  await assert.rejects(
    deleteParentAccount(deps(db, fakeBucket(), { deleteUser: async () => {} }),
      { uid: UID, authTime: NOW / 1000 - 3600 }),
    (e) => e.code === "failed-precondition"
  );
  assert.ok(db.store.has(`parents/${UID}/children/k1`));
});

test("doctor account is rejected here", async () => {
  const db = fakeDb({ [`users/${UID}`]: { role: "doctor" } });
  await assert.rejects(
    deleteParentAccount(deps(db, fakeBucket(), { deleteUser: async () => {} }),
      { uid: UID, authTime: NOW / 1000 }),
    (e) => e.code === "permission-denied"
  );
});

test("resume after interruption completes (auth already gone tolerated)", async () => {
  const db = fakeDb(seed());
  let fail = true;
  const authAdmin = {
    deleteUser: async () => {
      if (fail) { fail = false; const e = new Error("boom"); e.code = "auth/internal-error"; throw e; }
      const e = new Error("gone"); e.code = "auth/user-not-found"; throw e;
    },
  };
  await assert.rejects(deleteParentAccount(deps(db, fakeBucket(), authAdmin), { uid: UID, authTime: NOW / 1000 }));
  const r = await deleteParentAccount(deps(db, fakeBucket(), authAdmin), { uid: UID, authTime: NOW / 1000 });
  assert.equal(r.deleted, true);
  assert.equal(r.counts.children, 0);
});
