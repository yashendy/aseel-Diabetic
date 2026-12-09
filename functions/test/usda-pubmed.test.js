"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { cleanQuery, mapFood, searchUsda } = require("../usda");
const { matchTopic, searchPubMed, clearCache, mapSummary, buildQueries, TOPICS } = require("../pubmed");

test("cleanQuery limits", () => {
  assert.equal(cleanQuery("a"), null);
  assert.equal(cleanQuery("x".repeat(81)), null);
  assert.equal(cleanQuery("  cheddar   cheese "), "cheddar cheese");
});

const food = { fdcId: 123, description: "Cheese", dataType: "SR Legacy", foodNutrients: [
  { nutrientNumber: "205", value: 1.3 }, { nutrientNumber: "291", value: 0 }, { nutrientNumber: "203", value: 24.9 },
  { nutrientNumber: "204", value: 33.1 }, { nutrientNumber: "208", value: 404 }] };

test("mapFood maps per100 and url, no verified flag", () => {
  const m = mapFood(food);
  assert.deepEqual(m.per100, { carbs_g: 1.3, fiber_g: 0, protein_g: 24.9, fat_g: 33.1, cal_kcal: 404 });
  assert.equal(m.url, "https://fdc.nal.usda.gov/food-details/123/nutrients");
  assert.equal(m.complete, true);
  assert.equal("verified" in m, false);
});
test("mapFood missing nutrient stays null, incomplete", () => {
  const m = mapFood({ fdcId: 5, description: "x", foodNutrients: [{ nutrientNumber: "205", value: 10 }] });
  assert.equal(m.per100.fat_g, null); assert.equal(m.complete, false);
});
test("searchUsda key in header not url, maps results", async () => {
  let seen;
  const r = await searchUsda({ apiKey: "K", query: "cheese", fetchImpl: async (url, o) => { seen = { url, o }; return { ok: true, json: async () => ({ totalHits: 1, foods: [food] }) }; } });
  assert.ok(!seen.url.includes("K") && seen.o.headers["X-Api-Key"] === "K");
  assert.equal(r.candidates.length, 1);
});
test("searchUsda upstream error", async () => {
  const r = await searchUsda({ apiKey: "K", query: "cheese", fetchImpl: async () => ({ ok: false, status: 429 }) });
  assert.equal(r.error, "upstream-429");
});

test("matchTopic returns fixed query only, never user text", () => {
  const t = matchTopic("ابني عنده رياضة بكرة واسمه محمد وسكره 250");
  assert.equal(t.id, "exercise");
  assert.ok(!JSON.stringify(t).includes("محمد") && !JSON.stringify(t).includes("250"));
  assert.equal(matchTopic("صباح الخير"), null);
});

test("searchPubMed: fixed query to NCBI, returns links only, caches", async () => {
  clearCache();
  const urls = [];
  const f = async (url) => { urls.push(url); return { ok: true, json: async () => url.includes("esearch") ? { esearchresult: { idlist: ["111", "222"] } } : { result: { 111: { title: "A <i>b</i>", source: "J", pubdate: "2024 Jan" }, 222: { title: "B", source: "K", pubdate: "2023" } } } }; };
  const topic = matchTopic("رياضة");
  const refs = await searchPubMed({ apiKey: "KEY", topic, fetchImpl: f });
  assert.equal(refs.length, 2);
  assert.equal(refs[0].title, "A b");
  assert.equal(refs[0].url, "https://pubmed.ncbi.nlm.nih.gov/111/");
  assert.ok(Object.keys(refs[0]).every((k) => ["pmid", "title", "journal", "year", "url"].includes(k)));
  assert.ok(urls.every((u) => !u.includes("%D8"))); // no Arabic user text in requests
  await searchPubMed({ apiKey: "KEY", topic, fetchImpl: f });
  assert.equal(urls.length, 3);
});
test("searchPubMed failure gives empty list", async () => {
  clearCache();
  const refs = await searchPubMed({ apiKey: "K", topic: matchTopic("هبوط"), fetchImpl: async () => { throw new Error("x"); } });
  assert.deepEqual(refs, []);
});
test("mapSummary rejects missing", () => { assert.equal(mapSummary({}, "1"), null); });

test("queries: pediatric T1D only, exclude type 2, guideline tier first", () => {
  for (const tp of TOPICS) {
    const [g, r] = buildQueries({ id: tp.id, terms: tp.terms });
    for (const q of [g, r]) {
      assert.ok(q.includes('"diabetes mellitus, type 1"[MeSH Major Topic]'));
      assert.ok(q.includes("child[MeSH Terms]") && q.includes('NOT "type 2"[ti]'));
    }
    assert.ok(g.includes("guideline[pt]") && g.includes("position statement") && g.includes("ISPAD"));
    assert.ok(r.includes("review[pt]"));
  }
  const ex = buildQueries(matchTopic("رياضة"))[0];
  assert.ok(ex.includes('"exercise"') && ex.includes("[tiab]"));
});
test("searchPubMed fills from review tier when guidelines are few, dedupes", async () => {
  clearCache();
  let n = 0;
  const f = async (url) => { n++; return { ok: true, json: async () => url.includes("esearch") ? { esearchresult: { idlist: n === 1 ? ["111"] : ["111", "222", "333"] } } : { result: { 111: { title: "A", source: "J", pubdate: "2024" }, 222: { title: "B", source: "J", pubdate: "2024" }, 333: { title: "C", source: "J", pubdate: "2024" } } } }; };
  const refs = await searchPubMed({ apiKey: "K", topic: matchTopic("هبوط"), fetchImpl: f });
  assert.deepEqual(refs.map((r) => r.pmid), ["111", "222", "333"]);
});
