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
const MGDL_PER_MMOL = 18.0182;
// هبوط حاد: حد ثابت 3.0 mmol/L (قرار ولي الأمر). يتخطى ساعات الهدوء وحد الساعتين.
const SEVERE_LOW_MMOL = 3.0;
const SEVERE_REPEAT_MS = 15 * 60e3; // تذكير كل 15 دقيقة: يقيس تاني أو يصحّح
const SEVERE_MAX_REMINDERS = 8; // بعد التنبيه الأول: 8 تذكيرات (ساعتان) ثم يتوقف
const SEVERE_MAX_AGE_MS = 3 * 60 * 60e3; // حالة أقدم من 3 ساعات تُقفل أمانًا
// تذكير الجرعة القاعدية: بعد الموعد بـ10 دقائق ثم كل 5 دقائق لحد التسجيل (حد أقصى 12 تذكيرًا)
const BASAL_FIRST_MS = 10 * 60e3;
const BASAL_REPEAT_MS = 5 * 60e3;
const BASAL_MAX_REMINDERS = 12;
const BASAL_MAX_AGE_MS = 2 * 60 * 60e3;
const BASAL_TZ = "Asia/Kuwait"; // لا يوجد توقيت محفوظ على الطفل بعد

// مدة الاحتفاظ بسجلات الطوارئ المقفولة (للخادم فقط، معرّفات وأوقات بلا قيم قياس)
const EPISODE_RETENTION_MS = Object.freeze({
  severeEpisodes: 90 * 24 * 60 * 60e3,
  basalEpisodes: 30 * 24 * 60 * 60e3,
});

/** هل سجل الطوارئ هذا مقفول وانتهت مدة الاحتفاظ به؟ المفتوح (أو ما لا نعرف حالته) لا يُحذف أبدًا */
function episodeExpired(collectionName, ep, nowMs) {
  const keep = EPISODE_RETENTION_MS[collectionName];
  if (!keep || !ep || ep.open !== false) return false;
  const closed = Number(ep.closedMs);
  if (!Number.isFinite(closed) || closed <= 0) return false;
  return nowMs - closed > keep;
}

// نصوص آمنة (لا أرقام ولا أسماء). نفس صياغة js/alerts.js
const TEXT = Object.freeze({
  out: "تنبيه من أسيل: في قراءة جديدة خارج المدى. افتح المنصة للتفاصيل. للطوارئ 112.",
  review:
    "تذكير من أسيل: موعد مراجعة إعدادات الجرعات مع الدكتور قرب. ما تغيّرش أي إعداد من غير الدكتور. للطوارئ 112.",
  // بلا رقم ولا جرعة: الصياغة النهائية يراجعها الدكتور قبل الإنتاج
  severe: "تنبيه عاجل من أسيل: قراءة منخفضة جدًا. قيسوا تاني أو اتبعوا خطة الدكتور. للطوارئ 112.",
  // بلا جرعة ولا أرقام؛ الصياغة يراجعها الدكتور قبل الإنتاج
  // تأكيد تسجيل جرعة القاعدي (بلا جرعة ولا أرقام)
  visit: "تذكير من أسيل: موعد زيارة الدكتور بكرة. للطوارئ 112.",
  lab: "تذكير من أسيل: موعد التحاليل الدورية قرب. اتواصلوا مع الدكتور. للطوارئ 112.",
  basalDone: "أسيل: اتسجّلت جرعة الإنسولين طويل المفعول لليوم ✅. للطوارئ 112.",
  basal: "تذكير من أسيل: موعد جرعة الإنسولين طويل المفعول عدّى. لو اتاخدت سجّلوها في أسيل، ولو لأ اتبعوا خطة الدكتور. للطوارئ 112.",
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

/** قيمة القراءة بـ mmol/L (الحقل القانوني value_mmol، ثم mg/dL، ثم القيمة والوحدة المُدخلة) أو null */
function mmolOf(m) {
  if (!m) return null;
  const a = Number(m.value_mmol);
  if (m.value_mmol != null && Number.isFinite(a) && a > 0) return a;
  const b = Number(m.value_mgdl);
  if (m.value_mgdl != null && Number.isFinite(b) && b > 0) return b / MGDL_PER_MMOL;
  const v = Number(m.value);
  if (m.value == null || !Number.isFinite(v) || v <= 0) return null;
  const u = String(m.unit || "").toLowerCase();
  if (u.includes("mmol")) return v;
  if (u.includes("mg")) return v / MGDL_PER_MMOL;
  return null; // وحدة غير معروفة: لا نخمّن في إشعار أمان
}

/** هبوط حاد (< 3.0 mmol/L) وقياس حديث؟ */
function isSevereLow(m, nowMs) {
  if (!m || m.doseOnly) return false;
  const mm = mmolOf(m);
  if (mm === null || !(mm < SEVERE_LOW_MMOL)) return false;
  const t = whenMs(m);
  if (!t) return false;
  const age = nowMs - t;
  return age <= OUT_FRESH_MS && age >= -5 * 60e3;
}

/** هل قياس/علاج أحدث يقفل حالة الهبوط الحاد المفتوحة؟ (قياس غير حاد، أو علاج هبوط مسجَّل) */
function closesSevere(m, episodeReadingMs) {
  if (!m) return false;
  const t = whenMs(m);
  if (!(t > Number(episodeReadingMs || 0))) return false;
  if (m.hypoTreatment) return true;
  if (m.doseOnly || mmolOf(m) === null) return false;
  return !(mmolOf(m) < SEVERE_LOW_MMOL);
}

/** هل حان تذكير حالة مفتوحة؟ يرجع 'send' | 'wait' | 'close' */
function severeStep(ep, nowMs) {
  if (!ep || ep.open !== true) return "close";
  if (nowMs - Number(ep.openedMs || 0) > SEVERE_MAX_AGE_MS) return "close";
  if (Number(ep.reminders || 0) >= SEVERE_MAX_REMINDERS) return "close";
  return nowMs - Number(ep.lastSentMs || 0) >= SEVERE_REPEAT_MS ? "send" : "wait";
}

/** توقيت جرعة قاعدية 'HH:MM' موحَّد (أو null) */
function cleanBasalTime(v) {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(v == null ? "" : v).trim());
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
}
function localDate(ms, tz) {
  const zone = validZone(tz) || BASAL_TZ;
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date(ms));
}
/**
 * هل هذه الكتابة على basalLogs تستحق إشعار "اتسجّلت الجرعة"؟
 * فقط عند الانتقال إلى taken=true (لا تعديل جرعة مسجلة)، ولسجل اليوم المحلي (لا الأيام السابقة).
 */
function shouldConfirmBasal(before, after, date, nowMs, tz) {
  if (!after || after.taken !== true) return false;
  if (before && before.taken === true) return false;
  return date === localDate(nowMs, tz);
}
// ── تذكير زيارة الدكتور (موعد المتابعة القادمة) والتحاليل الدورية ──
// الفترات بالأيام: السكر التراكمي كل 3 أشهر، والباقي سنويًا. التذكير قبل الاستحقاق بشهر.
const LAB_INTERVALS = { hba1c: 90, thyroid: 365, celiac: 365, renal: 365, lipid: 365, preventive: 365 };
const LAB_LEAD_DAYS = 30;
const LAB_CATCHUP_DAYS = 2; // يعوّض تعثّر تشغيل يوم أو يومين دون تكرار (المفتاح يمنع التكرار)
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function daysBetween(a, b) {
  if (!DATE_RE.test(a || "") || !DATE_RE.test(b || "")) return NaN;
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
}

/** نفس منطق صفحة التحاليل: أي تصنيفات تحتويها هذه الوثيقة */
function labCategoriesOf(d) {
  const out = [];
  if (!d || typeof d !== "object") return out;
  if (d.hba1c && d.hba1c.value != null) out.push("hba1c");
  if (d.thyroid && (d.thyroid.tsh != null || d.thyroid.ft4 != null)) out.push("thyroid");
  if (d.celiac && (d.celiac.ttg != null || d.celiac.result)) out.push("celiac");
  if (d.renal && (d.renal.microalb_creat != null || d.renal.creatinine != null)) out.push("renal");
  if (d.lipid && (d.lipid.tc != null || d.lipid.ldl != null)) out.push("lipid");
  if (d.preventive && (d.preventive.eye_status || d.preventive.foot_status)) out.push("preventive");
  return out;
}

function labDateOf(d) {
  if (d && typeof d.date === "string" && DATE_RE.test(d.date)) return d.date;
  const ms = whenMs(d);
  return ms ? new Date(ms).toISOString().slice(0, 10) : "";
}

/** أحدث تاريخ فحص لكل تصنيف من قائمة وثائق التحاليل */
function latestLabDates(docs) {
  const latest = {};
  for (const d of docs || []) {
    const date = labDateOf(d);
    if (!date) continue;
    for (const cat of labCategoriesOf(d)) {
      if (!latest[cat] || date > latest[cat]) latest[cat] = date;
    }
  }
  return latest;
}

/** تواريخ الفحص (كنص) التي قد يحين تذكيرها اليوم: تُستخدم لاستعلام collectionGroup */
function labQueryDates(today) {
  const set = new Set();
  for (const interval of new Set(Object.values(LAB_INTERVALS))) {
    for (let k = 0; k <= LAB_CATCHUP_DAYS; k++) set.add(addDays(today, -(interval - LAB_LEAD_DAYS + k)));
  }
  return [...set];
}

/** تصنيفات التحاليل التي يحين تذكيرها اليوم، مع مفتاح يمنع التكرار لنفس الدورة */
function labsDueToday(latest, today) {
  const out = [];
  for (const [cat, interval] of Object.entries(LAB_INTERVALS)) {
    const last = latest && latest[cat];
    if (!last) continue; // لم يُسجَّل فحص: الدكتور هو من يحدد البداية، فلا تذكير
    const since = daysBetween(last, today);
    const from = interval - LAB_LEAD_DAYS;
    if (since >= from && since <= from + LAB_CATCHUP_DAYS) out.push({ cat, key: cat + ":" + last });
  }
  return out;
}

function hhmmOf(ms, tz) {
  const min = minuteOfDay(ms, tz);
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}
/**
 * أوقات الجرعة التي بلغت الآن "الموعد + 10 دقائق": الدقيقة الحالية والسابقة (سماحية لتأخر الجدولة).
 * كل عنصر: الساعة المحفوظة على الطفل واليوم المحلي الذي وقعت فيه الجرعة (يعالج تجاوز منتصف الليل).
 */
function basalWindow(nowMs, tz) {
  const out = [];
  for (const back of [0, 60e3]) {
    const t = nowMs - BASAL_FIRST_MS - back;
    out.push({ hhmm: hhmmOf(t, tz), date: localDate(t, tz) });
  }
  return out;
}
/** خطوة تذكير الجرعة القاعدية: 'close' (سُجّلت/انتهى الحد) | 'send' | 'wait' */
function basalStep(ep, taken, nowMs) {
  if (!ep || ep.open !== true || taken === true) return "close";
  if (nowMs - Number(ep.openedMs || 0) > BASAL_MAX_AGE_MS) return "close";
  if (Number(ep.reminders || 0) >= BASAL_MAX_REMINDERS) return "close";
  return nowMs - Number(ep.lastSentMs || 0) >= BASAL_REPEAT_MS ? "send" : "wait";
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
  if (kind !== "out" && kind !== "review" && kind !== "severe" && kind !== "basal" && kind !== "basalDone" && kind !== "visit" && kind !== "lab") return false;
  // الهبوط الحاد يتبع اختيار "قراءة خارج المدى" ويتخطى ساعات الهدوء
  if (kind === "severe") return tokenDoc.out === true;
  // تذكير الجرعة: مفعّل ما لم يُطفأ صراحة (توكنات قديمة بلا الحقل)، ويحترم ساعات الهدوء
  if (kind === "basal" || kind === "basalDone") return tokenDoc.basal !== false && !isQuiet(tokenDoc, nowMs);
  // تذكيرات المواعيد (مراجعة/زيارة/تحاليل) تتبع خيار "موعد المراجعة" وتحترم ساعات الهدوء
  const pref = kind === "visit" || kind === "lab" ? "review" : kind;
  if (tokenDoc[pref] !== true) return false;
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
  SEVERE_LOW_MMOL, SEVERE_REPEAT_MS, SEVERE_MAX_REMINDERS, SEVERE_MAX_AGE_MS,
  mmolOf, isSevereLow, closesSevere, severeStep,
  EPISODE_RETENTION_MS, episodeExpired,
  BASAL_FIRST_MS, BASAL_REPEAT_MS, BASAL_MAX_REMINDERS, BASAL_MAX_AGE_MS, BASAL_TZ,
  cleanBasalTime, localDate, hhmmOf, LAB_INTERVALS, LAB_LEAD_DAYS, daysBetween, labCategoriesOf, latestLabDates, labQueryDates, labsDueToday, basalWindow, basalStep, shouldConfirmBasal,
  whenMs, recipientsOf, shouldAlertOut, capAllows, reviewKind,
  isQuiet, tokenWants, isDeadTokenError, validZone, minuteOfDay, addDays,
};
