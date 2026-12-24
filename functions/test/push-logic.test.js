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

// ---------- الهبوط الحاد (< 3.0 mmol/L) ----------
const SNOW = Date.UTC(2026, 11, 22, 5, 0, 0);
const rd = (over) => ({ value: 2.8, unit: "mmol/L", value_mmol: 2.8, state: "منخفض", when: new Date(SNOW - 60e3), ...over });

test("mmolOf يفضّل value_mmol ثم mg/dL ثم الوحدة، ولا يخمّن وحدة مجهولة", () => {
  assert.equal(L.mmolOf({ value_mmol: 2.9 }), 2.9);
  assert.ok(Math.abs(L.mmolOf({ value_mgdl: 54 }) - 2.997) < 0.01);
  assert.equal(L.mmolOf({ value: 2.5, unit: "mmol/L" }), 2.5);
  assert.ok(Math.abs(L.mmolOf({ value: 54, unit: "mg/dL" }) - 2.997) < 0.01);
  assert.equal(L.mmolOf({ value: 54, unit: "؟" }), null);
  assert.equal(L.mmolOf({ value: null }), null);
  assert.equal(L.mmolOf(null), null);
});

test("isSevereLow: حد 3.0 بالضبط ليس حادًا، ودون الحد حاد، mg/dL يتحوّل", () => {
  assert.equal(L.isSevereLow(rd({ value_mmol: 2.99 }), SNOW), true);
  assert.equal(L.isSevereLow(rd({ value_mmol: 3.0 }), SNOW), false);
  assert.equal(L.isSevereLow(rd({ value_mmol: undefined, value_mgdl: 53, unit: "mg/dL", value: 53 }), SNOW), true);
  assert.equal(L.isSevereLow(rd({ value_mmol: undefined, value_mgdl: 60, unit: "mg/dL", value: 60 }), SNOW), false);
});

test("isSevereLow: يتجاهل جرعة بلا قياس وقياسًا قديمًا وبلا وقت", () => {
  assert.equal(L.isSevereLow(rd({ doseOnly: true }), SNOW), false);
  assert.equal(L.isSevereLow(rd({ when: new Date(SNOW - 2 * 60 * 60e3) }), SNOW), false);
  assert.equal(L.isSevereLow(rd({ when: null }), SNOW), false);
  assert.equal(L.isSevereLow(null, SNOW), false);
});

test("closesSevere: قياس أحدث غير حاد أو علاج هبوط يقفل، وحاد أو أقدم لا يقفل", () => {
  const readingMs = SNOW;
  const later = (over) => ({ value_mmol: 5.5, when: new Date(SNOW + 20 * 60e3), ...over });
  assert.equal(L.closesSevere(later(), readingMs), true);
  assert.equal(L.closesSevere(later({ value_mmol: 3.0 }), readingMs), true);
  assert.equal(L.closesSevere(later({ value_mmol: 2.7 }), readingMs), false); // حاد جديد: حالة جديدة لا إقفال
  assert.equal(L.closesSevere({ doseOnly: true, hypoTreatment: "عصير", when: new Date(SNOW + 5 * 60e3) }, readingMs), true);
  assert.equal(L.closesSevere({ doseOnly: true, when: new Date(SNOW + 5 * 60e3) }, readingMs), false);
  assert.equal(L.closesSevere(later({ when: new Date(SNOW - 60e3) }), readingMs), false);
  assert.equal(L.closesSevere(null, readingMs), false);
});

test("severeStep: كل 15 دقيقة، 8 تذكيرات ثم إقفال، وإقفال بعد 3 ساعات", () => {
  const ep = (o) => ({ open: true, openedMs: SNOW, lastSentMs: SNOW, reminders: 0, ...o });
  assert.equal(L.severeStep(ep(), SNOW + 14 * 60e3), "wait");
  assert.equal(L.severeStep(ep(), SNOW + 15 * 60e3), "send");
  assert.equal(L.severeStep(ep({ reminders: 7 }), SNOW + 15 * 60e3), "send");
  assert.equal(L.severeStep(ep({ reminders: 8 }), SNOW + 120 * 60e3), "close");
  assert.equal(L.severeStep(ep({ openedMs: SNOW - 4 * 60 * 60e3 }), SNOW), "close");
  assert.equal(L.severeStep({ open: false }, SNOW), "close");
  assert.equal(L.severeStep(null, SNOW), "close");
});

test("tokenWants severe: يتبع out ويتخطى ساعات الهدوء، والعادي يحترمها", () => {
  const quiet = { token: "T".repeat(30), out: true, review: true, quietFrom: "00:00", quietTo: "23:59", tz: "UTC" };
  assert.equal(L.tokenWants(quiet, "severe", SNOW), true);
  assert.equal(L.tokenWants(quiet, "out", SNOW), false);
  assert.equal(L.tokenWants({ ...quiet, out: false }, "severe", SNOW), false);
  assert.equal(L.tokenWants({ ...quiet, token: "" }, "severe", SNOW), false);
});

test("نص الهبوط الحاد بلا أرقام ولا أسماء ويحتوي 112", () => {
  assert.ok(!/\d/.test(L.TEXT.severe.replace("112", "")));
  assert.ok(L.TEXT.severe.includes("112"));
});

// ---------- تذكير الجرعة القاعدية ----------
// 18:15 UTC = 21:15 الكويت
const BNOW = Date.UTC(2026, 11, 22, 18, 15, 30);

test("cleanBasalTime يوحّد HH:MM ويرفض غيرها", () => {
  assert.equal(L.cleanBasalTime("9:05"), "09:05");
  assert.equal(L.cleanBasalTime(" 21:00 "), "21:00");
  for (const bad of ["24:00", "12:60", "مساءً", "", null, undefined, 7]) assert.equal(L.cleanBasalTime(bad), null);
});

test("basalWindow: الموعد + 10 دقائق بتوقيت الكويت، الدقيقة الحالية والسابقة", () => {
  const w = L.basalWindow(BNOW, "Asia/Kuwait"); // 21:15 محلي => الموعد 21:05 و21:04
  assert.deepEqual(w.map((x) => x.hhmm), ["21:05", "21:04"]);
  assert.ok(w.every((x) => x.date === "2026-12-22"));
});

test("basalWindow: موعد 23:55 يُنسب ليومه وليس لليوم التالي بعد منتصف الليل", () => {
  // 21:05 UTC = 00:05 الكويت (اليوم التالي)، الجرعة كانت 23:55 محليًا يوم 22
  const w = L.basalWindow(Date.UTC(2026, 11, 22, 21, 5, 10), "Asia/Kuwait");
  assert.equal(w[0].hhmm, "23:55");
  assert.equal(w[0].date, "2026-12-22");
});

test("basalStep: يغلق عند التسجيل، ويرسل كل 5 دقائق، 12 تذكيرًا ثم يغلق، ويغلق بعد ساعتين", () => {
  const ep = (o) => ({ open: true, openedMs: BNOW, lastSentMs: 0, reminders: 0, ...o });
  assert.equal(L.basalStep(ep(), false, BNOW), "send");
  assert.equal(L.basalStep(ep({ lastSentMs: BNOW }), false, BNOW + 4 * 60e3), "wait");
  assert.equal(L.basalStep(ep({ lastSentMs: BNOW }), false, BNOW + 5 * 60e3), "send");
  assert.equal(L.basalStep(ep({ lastSentMs: BNOW }), true, BNOW + 5 * 60e3), "close");
  assert.equal(L.basalStep(ep({ reminders: 11, lastSentMs: BNOW }), false, BNOW + 5 * 60e3), "send");
  assert.equal(L.basalStep(ep({ reminders: 12, lastSentMs: BNOW }), false, BNOW + 5 * 60e3), "close");
  assert.equal(L.basalStep(ep(), false, BNOW + 3 * 60 * 60e3), "close");
  assert.equal(L.basalStep({ open: false }, false, BNOW), "close");
  assert.equal(L.basalStep(null, false, BNOW), "close");
});

test("tokenWants basal: مفعّل افتراضيًا للتوكنات القديمة، يُطفأ صراحة، ويحترم ساعات الهدوء", () => {
  const base = { token: "T".repeat(30), out: false, review: false, tz: "Asia/Kuwait" };
  assert.equal(L.tokenWants(base, "basal", BNOW), true);              // بلا حقل basal
  assert.equal(L.tokenWants({ ...base, basal: true }, "basal", BNOW), true);
  assert.equal(L.tokenWants({ ...base, basal: false }, "basal", BNOW), false);
  // 21:15 الكويت داخل هدوء 21:00-07:00
  assert.equal(L.tokenWants({ ...base, quietFrom: "21:00", quietTo: "07:00" }, "basal", BNOW), false);
  assert.equal(L.tokenWants({ ...base, quietFrom: "23:00", quietTo: "07:00" }, "basal", BNOW), true);
});

test("نص تذكير الجرعة القاعدية بلا أرقام ويحتوي 112", () => {
  assert.ok(!/\d/.test(L.TEXT.basal.replace("112", "")));
  assert.ok(L.TEXT.basal.includes("112"));
});

test("shouldConfirmBasal: only first taken=true transition for today's log", () => {
  const now = Date.UTC(2026, 11, 22, 8, 0, 0); // 11:00 Kuwait
  const today = L.localDate(now, L.BASAL_TZ);
  assert.equal(L.shouldConfirmBasal(null, { taken: true }, today, now, L.BASAL_TZ), true);
  assert.equal(L.shouldConfirmBasal({ taken: false }, { taken: true }, today, now, L.BASAL_TZ), true);
  assert.equal(L.shouldConfirmBasal({ taken: true, dose: 10 }, { taken: true, dose: 12 }, today, now, L.BASAL_TZ), false, "edit of a logged dose");
  assert.equal(L.shouldConfirmBasal({ taken: true }, { taken: false }, today, now, L.BASAL_TZ), false, "undo");
  assert.equal(L.shouldConfirmBasal({ taken: true }, null, today, now, L.BASAL_TZ), false, "deleted");
  assert.equal(L.shouldConfirmBasal(null, { taken: true }, "2026-12-20", now, L.BASAL_TZ), false, "past day");
  assert.equal(L.shouldConfirmBasal(null, { taken: true }, "2026-12-23", now, L.BASAL_TZ), false, "future day");
});

test("tokenWants basalDone follows basal pref and quiet hours", () => {
  const now = Date.UTC(2026, 11, 22, 8, 0, 0);
  assert.equal(L.tokenWants({ token: "t" }, "basalDone", now), true);
  assert.equal(L.tokenWants({ token: "t", basal: false }, "basalDone", now), false);
  assert.ok(L.TEXT.basalDone.includes("112"));
});

test("labsDueToday: reminder starts one month before due, once per cycle", () => {
  const latest = { hba1c: "2026-01-01", thyroid: "2026-01-01" };
  // HbA1c: كل 90 يومًا ⇒ يبدأ التذكير عند اليوم 60
  const d60 = L.addDays("2026-01-01", 60);
  assert.deepEqual(L.labsDueToday(latest, d60).map((x) => x.cat), ["hba1c"]);
  assert.deepEqual(L.labsDueToday(latest, L.addDays("2026-01-01", 59)), []);
  // السنوي: يبدأ عند اليوم 335
  assert.deepEqual(L.labsDueToday(latest, L.addDays("2026-01-01", 335)).map((x) => x.cat), ["thyroid"]);
  // تعويض يومين فاتا، ثم لا شيء بعد النافذة
  assert.equal(L.labsDueToday(latest, L.addDays("2026-01-01", 62)).length, 1);
  assert.equal(L.labsDueToday(latest, L.addDays("2026-01-01", 63)).length, 0);
  // المفتاح يتغير بتغير آخر فحص (دورة جديدة) ويثبت داخل الدورة
  assert.equal(L.labsDueToday(latest, d60)[0].key, "hba1c:2026-01-01");
  // لا فحص مسجل ⇒ لا تذكير
  assert.deepEqual(L.labsDueToday({}, "2026-12-22"), []);
});

test("latestLabDates + labCategoriesOf follow the labs page rules", () => {
  const docs = [
    { date: "2026-01-10", hba1c: { value: 7.1 } },
    { date: "2026-03-01", hba1c: { value: 6.9 }, thyroid: { tsh: 2 } },
    { date: "2026-02-01", lipid: { ldl: 90 }, preventive: { eye_status: "normal" } },
    { date: "2026-02-02", celiac: {}, renal: {} }, // فارغة: لا تُحتسب
    { hba1c: { value: 1 } },                        // بلا تاريخ: تُتجاهل
  ];
  const l = L.latestLabDates(docs);
  assert.deepEqual(l, { hba1c: "2026-03-01", thyroid: "2026-03-01", lipid: "2026-02-01", preventive: "2026-02-01" });
});

test("labQueryDates covers each interval's reminder window", () => {
  const today = "2026-12-22";
  const q = L.labQueryDates(today);
  assert.ok(q.includes(L.addDays(today, -60)));
  assert.ok(q.includes(L.addDays(today, -335)));
  assert.ok(q.includes(L.addDays(today, -337)));
  assert.equal(new Set(q).size, q.length);
});

test("tokenWants visit/lab follow the review pref and quiet hours; texts have no digits besides 112", () => {
  const now = Date.UTC(2026, 11, 22, 6, 0, 0);
  assert.equal(L.tokenWants({ token: "t", review: true }, "visit", now), true);
  assert.equal(L.tokenWants({ token: "t", review: true }, "lab", now), true);
  assert.equal(L.tokenWants({ token: "t", review: false }, "lab", now), false);
  assert.equal(L.tokenWants({ token: "t" }, "visit", now), false);
  for (const k of ["visit", "lab"]) {
    assert.ok(L.TEXT[k].includes("112"));
    assert.ok(!/\d/.test(L.TEXT[k].replace("112", "")));
  }
});

test("latestLabDates falls back to the `when` timestamp when `date` is missing", () => {
  const l = L.latestLabDates([{ when: { toMillis: () => Date.UTC(2026, 4, 5, 10) }, hba1c: { value: 7 } }]);
  assert.deepEqual(l, { hba1c: "2026-05-05" });
});

test("episodeExpired: يحذف المقفول القديم فقط، ولا يلمس المفتوح أبدًا", () => {
  const DAY = 24 * 60 * 60e3;
  // القاعدي 30 يومًا
  assert.strictEqual(L.episodeExpired("basalEpisodes", { open: false, closedMs: NOW - 31 * DAY }, NOW), true);
  assert.strictEqual(L.episodeExpired("basalEpisodes", { open: false, closedMs: NOW - 29 * DAY }, NOW), false);
  // الهبوط الحاد 90 يومًا
  assert.strictEqual(L.episodeExpired("severeEpisodes", { open: false, closedMs: NOW - 91 * DAY }, NOW), true);
  assert.strictEqual(L.episodeExpired("severeEpisodes", { open: false, closedMs: NOW - 60 * DAY }, NOW), false);
  // المفتوح أو غير المعروف لا يُحذف مهما كان قديمًا
  assert.strictEqual(L.episodeExpired("basalEpisodes", { open: true, closedMs: NOW - 400 * DAY }, NOW), false);
  assert.strictEqual(L.episodeExpired("basalEpisodes", { open: true, openedMs: NOW - 400 * DAY }, NOW), false);
  assert.strictEqual(L.episodeExpired("basalEpisodes", { closedMs: NOW - 400 * DAY }, NOW), false);
  // بلا وقت قفل صالح أو مجموعة غير معروفة أو وثيقة فارغة
  for (const ep of [{ open: false }, { open: false, closedMs: "x" }, { open: false, closedMs: 0 }, null, undefined]) {
    assert.strictEqual(L.episodeExpired("basalEpisodes", ep, NOW), false);
  }
  assert.strictEqual(L.episodeExpired("measurements", { open: false, closedMs: 1 }, NOW), false);
});

test("cleanupEpisodes: مجدولة يوميًا وتمر على المجموعتين وتسجل أعدادًا فقط", async () => {
  const fs = require("node:fs");
  const src = fs.readFileSync(require.resolve("../index.js"), "utf8");
  assert.match(src, /exports\.cleanupEpisodes = onSchedule\(\s*\{ schedule: "30 0 \* \* \*"/);
  assert.match(src, /purgeExpiredEpisodes\("severeEpisodes"/);
  assert.match(src, /purgeExpiredEpisodes\("basalEpisodes"/);
  assert.match(src, /where\("closedMs", "<", cutoff\)/);
  assert.match(src, /logger\.info\("episodes cleanup", \{ severe, basal \}\)/);
});
