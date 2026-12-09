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

// topic: نمط عربي/إنجليزي يُطابق السؤال محلياً، query: استعلام PubMed ثابت
const BASE = '("diabetes mellitus, type 1"[MeSH Terms]) AND (child[MeSH Terms] OR adolescent[MeSH Terms])';
const TOPICS = [
  { id: "carb-counting", re: /(عد\s*الكارب|حساب\s*الكارب|الكربوهيدرات|كارب|carb)/i, query: `${BASE} AND (carbohydrate counting OR "dietary carbohydrates") AND (review[pt] OR guideline[pt])` },
  { id: "exercise", re: /(رياضة|رياضه|تمرين|كورة|سباحة|exercise|sport)/i, query: `${BASE} AND exercise AND (review[pt] OR guideline[pt])` },
  { id: "sick-day", re: /(مرض|سخونة|حمى|نزلة|قيء|استفراغ|sick day|illness)/i, query: `${BASE} AND ("sick day" OR intercurrent illness) AND (review[pt] OR guideline[pt])` },
  { id: "cgm", re: /(حساس|cgm|libre|dexcom|مراقبة\s*مستمرة|ليبري|ديكسكوم)/i, query: `${BASE} AND ("continuous glucose monitoring"[MeSH Terms]) AND (review[pt] OR guideline[pt])` },
  { id: "hypoglycemia", re: /(هبوط|hypo)/i, query: `${BASE} AND hypoglycemia AND (review[pt] OR guideline[pt])` },
  { id: "ketones", re: /(كيتون|كيتونات|ketone|ketoacidosis|dka)/i, query: `${BASE} AND ("diabetic ketoacidosis"[MeSH Terms] OR ketones) AND (review[pt] OR guideline[pt])` },
  { id: "school", re: /(مدرسة|مدرسه|school)/i, query: `${BASE} AND school AND (review[pt] OR guideline[pt])` },
  { id: "diet", re: /(تغذية|تغذيه|أكل|اكل|نظام\s*غذائي|وجبات|diet|nutrition)/i, query: `${BASE} AND (nutrition OR diet) AND (review[pt] OR guideline[pt])` },
  { id: "overview", re: /(سكر|سكري|ايه هو|ما هو|diabetes)/i, query: `${BASE} AND (review[pt] OR guideline[pt])` },
];

// يطابق آخر رسالة للمستخدم محلياً فقط. لا يعيد أي جزء من نصها.
function matchTopic(userText) {
  const t = String(userText || "");
  if (!t) return null;
  for (const topic of TOPICS) if (topic.re.test(t)) return { id: topic.id, query: topic.query };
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
  if (!topic || !topic.id || !topic.query) return [];
  const hit = cache.get(topic.id);
  if (hit && now - hit.at < TTL_MS) return hit.refs;
  // NCBI يوصي بتمرير tool و email (الإيميل يُضاف عبر متغير بيئة اختياري)
  const common = `tool=${TOOL}&retmode=json${process.env.NCBI_CONTACT_EMAIL ? "&email=" + encodeURIComponent(process.env.NCBI_CONTACT_EMAIL) : ""}`;
  const key = apiKey ? `&api_key=${encodeURIComponent(apiKey)}` : "";
  const term = `${topic.query} AND hasabstract AND ("2016"[dp] : "3000"[dp])`;
  const s = await getJson(`${EUTILS}/esearch.fcgi?db=pubmed&retmax=${MAX_REFS}&sort=relevance&term=${encodeURIComponent(term)}&${common}${key}`, fetchImpl, timeoutMs);
  const ids = s && s.esearchresult && Array.isArray(s.esearchresult.idlist) ? s.esearchresult.idlist.filter((x) => /^\d{1,9}$/.test(x)).slice(0, MAX_REFS) : [];
  if (!ids.length) return [];
  const sum = await getJson(`${EUTILS}/esummary.fcgi?db=pubmed&id=${ids.join(",")}&${common}${key}`, fetchImpl, timeoutMs);
  const refs = ids.map((id) => mapSummary(sum && sum.result, id)).filter(Boolean);
  if (refs.length) cache.set(topic.id, { at: now, refs });
  return refs;
}

function clearCache() { cache.clear(); }

module.exports = { TOPICS, matchTopic, searchPubMed, mapSummary, clearCache, MAX_REFS };
