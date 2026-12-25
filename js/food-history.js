// js/food-history.js
// سجل تعديلات الصنف (نافذة السجل)
// نُقل حرفيًا من js/food-items.js (القسم المقابل) بلا تغيير في المنطق.
// الفرق الوحيد: ما كان يعتمد على متغيرات food-items.js (cache, me, toast, ...) يصله الآن من setupFoodHistory
import { collection, getDocs, query, orderBy, limit } from 'https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js';
import { esc } from './food-utils.js';

const $ = id => document.getElementById(id);
let ctx;
export function setupFoodHistory(c) { ctx = c; }

// ============================================================

// 6) سجل التعديلات

// ============================================================

const FIELD_LABEL = { name: 'الاسم', category: 'الفئة', per100: 'القيم الغذائية', units: 'المقادير', tags: 'الوسوم', allergens: 'الحساسية', isActive: 'الحالة', verified: 'التوثيق', source: 'المصدر', kind: 'النوع', recipe: 'الوصفة', barcode: 'الباركود', '*': 'الصنف كاملاً' };

const ACTION_LABEL = { create: '➕ إنشاء', update: '✏️ تعديل', archive: '🗄️ أرشفة', restore: '♻️ استرجاع', verify: '✅ توثيق', delete: '🗑️ حذف', import: '📥 استيراد' };

const P100_LABEL = { carbs_g: 'كارب', fiber_g: 'ألياف', protein_g: 'بروتين', fat_g: 'دهون', cal_kcal: 'سعرات', gi: 'GI' };



function describeChange(h, key) {

  const b = h.before?.[key], a = h.after?.[key];

  if (key === 'per100') {

    const parts = Object.keys(P100_LABEL).filter(k => (b?.[k] ?? null) !== (a?.[k] ?? null)).map(k => `${P100_LABEL[k]}: <code>${esc(b?.[k] ?? '—')}</code> ← <code>${esc(a?.[k] ?? '—')}</code>`);

    return parts.join(' | ') || 'بدون فرق ظاهر';

  }

  if (['name', 'category', 'source', 'kind'].includes(key)) return `<code>${esc(b ?? '—')}</code> ← <code>${esc(a ?? '—')}</code>`;

  if (key === 'isActive') return a ? 'نشط' : 'مؤرشف';

  if (key === 'verified') return a ? 'موثّق' : 'غير موثّق';

  if (key === 'units') return (a || []).map(u => `${esc(u.label)}=${esc(u.grams)}g`).join('، ');

  if (key === 'tags' || key === 'allergens') return (a || []).map(esc).join(' ') || 'بدون';

  return '';

}



export async function openHistory(id) {

  const f = ctx.cache.find(x => x.id === id);

  $('hist-title').textContent = `سجل: ${f?.name || ''}`;

  $('hist-body').innerHTML = '<div class="muted">جاري التحميل...</div>';

  $('hist-dialog').showModal();

  try {

    const snap = await getDocs(query(collection(ctx.FOODS, id, 'history'), orderBy('at', 'desc'), limit(30)));

    if (snap.empty) { $('hist-body').innerHTML = '<div class="muted">لا يوجد سجل لهذا الصنف (الأصناف القديمة يبدأ سجلها من أول تعديل).</div>'; return; }

    $('hist-body').innerHTML = snap.docs.map(s => {

      const h = s.data();

      const when = h.at?.toDate ? h.at.toDate().toLocaleString('ar-EG') : '';

      const changed = (h.changed || []).filter(k => k !== '*');

      return `<div class="hist-item">

        <div class="h"><span>${esc(ACTION_LABEL[h.action] || h.action)} — ${esc(h.byName || '')}</span><span>${esc(when)}</span></div>

        ${changed.length ? changed.map(k => `<div><b>${esc(FIELD_LABEL[k] || k)}:</b> ${describeChange(h, k)}</div>`).join('') : `<div class="muted">${esc(FIELD_LABEL['*'])}</div>`}

      </div>`;

    }).join('');

  } catch (e) { console.error(e); $('hist-body').innerHTML = `<div class="muted">تعذر تحميل السجل: ${esc(e.message)}</div>`; }

}



