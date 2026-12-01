"use strict";

/**
 * مساعدات وكيل Gemini (دوال نقية قابلة للاختبار):
 *  - التحقق من الطلب وتنظيفه (لا نمرّر للـ API إلا الحقول المسموحة)
 *  - حدود الاستخدام لكل مستخدم
 *  - استدعاء Gemini مع تبديل النماذج عند الفشل
 * مفتاح Gemini لا يمرّ إلا هنا (من Secret Manager)، ولا يصل للمتصفح أبداً.
 */

// الميزات المسموحة: النماذج بالترتيب (الأسرع أولاً) وسقف الردّ
const FEATURES = {
  parent_chat:     { maxOutputTokens: 600,  models: ["gemini-flash-lite-latest"] },
  child_assistant: { maxOutputTokens: 1200, models: ["gemini-flash-lite-latest", "gemini-flash-latest", "gemini-pro-latest"] },
  meal_chef:       { maxOutputTokens: 1000, models: ["gemini-flash-lite-latest", "gemini-flash-latest", "gemini-pro-latest"] },
};

const LIMITS = {
  systemChars: 14000,  // تعليمات النظام (تتضمن ملف الطفل وقوائم الأصناف)
  turnChars: 6000,     // رسالة واحدة (قد تكون ردّاً سابقاً من المساعد)
  totalChars: 36000,   // إجمالي الطلب
  maxTurns: 30,        // عدد الرسائل
  hourly: 40,          // طلبات/ساعة لكل مستخدم
  daily: 200,          // طلبات/يوم لكل مستخدم
};

class AiInputError extends Error {}
class AiQuotaError extends Error {
  constructor(window) { super("quota:" + window); this.window = window; }
}

function validateInput(data) {
  if (!data || typeof data !== "object") throw new AiInputError("بيانات الطلب غير صالحة");

  const cfg = FEATURES[data.feature];
  if (!cfg) throw new AiInputError("نوع الطلب غير معروف");

  const system = typeof data.systemInstruction === "string" ? data.systemInstruction : "";
  if (system.length > LIMITS.systemChars) throw new AiInputError("تعليمات النظام طويلة جداً");

  if (!Array.isArray(data.contents) || data.contents.length < 1 || data.contents.length > LIMITS.maxTurns) {
    throw new AiInputError("عدد الرسائل غير صالح");
  }

  let total = system.length;
  const contents = data.contents.map((c) => {
    const role = c && c.role === "model" ? "model" : "user";
    const parts = c && Array.isArray(c.parts) ? c.parts : null;
    if (!parts || !parts.length) throw new AiInputError("رسالة غير صالحة");
    const text = parts.map((p) => (p && typeof p.text === "string" ? p.text : "")).join("\n").trim();
    if (!text) throw new AiInputError("رسالة فارغة");
    if (text.length > LIMITS.turnChars) throw new AiInputError("الرسالة طويلة جداً");
    total += text.length;
    return { role, parts: [{ text }] };
  });
  if (total > LIMITS.totalChars) throw new AiInputError("الطلب طويل جداً");
  if (contents[contents.length - 1].role !== "user") throw new AiInputError("آخر رسالة يجب أن تكون من المستخدم");

  const temperature = Number.isFinite(data.temperature)
    ? Math.min(Math.max(data.temperature, 0), 1) : 0.5;
  const maxOutputTokens = Number.isInteger(data.maxOutputTokens)
    ? Math.min(Math.max(data.maxOutputTokens, 50), cfg.maxOutputTokens) : cfg.maxOutputTokens;

  return { feature: data.feature, models: cfg.models, system, contents, temperature, maxOutputTokens };
}

function buildBody(input) {
  const body = {
    contents: input.contents,
    generationConfig: { temperature: input.temperature, maxOutputTokens: input.maxOutputTokens },
  };
  if (input.system) body.systemInstruction = { parts: [{ text: input.system }] };
  return body;
}

function extractText(json) {
  const parts = json && json.candidates && json.candidates[0] && json.candidates[0].content
    && json.candidates[0].content.parts;
  if (!Array.isArray(parts)) return "";
  return parts
    .filter((p) => p && typeof p.text === "string" && !p.thought)
    .map((p) => p.text)
    .join("")
    .trim();
}

// حد الاستخدام: يُرجع الحالة الجديدة أو يرمي AiQuotaError
function nextUsage(cur, now = new Date()) {
  const iso = now.toISOString();       // 2026-11-02T16:05:00.000Z
  const hourKey = iso.slice(0, 13);
  const dayKey = iso.slice(0, 10);
  const c = cur || {};
  const hourCount = c.hourKey === hourKey ? (c.hourCount || 0) : 0;
  const dayCount = c.dayKey === dayKey ? (c.dayCount || 0) : 0;
  if (hourCount >= LIMITS.hourly) throw new AiQuotaError("hour");
  if (dayCount >= LIMITS.daily) throw new AiQuotaError("day");
  return { hourKey, hourCount: hourCount + 1, dayKey, dayCount: dayCount + 1 };
}

// استدعاء Gemini مع تبديل النماذج. المفتاح في الترويسة (وليس في الرابط) كي لا يظهر في السجلات.
async function callGemini({ apiKey, input, fetchImpl = fetch, timeoutMs = 15000, budgetMs = 50000 }) {
  const started = Date.now();
  const body = JSON.stringify(buildBody(input));
  let lastStatus = null;

  for (const model of input.models) {
    if (Date.now() - started > budgetMs - 3000) break;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body,
          signal: ctrl.signal,
        }
      );
      if (!res.ok) {
        // نسجّل سبب الرفض من Google (رمز الحالة + رسالة قصيرة) لتشخيص المشكلة؛ لا يتضمن المفتاح
        let reason = "";
        try {
          const eb = await res.json();
          reason = [eb && eb.error && eb.error.status, eb && eb.error && eb.error.message].filter(Boolean).join(": ").slice(0, 200);
        } catch (e) { /* تجاهل */ }
        lastStatus = reason ? `${res.status} ${reason}` : String(res.status);
        continue;
      }
      const json = await res.json();
      const text = extractText(json);
      if (text) return { text, model, usage: json.usageMetadata || null };
      lastStatus = "empty";
    } catch (e) {
      lastStatus = e && e.name === "AbortError" ? "timeout" : "network";
    } finally {
      clearTimeout(timer);
    }
  }
  return { text: "", model: null, usage: null, status: lastStatus };
}

module.exports = {
  FEATURES, LIMITS, AiInputError, AiQuotaError,
  validateInput, buildBody, extractText, nextUsage, callGemini,
};
