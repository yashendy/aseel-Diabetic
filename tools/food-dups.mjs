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

const norm = (s) => String(s || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}]+/g, ' ').trim();
const groups = {};
for (const f of foods) (groups[norm(f.name)] ||= []).push(f);
console.log('docs loaded:', foods.length, '| active:', foods.filter((f) => f.isActive !== false).length);
for (const [k, g] of Object.entries(groups)) if (g.length > 1) {
  console.log('=== ' + k);
  for (const f of g) console.log(' ', f.id, '| isActive:', f.isActive, '| src:', f.source, '| ver:', f.verified, '| upd:', f.updatedAt, '| carbs:', (f.per100 || {}).carbs_g, '| kcal:', (f.per100 || {}).cal_kcal, '| units:', (f.units || []).length, '| img:', !!(f.image && f.image.path));
}
