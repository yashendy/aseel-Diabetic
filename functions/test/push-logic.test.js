"use strict";

const test = require("node:test");
const assert = require("node:assert");
const L = require("../push-logic");

const NOW = Date.parse("2026-12-21T12:00:00Z");
const ts = (ms) => ({ toMillis: () => ms });

test("recipientsOf: ولي الأمر ومقدمو الرعاية فقط، والطبيب لا يدخل أبدًا", () => {
  const child = {
    assignedDoctor: "doc1", assignedDoctorInfo: { uid: "doc1" }, sharingConsent: { doctor: true },
    caregivers: { c1: { role: "viewer" }, c2: { role: "logger" }, c3: { role: "admin" } },
  };
  const r = L.recipientsOf("p1", child, null);
  assert.deepStrictEqual(r.sort(), ["c1", "c2", "p1"]);
  assert.ok(!r.includes("doc1"), "الطبيب لا يستلم");
  assert.ok(!r.includes("c3"), "دور غير معروف لا يستلم");
});

test("recipientsOf: الطبيب المرتبط (غير مقدم رعاية) لا يستلم حتى مع الموافقة", () => {
  const child = { assignedDoctor: "doc1", assignedDoctorInfo: { uid: "doc1" }, sharingConsent: true, caregivers: {} };
  assert.deepStrictEqual(L.recipientsOf("p1", child, null), ["p1"]);
});

test("recipientsOf: من سجّل القياس لا يُنبَّه على قياسه", () => {
  const child = { caregivers: { c1: { role: "logger" }, c2: { role: "viewer" } } };
  assert.deepStrictEqual(L.recipientsOf("p1", child, "c1").sort(), ["c2", "p1"]);
  assert.deepStrictEqual(L.recipientsOf("p1", child, "p1").sort(), ["c1", "c2"]);
});

test("recipientsOf: وثيقة ناقصة أو null لا تكسر", () => {
  assert.deepStrictEqual(L.recipientsOf("p1", null, null), ["p1"]);
  assert.deepStrictEqual(L.recipientsOf("", {}, null), []);
  assert.deepStrictEqual(L.recipientsOf("p1", { caregivers: "x" }, null), ["p1"]);
});

test("shouldAlertOut: قراءة حديثة خارج المدى فقط", () => {
  const m = (o) => ({ value: 250, state: "مرتفع", when: ts(NOW - 60e3), ...o });
  assert.strictEqual(L.shouldAlertOut(m(), NOW), true);
  assert.strictEqual(L.shouldAlertOut(m({ state: "في النطاق" }), NOW), false);
  assert.strictEqual(L.shouldAlertOut(m({ state: "" }), NOW), false);
  assert.strictEqual(L.shouldAlertOut(m({ state: undefined }), NOW), false);
  assert.strictEqual(L.shouldAlertOut(m({ doseOnly: true }), NOW), false);
  assert.strictEqual(L.shouldAlertOut(m({ value: null }), NOW), false);
  assert.strictEqual(L.shouldAlertOut(m({ when: ts(NOW - 61 * 60e3) }), NOW), false, "قديمة");
  assert.strictEqual(L.shouldAlertOut(m({ when: undefined }), NOW), false);
  assert.strictEqual(L.shouldAlertOut(null, NOW), false);
});

test("shouldAlertOut: قياس مدخل بأثر رجعي (قديم) لا يُنبَّه عليه", () => {
  assert.strictEqual(L.shouldAlertOut({ value: 40, state: "هبوط", when: ts(NOW - 3 * 3600e3) }, NOW), false);
});

test("capAllows: واحد كل ساعتين", () => {
  assert.strictEqual(L.capAllows(0, NOW), true);
  assert.strictEqual(L.capAllows(undefined, NOW), true);
  assert.strictEqual(L.capAllows(NOW - 119 * 60e3, NOW), false);
  assert.strictEqual(L.capAllows(NOW - 120 * 60e3, NOW), true);
});

test("reviewKind: يوم الموعد وقبله بيوم فقط", () => {
  assert.strictEqual(L.reviewKind("2026-12-21", "2026-12-21"), "day");
  assert.strictEqual(L.reviewKind("2026-12-22", "2026-12-21"), "before");
  assert.strictEqual(L.reviewKind("2026-12-23", "2026-12-21"), "");
  assert.strictEqual(L.reviewKind("2026-12-20", "2026-12-21"), "");
  assert.strictEqual(L.reviewKind("bad", "2026-12-21"), "");
  assert.strictEqual(L.reviewKind("2027-01-01", "2026-12-31"), "before", "عبور السنة");
});

test("isQuiet: نافذة تعبر منتصف الليل وتوقيت الجهاز", () => {
  // 12:00Z = 15:00 الكويت
  assert.strictEqual(L.isQuiet({ quietFrom: "23:00", quietTo: "07:00", tz: "Asia/Kuwait" }, NOW), false);
  const night = Date.parse("2026-12-21T21:30:00Z"); // 00:30 الكويت
  assert.strictEqual(L.isQuiet({ quietFrom: "23:00", quietTo: "07:00", tz: "Asia/Kuwait" }, night), true);
  assert.strictEqual(L.isQuiet({ quietFrom: "23:00", quietTo: "07:00", tz: "UTC" }, night), false);
  assert.strictEqual(L.isQuiet({ quietFrom: "", quietTo: "" }, night), false, "فاضي = لا هدوء");
  assert.strictEqual(L.isQuiet({ quietFrom: "07:00", quietTo: "07:00" }, night), false);
  assert.strictEqual(L.isQuiet({ quietFrom: "23:00", quietTo: "07:00", tz: "Not/AZone" }, night), true, "منطقة غير صالحة تسقط على الكويت");
});

test("tokenWants: يتطلب تفعيل النوع على الجهاز وخارج الهدوء", () => {
  const t = { token: "tok", out: true, review: false };
  assert.strictEqual(L.tokenWants(t, "out", NOW), true);
  assert.strictEqual(L.tokenWants(t, "review", NOW), false);
  assert.strictEqual(L.tokenWants(t, "other", NOW), false);
  assert.strictEqual(L.tokenWants({ out: true }, "out", NOW), false);
  assert.strictEqual(L.tokenWants(null, "out", NOW), false);
  assert.strictEqual(L.tokenWants({ ...t, quietFrom: "00:00", quietTo: "23:59", tz: "UTC" }, "out", NOW), false, "داخل ساعات الهدوء");
});

test("TEXT: بلا أرقام ولا أسماء ولا جرعات", () => {
  for (const k of Object.keys(L.TEXT)) {
    const body = L.TEXT[k].replace("112", "");
    assert.ok(!/\d/.test(body), `${k}: لا أرقام`);
    assert.ok(L.TEXT[k].includes("112"), `${k}: رقم الطوارئ`);
  }
});

test("isDeadTokenError", () => {
  assert.strictEqual(L.isDeadTokenError("messaging/registration-token-not-registered"), true);
  assert.strictEqual(L.isDeadTokenError("messaging/internal-error"), false);
});
