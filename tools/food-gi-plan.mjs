// tools/food-gi-plan.mjs — قائمة أصناف بلا GI مصنّفة (قراءة فقط، لا كتابة أبدًا).
// الاستخدام (Cloud Shell): node tools/food-gi-plan.mjs sugar-kids-tracker [candidates|excluded|composite]
// التصنيف: مستبعد = كارب أقل من 3 جم/100 جم (GI بلا معنى) | مركّب = وصفة أو وجبة مطبوخة (لا يُقدَّر له GI) | مرشّح = يُبحث له عن تطابق واضح في مرجع GI.
import { execSync } from 'node:child_process';

const project = process.argv[2];
if (!project) { console.error('usage: node tools/food-gi-plan.mjs <projectId>'); process.exit(1); }
const token = execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim();
const base = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/admin/global/foodItems`;

const dec = (v) => {
  if (v == null) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(dec);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)]));
  return null;
};

const foods = [];
let pageToken = '';
do {
  const url = `${base}?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) { console.error('HTTP', r.status, (await r.text()).slice(0, 300)); process.exit(2); }
  const j = await r.json();
  for (const d of j.documents || []) foods.push({ id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, dec(v)])) });
  pageToken = j.nextPageToken || '';
} while (pageToken);

const hasGi = (f) => Number(f.per100?.gi) > 0;
const carbs = (f) => Number(f.per100?.carbs_g) || 0;
const archived = (f) => f.archived === true || f.isArchived === true || f.status === 'archived';
const isComposite = (f) => f.kind === 'recipe' || (f.recipe && typeof f.recipe === 'object') || /وصف|recipe/i.test(String(f.source || '')) || String(f.category || '').includes('مطبوخ');
const missing = foods.filter((f) => !archived(f) && !hasGi(f));
const group = (f) => (carbs(f) < 3 ? 'excluded' : isComposite(f) ? 'composite' : 'candidates');
const by = { excluded: [], composite: [], candidates: [] };
for (const f of missing) by[group(f)].push(f);
const cnt = (arr, k) => arr.reduce((m, f) => { const v = f[k] || '—'; m[v] = (m[v] || 0) + 1; return m; }, {});
console.log(`نشطة بلا GI: ${missing.length} | مستبعد: ${by.excluded.length} | مركّب: ${by.composite.length} | مرشّح: ${by.candidates.length}`);
console.log('مرشّح حسب المصدر:', JSON.stringify(cnt(by.candidates, 'source')));
const show = process.argv[3];
if (show && by[show]) by[show].sort((a, b) => String(a.source).localeCompare(String(b.source))).forEach((f) => console.log(`${f.source || '—'} | ${f.name} | ${f.category || '—'} | كارب ${carbs(f)}`));
console.log('READ ONLY. Nothing written.');
