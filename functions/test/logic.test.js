"use strict";

// اختبارات وحدة لمنطق فهرس مرضى الطبيب (functions/logic.js) بما يغطي
// شكلَي "تغيير الطبيب" و"فك الربط" اللذين تعتمد عليهما syncDoctorPatientIndex.

const test = require("node:test");
const assert = require("node:assert");
const { doctorOf, consentActive, buildIndexEntry, sameEntry } = require("../logic");

test("doctorOf: assignedDoctor أولاً ثم assignedDoctorInfo.uid", () => {
  assert.strictEqual(doctorOf({ assignedDoctor: "d1", assignedDoctorInfo: { uid: "d2" } }), "d1");
  assert.strictEqual(doctorOf({ assignedDoctor: null, assignedDoctorInfo: { uid: "d2" } }), "d2");
  assert.strictEqual(doctorOf({ assignedDoctorInfo: { uid: "d2" } }), "d2");
});

test("doctorOf: شكل فك الربط (الحقول مصفّرة) يعيد null فيحذف المشغّل الفهرس", () => {
  assert.strictEqual(doctorOf({ assignedDoctor: null, assignedDoctorInfo: null, linkCode: null }), null);
  assert.strictEqual(doctorOf({}), null);
  assert.strictEqual(doctorOf(null), null);
});

test("تغيير الطبيب: doctorOf قبل/بعد يختلفان فينقل المشغّل قيد الفهرس", () => {
  const before = { assignedDoctor: "d1", assignedDoctorInfo: { uid: "d1" } };
  const after = { assignedDoctor: "d2", assignedDoctorInfo: { uid: "d2" }, linkCode: "DOC-XXXX" };
  const prev = doctorOf(before);
  const next = doctorOf(after);
  assert.strictEqual(prev, "d1");
  assert.strictEqual(next, "d2");
  assert.notStrictEqual(prev, next);
});

test("consentActive: opt-in صريح فقط", () => {
  assert.strictEqual(consentActive({ sharingConsent: { doctor: true } }), true);
  assert.strictEqual(consentActive({ sharingConsent: true }), true);
  assert.strictEqual(consentActive({ sharingConsent: { doctor: false } }), false);
  assert.strictEqual(consentActive({}), false);
  assert.strictEqual(consentActive(null), false);
});

test("buildIndexEntry: بلا موافقة لا يُحفظ اسم الطفل في الفهرس", () => {
  const on = buildIndexEntry({ parentId: "p", childId: "c", child: { name: "طفل", sharingConsent: { doctor: true } } });
  assert.deepStrictEqual(on, { childId: "c", parentId: "p", consent: true, childName: "طفل" });
  const off = buildIndexEntry({ parentId: "p", childId: "c", child: { name: "طفل", sharingConsent: { doctor: false } } });
  assert.deepStrictEqual(off, { childId: "c", parentId: "p", consent: false, childName: null });
});

test("sameEntry: يكشف تغيّر الموافقة فيحدّث الفهرس", () => {
  const existing = { childId: "c", parentId: "p", consent: true, childName: "طفل" };
  assert.strictEqual(sameEntry(existing, { childId: "c", parentId: "p", consent: true, childName: "طفل" }), true);
  assert.strictEqual(sameEntry(existing, { childId: "c", parentId: "p", consent: false, childName: null }), false);
  assert.strictEqual(sameEntry(null, { childId: "c" }), false);
});
