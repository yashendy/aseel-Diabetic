// tools/food-kind.mjs — يكتب حقل kind فقط للأصناف التي لا تحمله (المنطق في food-kind-plan.mjs).
// الافتراضي تجربة جافة بلا كتابة.  node tools/food-kind.mjs sugar-kids-tracker [--apply]
// يكتب kind وحده (updateMask=kind): لا updatedAt ولا أي قيمة غذائية ولا الصورة ولا التوثيق.
import { execSync } from 'node:child_process';

const project = process.argv[2];
if (!project) { console.error('usage: node tools/food-kind.mjs <projectId> [--apply]'); process.exit(1); }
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

import { planKinds } from './food-kind-plan.mjs';
const apply = process.argv.includes('--apply');
const plan = planKinds(foods);
const by = plan.reduce((m, p) => { m[p.kind] = (m[p.kind] || 0) + 1; return m; }, {});
console.log(`أصناف بلا kind: ${plan.length} | ${JSON.stringify(by)} | الأصناف التي لها kind (لن تُمس): ${foods.length - plan.length}`);
plan.slice(0, 8).forEach((p) => console.log(`  ${p.id} | ${p.name} → ${p.kind}`));
if (!apply) { console.log('DRY RUN only. Nothing written.'); process.exit(0); }
let ok = 0, bad = 0;
for (const p of plan) {
  const url = `${base}/${p.id}?updateMask.fieldPaths=kind&currentDocument.exists=true`;
  const r = await fetch(url, { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: { kind: { stringValue: p.kind } } }) });
  if (r.ok) ok++; else { bad++; console.log('ERROR', p.id, r.status, (await r.text()).slice(0, 120)); }
}
console.log(`تم: ${ok} | أخطاء: ${bad}`);
