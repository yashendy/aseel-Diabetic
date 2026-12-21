"use strict";

/**
 * منطق إشعارات التنبيه من الخادم (دوال نقية بلا اتصال بقاعدة البيانات).
 *
 * قرارات ملزمة:
 *  - الطبيب لا يستلم إشعارات أبدًا (يرى التقرير كاملًا في الزيارة).
 *  - المستلمون: ولي الأمر + مقدمو الرعاية (viewer/logger) من وثيقة الطفل، دون من سجّل القياس.
 *  - نص الإشعار بلا أرقام سكر ولا جرعات ولا اسم الطفل (نفس نصوص js/alerts.js).
 *  - تذكير فقط وليس جهاز إنذار: الإنذار الحقيقي على الحساس.
 */

const IN_RANGE = "في النطاق";
const OUT_FRESH_MS = 60 * 60e3; // نفس OUT_FRESH_MS في js/alerts.js
const CAP_MS = 2 * 60 * 60e3; // نفس CAP_MS: إشعار واحد من كل نوع كل ساعتين لكل طفل
const ROLES = ["viewer", "logger"];

// نصوص آمنة (لا أرقام ولا أسماء). نفس صياغة js/alerts.js
const TEXT = Object.freeze({
  out: "تنبيه من أسيل: في قراءة جديدة خارج المدى. افتح المنصة للتفاصيل. للطوارئ 112.",
  review:
    "تذكير من أسيل: موعد مراجعة إعدادات الجرعات مع الدكتور قرب. ما تغيّرش أي إعداد من غير الدكتور. للطوارئ 112.",
});

function cleanId(v) {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

// وقت القياس بالمللي ثانية من Timestamp أو Date أو نص
function whenMs(m) {
  const w = m && m.when;
  if (!w) return 0;
  if (typeof w.toMillis === "function") return w.toMillis();
  const d = new Date(w);
  return Number.isNaN(d.getTime()) ? 0 : d.getTime();
}

/**
 * مستلمو إشعارات طفل: ولي الأمر ومقدمو الرعاية فقط. لا طبيب.
 * @param {string} parentId
 * @param {object} child وثيقة الطفل
 * @param {string|null} excludeUid من سجّل القياس (لا يُنبَّه على قياسه هو)
 */
function recipientsOf(parentId, child, excludeUid) {
  const out = new Set();
  const pid = cleanId(parentId);
  if (pid) out.add(pid);
  const cg = child && typeof child.caregivers === "object" && child.caregivers ? child.caregivers : {};
  for (const uid of Object.keys(cg)) {
    const role = cg[uid] && cg[uid].role;
    if (ROLES.includes(role) && cleanId(uid)) out.add(uid);
  }
  const ex = cleanId(excludeUid);
  if (ex) out.delete(ex);
  return [...out];
}

/** هل هذا القياس يستحق تنبيه "خارج المدى"؟ */
function shouldAlertOut(m, nowMs) {
  if (!m || m.doseOnly || m.value == null) return false;
  if (typeof m.state !== "string" || !m.state || m.state === IN_RANGE) return false;
  const t = whenMs(m);
  if (!t) return false;
  const age = nowMs - t;
  return age <= OUT_FRESH_MS && age >= -5 * 60e3; // قياس حديث فقط (مع سماحية لفرق الساعة)
}

/** حد الإرسال: واحد كل ساعتين لكل نوع ولكل طفل */
function capAllows(lastMs, nowMs) {
  return !(Number(lastMs) > 0) || nowMs - Number(lastMs) >= CAP_MS;
}

function addDays(dateStr, n) {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 'day' يوم الموعد، 'before' قبله بيوم، '' غير ذلك */
function reviewKind(reviewDate, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(reviewDate || "") || !/^\d{4}-\d{2}-\d{2}$/.test(today || "")) return "";
  if (reviewDate === today) return "day";
  if (reviewDate === addDays(today, 1)) return "before";
  return "";
}

const toMin = (s) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s || "");
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  return h < 24 && mi < 60 ? h * 60 + mi : null;
};

function validZone(z) {
  if (typeof z !== "string" || !z || z.length > 64) return null;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: z });
    return z;
  } catch (e) {
    return null;
  }
}

/** دقيقة اليوم بتوقيت جهاز المستخدم (الافتراضي Asia/Kuwait كما في alerts.js) */
function minuteOfDay(nowMs, tz) {
  const zone = validZone(tz) || "Asia/Kuwait";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(nowMs));
  const g = (t) => Number(parts.find((x) => x.type === t).value);
  return g("hour") * 60 + g("minute");
}

/** ساعات الهدوء (اختيارية). فاضية = لا هدوء. */
function isQuiet(prefs, nowMs) {
  const a = toMin(prefs && prefs.quietFrom), b = toMin(prefs && prefs.quietTo);
  if (a === null || b === null || a === b) return false;
  const min = minuteOfDay(nowMs, prefs && prefs.tz);
  return a < b ? min >= a && min < b : min >= a || min < b;
}

/**
 * هل يُرسل هذا الجهاز؟ kind: 'out' | 'review'
 * يتطلب أن يكون المستخدم فعّل النوع على هذا الجهاز (opt-in) وخارج ساعات الهدوء.
 */
function tokenWants(tokenDoc, kind, nowMs) {
  if (!tokenDoc || typeof tokenDoc.token !== "string" || !tokenDoc.token) return false;
  if (kind !== "out" && kind !== "review") return false;
  if (tokenDoc[kind] !== true) return false;
  return !isQuiet(tokenDoc, nowMs);
}

// أكواد أخطاء FCM التي تعني أن الرمز لم يعد صالحًا
const DEAD_TOKEN_CODES = [
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
  "messaging/invalid-argument",
];
function isDeadTokenError(code) {
  return DEAD_TOKEN_CODES.includes(code);
}

module.exports = {
  IN_RANGE, OUT_FRESH_MS, CAP_MS, TEXT,
  whenMs, recipientsOf, shouldAlertOut, capAllows, reviewKind,
  isQuiet, tokenWants, isDeadTokenError, validZone, minuteOfDay, addDays,
};
