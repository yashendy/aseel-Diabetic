// tools/food-audit.mjs — تدقيق مكتبة الأصناف (قراءة فقط، لا كتابة أبدًا).
// يقرأ admin/global/foodItems عبر REST بصلاحيات مستخدم gcloud الحالي ويطبع ملخصًا للنواقص.
// الاستخدام (Cloud Shell): node tools/food-audit.mjs sugar-kids-tracker
// لا يطبع أي بيانات أطفال (المكتبة عامة)، ولا يغيّر أي وثيقة.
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

const norm = (s) => String(s || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) ? null : Number(v);
const active = foods.filter((f) => f.isActive !== false);
const pct = (n, d = active.length) => `${n} (${d ? Math.round(n * 100 / d) : 0}%)`;
const cnt = (arr, key) => arr.reduce((m, x) => { const k = key(x) || '—'; m[k] = (m[k] || 0) + 1; return m; }, {});
const top = (o, n = 12) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k}: ${v}`).join(' | ');

const hasImg = (f) => !!(f.image && (f.image.url || f.image.thumb || f.image.path)) || !!f.imageUrl;
const p = (f) => f.per100 || {};
const missing = {
  image: active.filter((f) => !hasImg(f)),
  carbs: active.filter((f) => num(p(f).carbs_g) === null),
  allMacrosZero: active.filter((f) => ['carbs_g', 'protein_g', 'fat_g', 'fiber_g'].every((k) => !num(p(f)[k]))),
  fiberMissingOrZero: active.filter((f) => !num(p(f).fiber_g)),
  protein: active.filter((f) => num(p(f).protein_g) === null),
  fat: active.filter((f) => num(p(f).fat_g) === null),
  kcal: active.filter((f) => !num(p(f).cal_kcal)),
  gi: active.filter((f) => !(num(p(f).gi) > 0)),
  noUnits: active.filter((f) => !Array.isArray(f.units) || f.units.length === 0),
  onlyGramUnit: active.filter((f) => Array.isArray(f.units) && f.units.length > 0 && f.units.every((u) => Number(u.grams) === 100 && /100|جرام|جم/.test(String(u.label)))),
  noCategory: active.filter((f) => !f.category),
  noTags: active.filter((f) => !(Array.isArray(f.tags) && f.tags.length)),
  noAllergens: active.filter((f) => !Array.isArray(f.allergens)),
  noBarcode: active.filter((f) => !f.barcode),
  unverified: active.filter((f) => f.verified !== true),
  kcalEstimated: active.filter((f) => f.kcalEstimated === true),
};

const bad = { carbsOver100: [], macroSumOver105: [], fiberOverCarbs: [], kcalMismatch: [] };
for (const f of active) {
  const c = num(p(f).carbs_g), pr = num(p(f).protein_g), ft = num(p(f).fat_g), fi = num(p(f).fiber_g), k = num(p(f).cal_kcal);
  if (c > 100) bad.carbsOver100.push(f);
  if ((c || 0) + (pr || 0) + (ft || 0) > 105) bad.macroSumOver105.push(f);
  if (fi !== null && c !== null && fi > c) bad.fiberOverCarbs.push(f);
  if (k && (c !== null || pr !== null || ft !== null)) {
    const est = 4 * (c || 0) + 4 * (pr || 0) + 9 * (ft || 0);
    if (est > 20 && Math.abs(k - est) / est > 0.35) bad.kcalMismatch.push(f);
  }
}
const groups = {};
for (const f of active) (groups[norm(f.name)] ||= []).push(f);
const dupes = Object.values(groups).filter((g) => g.length > 1);

// درجة اكتمال بسيطة من 8 معايير
const score = (f) => [hasImg(f), num(p(f).carbs_g) !== null, !!num(p(f).fiber_g) || num(p(f).fiber_g) === 0 && f.fiberChecked, !!num(p(f).protein_g), !!num(p(f).fat_g), !!num(p(f).cal_kcal), Array.isArray(f.units) && f.units.length > 1, f.verified === true].filter(Boolean).length;
const dist = cnt(active, (f) => String(score(f)));

console.log(`المشروع: ${project}`);
console.log(`إجمالي الوثائق: ${foods.length} | نشطة: ${active.length} | مؤرشفة: ${foods.length - active.length}`);
console.log(`الفئات: ${top(cnt(active, (f) => f.category), 20)}`);
console.log(`النوع (kind): ${top(cnt(active, (f) => f.kind))}`);
console.log(`المصدر (source): ${top(cnt(active, (f) => f.source))}`);
console.log('\n— النواقص (من الأصناف النشطة) —');
const labels = { image: 'بلا صورة', carbs: 'بلا كربوهيدرات', allMacrosZero: 'كل القيم الغذائية صفر/ناقصة', fiberMissingOrZero: 'ألياف صفر/ناقصة', protein: 'بلا بروتين', fat: 'بلا دهون', kcal: 'بلا سعرات', gi: 'بلا مؤشر جلايسيمي', noUnits: 'بلا وحدات منزلية', onlyGramUnit: 'وحدة 100 جم فقط', noCategory: 'بلا فئة', noTags: 'بلا وسوم', noAllergens: 'حقل الحساسية غير موجود', noBarcode: 'بلا باركود', unverified: 'غير موثّق', kcalEstimated: 'سعرات تقديرية' };
for (const [k, l] of Object.entries(labels)) console.log(`${l}: ${pct(missing[k].length)}`);
console.log('\n— قيم مشبوهة —');
console.log(`كارب > 100 جم/100: ${bad.carbsOver100.length} | مجموع الماكروز > 105: ${bad.macroSumOver105.length} | ألياف > كارب: ${bad.fiberOverCarbs.length} | سعرات لا تطابق الماكروز (>35%): ${bad.kcalMismatch.length}`);
console.log(`أسماء مكررة (بعد التطبيع): ${dupes.length} مجموعة، أمثلة: ${dupes.slice(0, 8).map((g) => g[0].name + '×' + g.length).join('، ')}`);
console.log(`توزيع درجة الاكتمال (0–8): ${top(dist, 9)}`);
const byCat = {};
for (const f of active) { const c = f.category || '—'; (byCat[c] ||= { n: 0, noImg: 0, noFiber: 0, unv: 0 }); byCat[c].n++; if (!hasImg(f)) byCat[c].noImg++; if (!num(p(f).fiber_g)) byCat[c].noFiber++; if (f.verified !== true) byCat[c].unv++; }
console.log('\n— حسب الفئة (العدد | بلا صورة | ألياف ناقصة | غير موثّق) —');
for (const [c, v] of Object.entries(byCat).sort((a, b) => b[1].n - a[1].n).slice(0, 25)) console.log(`${c}: ${v.n} | ${v.noImg} | ${v.noFiber} | ${v.unv}`);
const ex = (arr) => arr.slice(0, 6).map((f) => f.name).join('، ');
console.log('\n— أمثلة (أول 6) —');
console.log(`بلا كربوهيدرات: ${ex(missing.carbs)}`);
console.log(`مجموع ماكروز > 105: ${ex(bad.macroSumOver105)}`);
console.log(`سعرات لا تطابق: ${ex(bad.kcalMismatch)}`);
console.log(`ألياف > كارب: ${ex(bad.fiberOverCarbs)}`);

// ── فحص إضافي: الصور (مصدرها وتكرارها) والوثوقية والمؤشر الجلايسيمي حسب المصدر ──
console.log('\n— الصور —');
const urlOf = (f) => (f.image && (f.image.url || f.image.thumb)) || f.imageUrl || '';
const host = (u) => { try { return new URL(u).host; } catch { return u ? 'غير صالح' : 'بلا رابط'; } };
console.log(`مصدر الصور: ${top(cnt(active, (f) => host(urlOf(f))))}`);
console.log(`لها path على Storage: ${pct(active.filter((f) => f.image && f.image.path).length)} | لها thumb: ${pct(active.filter((f) => f.image && f.image.thumb).length)}`);
const byUrl = {};
for (const f of active) { const u = urlOf(f); if (u) (byUrl[u] ||= []).push(f.name); }
const sharedUrls = Object.values(byUrl).filter((g) => g.length > 1).sort((a, b) => b.length - a.length);
console.log(`روابط صور مكررة بين أكثر من صنف: ${sharedUrls.length} رابط، تغطي ${sharedUrls.reduce((a, g) => a + g.length, 0)} صنف. أكبرها: ${sharedUrls.slice(0, 3).map((g) => g.length + ' أصناف مثل ' + g.slice(0, 2).join('/')).join(' | ')}`);
console.log('\n— حسب المصدر (العدد | غير موثّق | بلا مؤشر جلايسيمي | بلا kind | بلا وسوم) —');
const bySrc = {};
for (const f of active) { const s2 = f.source || '—'; (bySrc[s2] ||= { n: 0, unv: 0, gi: 0, kind: 0, tags: 0 }); const b2 = bySrc[s2]; b2.n++; if (f.verified !== true) b2.unv++; if (!(num(p(f).gi) > 0)) b2.gi++; if (!f.kind) b2.kind++; if (!(Array.isArray(f.tags) && f.tags.length)) b2.tags++; }
for (const [k, v] of Object.entries(bySrc).sort((a, b) => b[1].n - a[1].n)) console.log(`${k}: ${v.n} | ${v.unv} | ${v.gi} | ${v.kind} | ${v.tags}`);
const upd = active.map((f) => f.updatedAt || f.createdAt).filter(Boolean).sort();
console.log(`\nأقدم تحديث: ${upd[0]} | أحدث تحديث: ${upd[upd.length - 1]}`);
console.log(`بلا حقل units فيها وحدة غير الجرام: ${pct(active.filter((f) => Array.isArray(f.units) && f.units.length === 1).length)} (وحدة واحدة فقط)`);
console.log(`عدد الوحدات (0/1/2/3+): ${top(cnt(active, (f) => { const n = Array.isArray(f.units) ? f.units.length : 0; return n >= 3 ? '3+' : String(n); }))}`);

if (process.argv.includes('--images')) {
  console.log('\n— أصناف بلا صورة —');
  for (const f of missing.image) console.log(`${f.id} | ${f.name} | ${f.category} | ${f.source}`);
  console.log('\n— أصناف بصور خارجية —');
  for (const f of active.filter((x) => hasImg(x) && !/firebasestorage/.test(urlOf(x)))) console.log(`${f.id} | ${f.name} | ${host(urlOf(f))}`);
  console.log('\n— عينة صور حالية (للمطابقة في الأسلوب) —');
  for (const f of active.filter((x) => /firebasestorage/.test(urlOf(x))).slice(0, 4)) console.log(`${f.name} | ${urlOf(f)}`);
}
