"use strict";

/**
 * مراجع PubMed لمحادثة ولي الأمر (للحسابات الداخلية فقط حالياً).
 * حدود الخصوصية:
 *  - لا يخرج إلى NCBI أي نص من المستخدم ولا أي بيانات طفل. نص السؤال يُطابَق محلياً مع قائمة مواضيع ثابتة،
 *    والذي يُرسل لـ NCBI هو استعلام ثابت من القائمة فقط.
 *  - الناتج روابط ومعلومات نشر (عنوان، مجلة، سنة، PMID) بلا تفسير ولا تلخيص ولا يُمرَّر للنموذج.
 */

const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";
const TOOL = "aseel-platform";
const MAX_REFS = 3;
const TTL_MS = 24 * 3600 * 1000;

// topic: نمط عربي/إنجليزي يُطابق السؤال محلياً. terms: كلمات الموضوع الثابتة (تُرسل لـ NCBI بدل نص المستخدم).
// الاستعلام: سكري النوع الأول عند الأطفال/المراهقين فقط (بدون النوع الثاني) + إرشادات وبيانات موقف أولاً
// (ISPAD / ADA / EASD وغيرها) ثم المراجعات كخيار ثانٍ فقط إن لم يكتمل العدد.
const BASE = '"diabetes mellitus, type 1"[MeSH Major Topic] AND (child[MeSH Terms] OR adolescent[MeSH Terms] OR pediatric*[tiab] OR paediatric*[tiab]) NOT "type 2"[ti]';
const GUIDE = '(guideline[pt] OR practice guideline[pt] OR consensus[ti] OR "position statement"[ti] OR "standards of care"[ti] OR ISPAD[ti])';
const REVIEW = '(review[pt] OR systematic review[pt])';
const TOPICS = [
  { id: "carb-counting", re: /(عد\s*الكارب|حساب\s*الكارب|الكربوهيدرات|كارب|carb)/i, terms: ["carbohydrate counting", "carbohydrate", "nutritional management", "nutrition"], field: "ti" },
  { id: "exercise", re: /(رياضة|رياضه|تمرين|كورة|سباحة|exercise|sport)/i, terms: ["exercise", "physical activity"], field: "tiab" },
  { id: "sick-day", re: /(مرض|سخونة|حمى|نزلة|قيء|استفراغ|sick day|illness)/i, terms: ["sick day", "intercurrent illness", "acute illness", "ketoacidosis"], field: "ti" },
  { id: "cgm", re: /(حساس|cgm|libre|dexcom|مراقبة\s*مستمرة|ليبري|ديكسكوم)/i, terms: ["continuous glucose monitoring", "CGM"], field: "tiab" },
  { id: "hypoglycemia", re: /(هبوط|hypo)/i, terms: ["hypoglycemia", "hypoglycaemia"], field: "ti" },
  { id: "ketones", re: /(كيتون|كيتونات|ketone|ketoacidosis|dka)/i, terms: ["ketoacidosis", "ketone", "ketones"], field: "ti" },
  { id: "school", re: /(مدرسة|مدرسه|school)/i, terms: ["school", "schools"], field: "ti" },
  { id: "psychosocial", re: /(نفسي|نفسية|قلق|اكتئاب|ضغط عصبي|psycholog|anxiety|depress|distress)/i, terms: ["psychosocial", "psychological", "mental health"], field: "ti" },
  { id: "diet", re: /(تغذية|تغذيه|أكل|اكل|نظام\s*غذائي|وجبات|diet|nutrition)/i, terms: ["nutritional management", "nutrition", "diet", "dietary"], field: "ti" },
  { id: "overview", re: /(سكر|سكري|ايه هو|ما هو|diabetes)/i, terms: [], field: "tiab" },
];

function termClause(terms, field) {
  // الوسم يجب أن يُكتب لكل كلمة (وسم المجموعة بين الأقواس يتجاهله PubMed ويبحث في كل الحقول)
  return terms.length ? ` AND (${terms.map((t) => `"${t}"[${field}]`).join(" OR ")})` : "";
}
// طبقتان: الإرشادات (الموضوع في العنوان/الملخص) ثم المراجعات (الموضوع في العنوان فقط)
function buildQueries(topic) {
  const t = topic.terms || [];
  const tail = ' AND hasabstract AND ("2016"[dp] : "3000"[dp])';
  return [
    `${BASE}${termClause(t, topic.field === "ti" ? "ti" : "tiab")} AND ${GUIDE}${tail}`,
    `${BASE}${termClause(t, "ti")} AND ${REVIEW}${tail}`,
  ];
}

// يطابق آخر رسالة للمستخدم محلياً فقط. لا يعيد أي جزء من نصها.
function matchTopic(userText) {
  const t = String(userText || "");
  if (!t) return null;
  for (const topic of TOPICS) if (topic.re.test(t)) return { id: topic.id, terms: topic.terms.slice(), field: topic.field };
  return null;
}

const cache = new Map();

function mapSummary(result, uid) {
  const r = result && result[uid];
  if (!r || !r.title) return null;
  const year = String(r.pubdate || "").match(/\d{4}/);
  return {
    pmid: String(uid),
    title: String(r.title).replace(/<[^>]+>/g, "").slice(0, 220),
    journal: String(r.source || "").slice(0, 80),
    year: year ? year[0] : "",
    url: `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(uid)}/`,
  };
}

async function getJson(url, fetchImpl, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function searchPubMed({ apiKey, topic, fetchImpl = fetch, timeoutMs = 6000, now = Date.now() }) {
  if (!topic || !topic.id || !Array.isArray(topic.terms)) return [];
  const hit = cache.get(topic.id);
  if (hit && now - hit.at < TTL_MS) return hit.refs;
  // NCBI يوصي بتمرير tool و email (الإيميل يُضاف عبر متغير بيئة اختياري)
  const common = `tool=${TOOL}&retmode=json${process.env.NCBI_CONTACT_EMAIL ? "&email=" + encodeURIComponent(process.env.NCBI_CONTACT_EMAIL) : ""}`;
  const key = apiKey ? `&api_key=${encodeURIComponent(apiKey)}` : "";
  const ids = [];
  for (const term of buildQueries(topic)) {
    if (ids.length >= MAX_REFS) break;
    const s = await getJson(`${EUTILS}/esearch.fcgi?db=pubmed&retmax=${MAX_REFS}&sort=relevance&term=${encodeURIComponent(term)}&${common}${key}`, fetchImpl, timeoutMs);
    const got = s && s.esearchresult && Array.isArray(s.esearchresult.idlist) ? s.esearchresult.idlist : [];
    for (const id of got) if (/^\d{1,9}$/.test(id) && !ids.includes(id) && ids.length < MAX_REFS) ids.push(id);
  }
  if (!ids.length) return [];
  const sum = await getJson(`${EUTILS}/esummary.fcgi?db=pubmed&id=${ids.join(",")}&${common}${key}`, fetchImpl, timeoutMs);
  const refs = ids.map((id) => mapSummary(sum && sum.result, id)).filter(Boolean);
  if (refs.length) cache.set(topic.id, { at: now, refs });
  return refs;
}

function clearCache() { cache.clear(); }

module.exports = { TOPICS, BASE, buildQueries, matchTopic, searchPubMed, mapSummary, clearCache, MAX_REFS };
