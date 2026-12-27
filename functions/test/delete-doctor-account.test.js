"use strict";

// اختبارات حذف حساب الطبيب (#84 شريحة 4) — بيانات وهمية بالكامل.

const test = require("node:test");
const assert = require("node:assert");
const { deleteDoctorAccount } = require("../delete-doctor-account");

const UID = "doctor-dummy";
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
    return {
      size: paths.length,
      docs: paths.map((p) => ({ ref: docRef(p), data: () => store.get(p) })),
      get: async () => queryOf(paths),
    };
  }
  const fieldOf = (data, field) => field.split(".").reduce((o, p) => (o == null ? o : o[p]), data);
  const direct = (path) => [...store.keys()].filter((p) => p.startsWith(path + "/") && !p.slice(path.length + 1).includes("/"));
  function colRef(path) {
    return {
      id: path.split("/").pop(), path,
      where: (field, _op, value) => queryOf(direct(path).filter((p) => store.get(p) && fieldOf(store.get(p), field) === value)),
      get: async () => queryOf(direct(path)),
    };
  }
  return {
    store, doc: docRef, collection: colRef,
    collectionGroup: (name) => ({
      where: (field, _op, value) => queryOf([...store.keys()].filter((p) =>
        p.split("/").slice(-2, -1)[0] === name && store.get(p) && fieldOf(store.get(p), field) === value)),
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

function seed() {
  return {
    [`users/${UID}`]: { role: "doctor", isApproved: true, name: "طبيب وهمي" },
    [`doctors/${UID}`]: { name: "طبيب وهمي" },
    [`doctors/${UID}/patients/k1`]: { childId: "k1", parentId: "fam1", childName: "طفل 1" },
    [`doctors/${UID}/patients/k2`]: { childId: "k2", parentId: "fam2", childName: "طفل 2" },
    // طفل مرتبط بـassignedDoctor وآخر بـassignedDoctorInfo فقط (حالة قديمة)
    "parents/fam1/children/k1": {
      name: "طفل 1", assignedDoctor: UID,
      assignedDoctorInfo: { uid: UID, name: "طبيب وهمي" },
      linkCode: "DOC-XXXX", sharingConsent: { doctor: true }, doctor_note: "ملاحظة",
    },
    "parents/fam1/children/k1/measurements/m1": { value: 120 },
    "parents/fam1/children/k1/labs/l1": { hba1c: 7, createdByUid: UID },
    "parents/fam1/children/k1/lab_orders/o1": { tests: ["hba1c"], status: "pending", orderedByDoctorId: UID },
    "parents/fam2/children/k2": {
      name: "طفل 2", assignedDoctorInfo: { uid: UID, name: "طبيب وهمي" },
      sharingConsent: { doctor: true },
    },
    "parents/fam2/children/k2/visits/v1": { doctorName: "طبيب وهمي", createdByUid: UID },
    // طفل مرتبط بطبيب آخر: لا يُلمس
    "parents/fam3/children/k3": { name: "طفل 3", assignedDoctor: "other-doctor", sharingConsent: { doctor: true } },
    "linkCodes/DOC-AAAA": { doctorId: UID, doctorName: "طبيب وهمي", used: false },
    "linkCodes/DOC-BBBB": { doctorId: "other-doctor", used: false },
    "caregiverInvites/inv-in": { parentId: "fam3", childId: "k3", redeemedBy: UID },
    "admin/global/featureSuggestions/s1": { requestedByUid: UID },
    "admin/global/foodRequests/r2": { requestedByUid: "someone-else" },
    [`aiUsage/${UID}`]: { count: 3 },
    [`aiUsage/usda_${UID}`]: { count: 1 },
    "aiUsage/_global_2026-12-17": { count: 99 },
  };
}

function deps(db, authAdmin) {
  return { db, authAdmin, serverTimestamp: () => "TS", deleteField: () => "__DELETE__", now: () => NOW };
}

test("doctor deletion unlinks children, keeps their records, leaves no doctor remnants", async () => {
  const db = fakeDb(seed());
  // الطبيب شريك رعاية عند أسرة ثالثة أيضًا
  db.store.get("parents/fam3/children/k3").caregivers = { [UID]: { role: "viewer" }, keep: { role: "logger" } };
  const deleted = [];
  const r = await deleteDoctorAccount(deps(db, { deleteUser: async (u) => deleted.push(u) }),
    { uid: UID, authTime: NOW / 1000 - 60 });
  assert.equal(r.deleted, true);
  assert.equal(r.counts.unlinkedChildren, 2);
  assert.deepEqual(deleted, [UID]);

  for (const path of ["parents/fam1/children/k1", "parents/fam2/children/k2"]) {
    const child = db.store.get(path);
    assert.equal(child.assignedDoctor ?? null, null);
    assert.equal(child.assignedDoctorInfo ?? null, null);
    assert.equal(child.sharingConsent.doctor, false);
  }
  // سجلات الأطفال باقية كما هي، بما فيها ما كتبه الطبيب
  assert.ok(db.store.has("parents/fam1/children/k1/measurements/m1"));
  assert.ok(db.store.has("parents/fam1/children/k1/labs/l1"));
  assert.ok(db.store.has("parents/fam1/children/k1/lab_orders/o1"));
  assert.ok(db.store.has("parents/fam2/children/k2/visits/v1"));
  // طفل الطبيب الآخر لم يُلمس إلا نزع دور شريك الرعاية
  const k3 = db.store.get("parents/fam3/children/k3");
  assert.equal(k3.assignedDoctor, "other-doctor");
  assert.deepEqual(k3.caregivers, { keep: { role: "logger" } });

  const left = [...db.store.keys()];
  assert.ok(!left.some((p) => p.startsWith(`doctors/${UID}`)), left.join(","));
  assert.ok(!left.includes(`users/${UID}`));
  assert.ok(!left.includes("linkCodes/DOC-AAAA"));
  assert.ok(left.includes("linkCodes/DOC-BBBB"));
  assert.ok(!left.includes(`aiUsage/${UID}`) && !left.includes(`aiUsage/usda_${UID}`));
  assert.ok(left.includes("aiUsage/_global_2026-12-17"));
  assert.ok(left.includes("admin/global/foodRequests/r2"));
  const audit = left.find((p) => p.startsWith("deletionAudit/"));
  assert.ok(audit && !JSON.stringify(db.store.get(audit)).includes(UID));
  assert.ok(!left.some((p) => p.startsWith("deletionJobs/")));
});

test("stale auth_time is rejected before any change", async () => {
  const db = fakeDb(seed());
  await assert.rejects(
    deleteDoctorAccount(deps(db, { deleteUser: async () => {} }), { uid: UID, authTime: NOW / 1000 - 3600 }),
    (e) => e.code === "failed-precondition"
  );
  assert.equal(db.store.get("parents/fam1/children/k1").assignedDoctor, UID);
  assert.ok(db.store.has(`users/${UID}`));
});

test("parent account is rejected here", async () => {
  const db = fakeDb({ [`users/${UID}`]: { role: "parent" } });
  await assert.rejects(
    deleteDoctorAccount(deps(db, { deleteUser: async () => {} }), { uid: UID, authTime: NOW / 1000 }),
    (e) => e.code === "permission-denied"
  );
});

test("pending doctor can delete own account", async () => {
  const db = fakeDb({ [`users/${UID}`]: { role: "doctor-pending", isApproved: false } });
  const r = await deleteDoctorAccount(deps(db, { deleteUser: async () => {} }),
    { uid: UID, authTime: NOW / 1000 });
  assert.equal(r.deleted, true);
  assert.ok(!db.store.has(`users/${UID}`));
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
  await assert.rejects(deleteDoctorAccount(deps(db, authAdmin), { uid: UID, authTime: NOW / 1000 }));
  // وثيقة users حُذفت في المحاولة الأولى؛ الاستئناف يعتمد على مهمة الحذف
  assert.ok(!db.store.has(`users/${UID}`));
  const r = await deleteDoctorAccount(deps(db, authAdmin), { uid: UID, authTime: NOW / 1000 });
  assert.equal(r.deleted, true);
  assert.equal(r.counts.unlinkedChildren, 0);
  assert.ok(db.store.has("parents/fam1/children/k1/labs/l1"));
});

// ── أخصائي التغذية: نفس المسار، بلا أثر على أي طفل ──
test("dietitian (approved or pending) can delete own account; children untouched", async () => {
  for (const role of ["dietitian", "dietitian-pending"]) {
    const db = fakeDb({
      [`users/${UID}`]: { role, isApproved: role === "dietitian" },
      "parents/fam1/children/k1": { name: "طفل 1", assignedDoctor: "other-doctor", sharingConsent: { doctor: true } },
      "admin/global/foodItems/f1": { name: "صنف", updatedBy: UID },
    });
    const authAdmin = { deleted: [], deleteUser: async function (u) { this.deleted.push(u); } };
    const out = await deleteDoctorAccount(deps(db, authAdmin), { uid: UID, authTime: NOW / 1000 - 60 });
    assert.equal(out.deleted, true);
    assert.deepEqual(authAdmin.deleted, [UID]);
    assert.equal(db.store.has(`users/${UID}`), false);
    assert.equal(out.counts.unlinkedChildren, 0);
    assert.equal(db.store.get("parents/fam1/children/k1").assignedDoctor, "other-doctor");
    assert.ok(db.store.has("admin/global/foodItems/f1"), "المكتبة العامة لا تُحذف");
  }
});
test("admin and parent accounts are still refused", async () => {
  for (const role of ["admin", "parent"]) {
    const db = fakeDb({ [`users/${UID}`]: { role } });
    await assert.rejects(deleteDoctorAccount(deps(db, { deleteUser: async () => {} }), { uid: UID, authTime: NOW / 1000 - 60 }), /غير متاح/);
  }
});
