// js/food-import.js
// استيراد وتصدير الأصناف (CSV)
// نُقل حرفيًا من js/food-items.js (القسم المقابل) بلا تغيير في المنطق.
// الفرق الوحيد: ما كان يعتمد على متغيرات food-items.js (cache, me, toast, ...) يصله الآن من setupFoodImport
import { db } from './firebase-config.js';
import { collection, doc, writeBatch, serverTimestamp } from 'https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js';
import { esc, normAr, watchedSnapshot, rowToFood, parseCSV, kcalFromMacros, foodsToCSV, csvTemplate, buildSearchFields } from './food-utils.js';

const $ = id => document.getElementById(id);
let ctx;
export function setupFoodImport(c) { ctx = c; }

let importRows = [];

// ============================================================

// 7) استيراد / تصدير CSV

// ============================================================

function download(name, text) {

  const url = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8;' }));

  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);

}

export function exportCSV() {

  const list = [...ctx.cache].sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));

  download(`food-library-${new Date().toISOString().slice(0, 10)}.csv`, foodsToCSV(list));

  ctx.toast(`تم تصدير ${list.length} صنف`);

}



export function openImport() {

  importRows = []; $('imp-file').value = ''; $('imp-table').innerHTML = ''; $('imp-summary').textContent = ''; $('imp-run').disabled = true;

  $('imp-dialog').showModal();

}

export function wireImport() {

  $('imp-close').onclick = () => $('imp-dialog').close();

  $('imp-cancel').onclick = () => $('imp-dialog').close();

  $('imp-template').onclick = () => download('food-import-template.csv', csvTemplate());

  $('imp-file').onchange = async e => { const f = e.target.files[0]; if (f) parseImport(await f.text()); };

  $('imp-skipdup').onchange = () => renderImport();

  $('imp-run').onclick = runImport;

}



function parseImport(text) {

  const rows = parseCSV(text);

  if (rows.length < 2) { $('imp-summary').textContent = '❌ الملف فارغ أو بدون صفوف بيانات.'; return; }

  const headers = rows[0].map(h => h.trim().toLowerCase());

  const need = ['name', 'carbs_g', 'fiber_g', 'protein_g', 'fat_g'];

  const missing = need.filter(h => !headers.includes(h));

  if (missing.length) { $('imp-summary').textContent = `❌ أعمدة ناقصة: ${missing.join(', ')}`; $('imp-table').innerHTML = ''; return; }



  const existing = new Set(ctx.cache.map(f => f.normalizedName || normAr(f.name)));

  const seen = new Set();

  importRows = rows.slice(1).map((r, i) => {

    const obj = {}; headers.forEach((h, idx) => { obj[h] = r[idx] ?? ''; });

    const res = rowToFood(obj);

    const key = normAr(res.food.name);

    const dup = !!key && (existing.has(key) || seen.has(key));

    if (key) seen.add(key);

    return { n: i + 2, ...res, dup };

  });

  renderImport();

}

function renderImport() {

  const skip = $('imp-skipdup').checked;

  const ok = importRows.filter(r => !r.errors.length && !(skip && r.dup));

  const bad = importRows.filter(r => r.errors.length).length;

  const dups = importRows.filter(r => !r.errors.length && r.dup).length;

  $('imp-summary').textContent = `الإجمالي ${importRows.length} • صالح للاستيراد ${ok.length} • به أخطاء ${bad} • مكرر ${dups}${skip ? ' (سيُتخطّى)' : ''}`;

  $('imp-run').disabled = ok.length === 0;

  $('imp-table').innerHTML = `<thead><tr><th>#</th><th>الاسم</th><th>الفئة</th><th>كارب</th><th>ألياف</th><th>بروتين</th><th>دهون</th><th>الحالة</th></tr></thead><tbody>` +

    importRows.slice(0, 300).map(r => {

      const p = r.food.per100; const cls = r.errors.length ? 'bad' : (r.dup ? 'dup' : (r.warnings.length ? 'warn' : ''));

      const msg = r.errors.length ? '❌ ' + r.errors.join(' • ') : (r.dup ? '↺ مكرر' + (r.warnings.length ? ' • ' + r.warnings.join(' • ') : '') : (r.warnings.length ? '⚠️ ' + r.warnings.join(' • ') : '✓'));

      return `<tr class="${cls}"><td>${r.n}</td><td>${esc(r.food.name)}</td><td>${esc(r.food.category)}</td><td>${esc(p.carbs_g ?? '')}</td><td>${esc(p.fiber_g ?? '')}</td><td>${esc(p.protein_g ?? '')}</td><td>${esc(p.fat_g ?? '')}</td><td>${esc(msg)}</td></tr>`;

    }).join('') + `</tbody>`;

}



async function runImport() {

  const skip = $('imp-skipdup').checked;

  const rows = importRows.filter(r => !r.errors.length && !(skip && r.dup));

  if (!rows.length) return;

  if (!confirm(`استيراد ${rows.length} صنف؟ سيُحفظون غير موثّقين.`)) return;

  const btn = $('imp-run'); btn.disabled = true; btn.textContent = 'جاري الاستيراد...';

  try {

    for (let i = 0; i < rows.length; i += 150) {

      const batch = writeBatch(db);

      rows.slice(i, i + 150).forEach(r => {

        const f = r.food; const per100 = { ...f.per100 };

        let kcalEstimated = false;

        if (per100.cal_kcal === null) { per100.cal_kcal = Math.round(kcalFromMacros(per100)); kcalEstimated = true; }

        const ref = doc(ctx.FOODS);

        const after = { ...f, per100, verified: false, kind: 'food', isActive: true };

        batch.set(ref, {

          name: f.name, category: f.category, kind: 'food', per100, units: f.units, tags: f.tags, allergens: f.allergens, source: f.source || 'import',

          verified: false, kcalEstimated, recipe: null, image: { path: '', url: '', thumb: '' },

          ...buildSearchFields(f), isActive: true, createdAt: serverTimestamp(), createdBy: ctx.me.uid, updatedAt: serverTimestamp(), updatedBy: ctx.me.uid

        });

        batch.set(doc(collection(ref, 'history')), ctx.historyEntry('import', ['*'], null, watchedSnapshot(after)));

      });

      await batch.commit();

    }

    ctx.toast(`تم استيراد ${rows.length} صنف ✅`);

    $('imp-dialog').close();

  } catch (e) { console.error(e); alert('تعذر الاستيراد: ' + e.message); }

  finally { btn.textContent = 'استيراد الصالح'; btn.disabled = false; }

}





