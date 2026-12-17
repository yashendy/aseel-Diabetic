"use strict";

// اختبارات حذف الطفل المتسلسل (#84 شريحة 1) — بيانات وهمية بالكامل،
// Firestore وStorage وهميان في الذاكرة. لا اتصال بأي مشروع حقيقي.

const test = require("node:test");
const assert = require("node:assert");
const { deleteChildCascade, DeleteChildError } = require("../delete-child");

const PARENT = "parent-dummy";
const CHILD = "child-dummy";
const DOCTOR = "doctor-dummy";

// ── Firestore وهمي: خريطة مسار → بيانات ──────────────────────────────
function fakeDb(seed = {}) {
  const store = new Map(Object.entries(seed));
  const snapOf = (path) => ({
    exists: store.has(path),
    data: () => store.get(path),
    ref: docRef(path),
  });
  function docRef(path) {
    return {
      path,
      id: path.split("/").pop(),
      get: async () => snapOf(path),
      set: async (data, opts) => {
        store.set(path, opts && opts.merge ? { ...(store.get(path) || {}), ...data } : data);
      },
      delete: async () => { store.delete(path); },
      collection: (name) => colRef(`${path}/${name}`),
      listCollections: async () => {
        const names = new Set();
        for (const p of store.keys()) {
          if (p.startsWith(path + "/")) names.add(p.slice(path.length + 1).split("/")[0]);
        }
        return [...names].map((n) => colRef(`${path}/${n}`));
      },
    };
  }
  function queryOf(paths) {
    return {
      get: async () => ({
        size: paths.length,
        docs: paths.map((p) => ({ ref: docRef(p), data: () => store.get(p) })),
      }),
    };
  }
  function colRef(path) {
    return {
      id: path.split("/").pop(),
      path,
      where: (field, _op, value) => queryOf(
        [...store.keys()].filter((p) =>
          p.startsWith(path + "/") && !p.slice(path.length + 1).includes("/")
          && store.get(p) && store.get(p)[field] === value)
      ),
      count: () => ({
        get: async () => ({
          data: () => ({
            count: [...store.keys()].filter((p) =>
              p.startsWith(path + "/") && !p.slice(path.length + 1).includes("/")).length,
          }),
        }),
      }),
      get: async () => queryOf([...store.keys()].filter((p) =>
        p.startsWith(path + "/") && !p.slice(path.length + 1).includes("/"))).get(),
    };
  }
  return {
    store,
    doc: docRef,
    collection: colRef,
    collectionGroup: (name) => ({
      where: (field, _op, value) => queryOf(
        [...store.keys()].filter((p) =>
          p.split("/").slice(-2, -1)[0] === name
          && store.get(p) && store.get(p)[field] === value)
      ),
    }),
    batch: () => {
      const ops = [];
      return {
        delete: (ref) => ops.push(ref.path),
        commit: async () => { ops.forEach((p) => store.delete(p)); },
      };
    },
    recursiveDelete: async (ref) => {
      for (const p of [...store.keys()]) {
        if (p === ref.path || p.startsWith(ref.path + "/")) store.delete(p);
      }
    },
  };
}

function fakeBucket(names = []) {
  const files = new Set(names);
  return {
    files,
    getFiles: async ({ prefix }) => [[...files].filter((n) => n.startsWith(prefix)).map((name) => ({ name }))],
    deleteFiles: async ({ prefix }) => {
      for (const n of [...files]) if (n.startsWith(prefix)) files.delete(n);
    },
  };
}

const deps = (db, bucket) => ({ db, bucket, serverTimestamp: () => "TS" });

function seedChild() {
  const base = `parents/${PARENT}/children/${CHILD}`;
  return {
    [base]: { name: "طفل وهمي", assignedDoctor: DOCTOR, caregivers: { care1: { role: "viewer" } } },
    [`${base}/measurements/m1`]: { value: 120 },
    [`${base}/meals/old1`]: { carbs: 30 },
    [`${base}/presetMeals/p1`]: { name: "وجبة وهمية" },
    [`${base}/basalLogs/2026-12-01`]: { taken: true },
    [`${base}/ketones/k1`]: { value: 0.5 },
    [`${base}/labs/l1`]: { hba1c: { value: 7 } },
    [`${base}/visits/v1`]: { date: "2026-12-01" },
    [`${base}/lab_orders/o1`]: { status: "pending" },
    [`${base}/regimen_history/r1`]: { byRole: "parent" },
    [`${base}/private/identity`]: { civilId: "000000" },
    [`doctors/${DOCTOR}/patients/${CHILD}`]: { childId: CHILD, parentId: PARENT, childName: "طفل وهمي" },
    "caregiverInvites/CARE-AAAAAAAA": { parentId: PARENT, childId: CHILD, childName: "طفل وهمي" },
    "caregiverInvites/CARE-BBBBBBBB": { parentId: PARENT, childId: "other-child", childName: "آخر" },
    "admin/global/foodRequests/req1": { childId: CHILD, requestedByUid: PARENT },
    "admin/global/featureSuggestions/sug1": { childId: CHILD, requestedByUid: PARENT },
    [`parents/${PARENT}/children/other-child`]: { name: "طفل آخر وهمي" },
  };
}

test("حذف كامل: المجموعات والمرفقات والفهرس والدعوات والطلبات والوثيقة", async () => {
  const db = fakeDb(seedChild());
  const bucket = fakeBucket([
    `parents/${PARENT}/children/${CHILD}/visits/v1/report.pdf`,
    `parents/${PARENT}/children/other-child/visits/v9/keep.pdf`,
  ]);
  const r = await deleteChildCascade(deps(db, bucket), { uid: PARENT, data: { childId: CHILD } });
  assert.strictEqual(r.deleted, true);
  assert.strictEqual(r.resumed, false);
  assert.strictEqual(r.counts.files, 1);
  assert.strictEqual(r.counts.subcollectionDocs, 10);
  const left = [...db.store.keys()];
  assert.ok(!left.some((p) => p.includes(CHILD)), `بقايا: ${left}`);
  assert.ok(left.includes(`parents/${PARENT}/children/other-child`));
  assert.ok(left.includes("caregiverInvites/CARE-BBBBBBBB"));
  assert.deepStrictEqual([...bucket.files], [`parents/${PARENT}/children/other-child/visits/v9/keep.pdf`]);
  // سجل تدقيق بلا اسم ولا uid، ووثيقة الحالة حُذفت
  const audit = [...db.store.entries()].find(([p]) => p.startsWith("deletionAudit/"));
  assert.ok(audit && audit[1].type === "child" && !JSON.stringify(audit[1]).includes(PARENT));
  assert.ok(!left.some((p) => p.startsWith("deletionJobs/")));
});

test("غير المالك يُرفض ولا يُحذف شيء", async () => {
  const db = fakeDb(seedChild());
  const bucket = fakeBucket([`parents/${PARENT}/children/${CHILD}/visits/v1/report.pdf`]);
  await assert.rejects(
    deleteChildCascade(deps(db, bucket), { uid: "stranger", data: { childId: CHILD, parentId: PARENT } }),
    (e) => e instanceof DeleteChildError && e.code === "permission-denied"
  );
  // وبلا parentId: مسار الطالب نفسه لا يحوي الطفل ⇒ not-found، وبيانات المالك سليمة
  await assert.rejects(
    deleteChildCascade(deps(db, bucket), { uid: DOCTOR, data: { childId: CHILD } }),
    (e) => e.code === "not-found"
  );
  assert.ok(db.store.has(`parents/${PARENT}/children/${CHILD}`));
  assert.strictEqual(bucket.files.size, 1);
});

test("طفل غير موجود وبلا بقايا ⇒ not-found؛ ومعرّف خبيث ⇒ invalid-argument", async () => {
  const db = fakeDb({});
  const bucket = fakeBucket([]);
  await assert.rejects(
    deleteChildCascade(deps(db, bucket), { uid: PARENT, data: { childId: "ghost" } }),
    (e) => e.code === "not-found"
  );
  await assert.rejects(
    deleteChildCascade(deps(db, bucket), { uid: PARENT, data: { childId: "../other" } }),
    (e) => e.code === "invalid-argument"
  );
  await assert.rejects(
    deleteChildCascade(deps(db, bucket), { uid: null, data: { childId: CHILD } }),
    (e) => e.code === "unauthenticated"
  );
});

test("استئناف بعد انقطاع جزئي: وثيقة محذوفة وبقايا تُنظَّف وتنجح إعادة الاستدعاء", async () => {
  const seed = seedChild();
  delete seed[`parents/${PARENT}/children/${CHILD}`]; // انقطع بعد حذف الوثيقة
  delete seed[`parents/${PARENT}/children/${CHILD}/measurements/m1`];
  const db = fakeDb(seed);
  const bucket = fakeBucket([`parents/${PARENT}/children/${CHILD}/visits/v1/report.pdf`]);
  const r = await deleteChildCascade(deps(db, bucket), { uid: PARENT, data: { childId: CHILD } });
  assert.strictEqual(r.deleted, true);
  assert.strictEqual(r.resumed, true);
  assert.ok(![...db.store.keys()].some((p) => p.includes(CHILD)));
  assert.strictEqual(bucket.files.size, 0);
  // إعادة استدعاء ثالثة بعد اكتمال كل شيء ⇒ not-found واضح
  await assert.rejects(
    deleteChildCascade(deps(db, bucket), { uid: PARENT, data: { childId: CHILD } }),
    (e) => e.code === "not-found"
  );
});
