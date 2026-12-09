"use strict";

/**
 * USDA FoodData Central: بحث للأدمن فقط. المفتاح (USDA_API_KEY) يبقى في الخادم.
 * الناتج "مرشّحات للمراجعة" فقط: لا كتابة في المكتبة من هنا، والأدمن يؤكد المطابقة ثم يحفظ.
 */

const FDC_SEARCH = "https://api.nal.usda.gov/fdc/v1/foods/search";
const TYPES = ["Foundation", "SR Legacy", "Branded"];
const MAX_RESULTS = 8;

// أرقام العناصر في FDC (nutrientNumber)
const NUT = { carbs: "205", fiber: "291", protein: "203", fat: "204", kcal: "208" };

function cleanQuery(q) {
  const s = String(q == null ? "" : q).replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
  if (s.length < 2 || s.length > 80) return null;
  return s;
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 10) / 10 : null;
}

function nutrientMap(list) {
  const out = {};
  for (const n of Array.isArray(list) ? list : []) {
    const key = String(n && (n.nutrientNumber || n.number) || "");
    if (key && out[key] === undefined && n.value !== undefined && n.value !== null) out[key] = n.value;
  }
  return out;
}

// تحويل نتيجة FDC إلى مرشّح بصيغة per100 (قيم FDC لكل 100 جم، وللمشروبات لكل 100 مل)
function mapFood(f) {
  if (!f || !f.fdcId) return null;
  const m = nutrientMap(f.foodNutrients);
  const kcal = m[NUT.kcal] !== undefined ? m[NUT.kcal] : null;
  const unit = String(f.servingSizeUnit || "").toLowerCase();
  return {
    fdcId: Number(f.fdcId),
    description: String(f.description || "").slice(0, 160),
    dataType: String(f.dataType || ""),
    brand: String(f.brandOwner || f.brandName || "").slice(0, 80),
    gtin: String(f.gtinUpc || ""),
    ingredients: String(f.ingredients || "").slice(0, 200),
    serving: f.servingSize ? { size: num(f.servingSize), unit: unit === "ml" ? "ml" : unit === "g" ? "g" : unit, text: String(f.householdServingFullText || "").slice(0, 60) } : null,
    per100: {
      carbs_g: num(m[NUT.carbs]),
      fiber_g: num(m[NUT.fiber]),
      protein_g: num(m[NUT.protein]),
      fat_g: num(m[NUT.fat]),
      cal_kcal: num(kcal),
    },
    basis: "per 100 g (or 100 ml for liquids) as published by FDC",
    url: `https://fdc.nal.usda.gov/food-details/${Number(f.fdcId)}/nutrients`,
    complete: [NUT.carbs, NUT.protein, NUT.fat, NUT.kcal].every((k) => m[k] !== undefined),
  };
}

async function searchUsda({ apiKey, query, fetchImpl = fetch, timeoutMs = 12000 }) {
  const q = cleanQuery(query);
  if (!q) return { error: "bad-query", candidates: [] };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    // المفتاح في الترويسة لا في الرابط كي لا يظهر في السجلات
    const res = await fetchImpl(FDC_SEARCH, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Api-Key": apiKey },
      body: JSON.stringify({ query: q, dataType: TYPES, pageSize: MAX_RESULTS, pageNumber: 1 }),
      signal: ctrl.signal,
    });
    if (!res.ok) return { error: "upstream-" + res.status, candidates: [] };
    const json = await res.json();
    const candidates = (Array.isArray(json.foods) ? json.foods : []).map(mapFood).filter(Boolean).slice(0, MAX_RESULTS);
    return { candidates, totalHits: Number(json.totalHits) || 0 };
  } catch (e) {
    return { error: e && e.name === "AbortError" ? "timeout" : "network", candidates: [] };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { cleanQuery, mapFood, searchUsda, nutrientMap, TYPES, MAX_RESULTS };
