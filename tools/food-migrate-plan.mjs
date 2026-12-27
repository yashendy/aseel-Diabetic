// tools/food-migrate-plan.mjs — خطة ترحيل مكتبة الأصناف (قراءة فقط، لا كتابة أبدًا).
// الاستخدام (Cloud Shell): node tools/food-migrate-plan.mjs sugar-kids-tracker [out.csv]
// يطبع ملخص ما ينقص (kind / مسببات الحساسية / وسوم) ويكتب CSV مراجعة لأخصائي التغذية. الاقتراحات بالكلمات المفتاحية للمراجعة فقط ولا تُكتب في القاعدة.
import { execSync } from 'node:child_process';

const project = process.argv[2];
if (!project) { console.error('usage: node tools/food-audit.mjs <projectId>'); process.exit(1); }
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


import { writeFileSync } from 'node:fs';
const out = process.argv[3] || 'food-review.csv';
const norm = (s) => String(s || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const KW = {
  gluten: ['قمح', 'خبز', 'عيش', 'معكرون', 'مكرون', 'باستا', 'شعري', 'كسكس', 'بسكويت', 'كيك', 'فطير', 'بيتزا', 'بقسماط', 'شوفان', 'برغل', 'فريك', 'رقاق', 'كنافه', 'بسبوسه', 'توست', 'كرواسون', 'سمبوسك', 'دقيق'],
  lactose: ['لبن', 'حليب', 'جبن', 'زبادي', 'قشطه', 'بشاميل', 'ايس كريم', 'آيس كريم', 'قريش', 'رومي', 'زبده', 'كريمه', 'مهلبيه', 'اللبن'],
  egg: ['بيض', 'شكشوك', 'عجه', 'اومليت', 'أومليت'],
  fish: ['سمك', 'جمبري', 'روبيان', 'تونه', 'سردين', 'كابوريا', 'سلمون', 'بلطي', 'بوري'],
  peanut: ['سوداني'],
  nuts: ['لوز', 'جوز', 'بندق', 'كاجو', 'فستق', 'مكسرات'],
  sesame: ['سمسم', 'طحين', 'حلاوه'],
  soy: ['صويا'],
};
const suggest = (f) => Object.entries(KW).filter(([, ws]) => ws.some((w) => norm(f.name).includes(norm(w)))).map(([k]) => k);
const noKind = foods.filter((f) => !f.kind);
const noAll = foods.filter((f) => !Array.isArray(f.allergens));
const noTags = foods.filter((f) => !Array.isArray(f.tags) || f.tags.length === 0);
const kindOf = (f) => (f.recipe && typeof f.recipe === 'object' ? 'recipe' : 'food');
const cnt2 = (arr, fn) => arr.reduce((m, x) => { const k = fn(x); m[k] = (m[k] || 0) + 1; return m; }, {});
console.log(`إجمالي: ${foods.length} | بلا kind: ${noKind.length} | بلا حقل مسببات: ${noAll.length} | بلا وسوم: ${noTags.length}`);
console.log('kind الحالي:', JSON.stringify(cnt2(foods, (f) => f.kind || '—')));
console.log('الخطة لـ kind (الحقل الوحيد الذي يُكتب آليًا، والافتراضي في الكود أصلاً food):', JSON.stringify(cnt2(noKind, kindOf)));
const sug = noAll.map((f) => ({ f, s: suggest(f) }));
console.log(`اقتراح مسببات بالكلمات المفتاحية: ${sug.filter((x) => x.s.length).length} صنف له اقتراح، و${sug.filter((x) => !x.s.length).length} بلا اقتراح (قد تعني لا شيء أو غير معروف: يقررها الأخصائي)`);
console.log('توزيع الاقتراحات:', JSON.stringify(cnt2(sug.flatMap((x) => x.s), (k) => k)));
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const rows = [['id', 'name', 'category', 'source', 'verified', 'suggestedKind', 'allergensField', 'suggestedAllergens', 'tagsCount']];
for (const f of foods) if (!f.kind || !Array.isArray(f.allergens)) rows.push([f.id, f.name, f.category, f.source, f.verified === true, f.kind || kindOf(f), Array.isArray(f.allergens) ? f.allergens.join('|') : 'غير مسجّل', Array.isArray(f.allergens) ? '' : suggest(f).join('|'), (f.tags || []).length]);
writeFileSync(out, '\ufeff' + rows.map((r) => r.map(q).join(',')).join('\n'));
console.log(`CSV المراجعة: ${out} (${rows.length - 1} صنف)`);
