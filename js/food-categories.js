// js/food-categories.js
// إدارة الفئات المخصصة وقوائم الفئات
// نُقل حرفيًا من js/food-items.js (القسم المقابل) بلا تغيير في المنطق.
// الفرق الوحيد: ما كان يعتمد على متغيرات food-items.js (cache, me, toast, ...) يصله الآن من setupFoodCategories
import { db } from './firebase-config.js';
import { doc, getDoc, setDoc, serverTimestamp } from 'https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js';
import { esc, CATEGORIES, BASE_CATEGORIES } from './food-utils.js';

const $ = id => document.getElementById(id);
const CATS_DOC_REF = doc(db, 'admin', 'global', 'settings', 'categories');
let ctx;
export function setupFoodCategories(c) { ctx = c; }

let activeCategories = [...CATEGORIES];
let customCategories = [];

// ============================================================

// 10) إدارة الفئات المخصصة (النظام الهجين: أساسية + مخصصة للأدمن)

// ============================================================

export async function loadCustomCategories() {

  try {

    const snap = await getDoc(CATS_DOC_REF);

    if (snap.exists()) {

      const data = snap.data();

      customCategories = Array.isArray(data.custom) ? data.custom.map(s => String(s).trim()).filter(Boolean) : [];

    } else {

      customCategories = [];

    }

  } catch (err) {

    console.warn('Could not load custom categories:', err);

    customCategories = [];

  }

  refreshActiveCategories();

}



export function refreshActiveCategories() {

  const baseList = (typeof BASE_CATEGORIES !== 'undefined' && BASE_CATEGORIES.length) ? BASE_CATEGORIES : CATEGORIES;

  activeCategories = Array.from(new Set([...baseList, ...customCategories]));

  renderCategorySelectors();

}



export function renderCategorySelectors() {

  const currentFilter = $('filter-category')?.value || '';

  const currentEditCat = $('category')?.value || '';



  const catOpts = activeCategories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');

  if ($('category')) {

    $('category').innerHTML = catOpts;

    if (currentEditCat && currentEditCat !== ctx.CUSTOM_CAT) {

      ctx.ensureOption($('category'), currentEditCat, currentEditCat);

      $('category').value = currentEditCat;

    }

    ctx.addCustomCategoryOption();

  }



  if ($('filter-category')) {

    $('filter-category').innerHTML = `<option value="">كل الفئات</option>${catOpts}`;

    if (currentFilter && activeCategories.includes(currentFilter)) {

      $('filter-category').value = currentFilter;

    }

  }

}



export function openCategoriesManager() {

  renderCategoriesList();

  if ($('new-cat-name')) $('new-cat-name').value = '';

  if ($('cats-val-msg')) $('cats-val-msg').classList.add('hidden');

  $('cats-dialog')?.showModal();

}



function renderCategoriesList() {

  const container = $('cats-list-container');

  if (!container) return;



  const baseList = (typeof BASE_CATEGORIES !== 'undefined' && BASE_CATEGORIES.length) ? BASE_CATEGORIES : CATEGORIES;



  if ($('cats-count-badge')) {

    $('cats-count-badge').textContent = `الإجمالي: ${activeCategories.length} فئة (${customCategories.length} مخصصة)`;

  }



  container.innerHTML = activeCategories.map(cat => {

    const isBase = baseList.includes(cat);

    return `

      <div class="ueeb6cbb4">

        <div class="u492ec04a">

          <span class="u21992d5d">${esc(cat)}</span>

          ${isBase ? 

            `<span class="uc96143a2">🔒 أساسية معتمدة</span>` : 

            `<span class="u5b988ea8">✨ مخصصة</span>`

          }

        </div>

        ${!isBase ? `

          <button class="btn ghost danger sm btn-del-cat ud90a8e2b" data-cat="${esc(cat)}" type="button" title="حذف الفئة المخصصة">

            🗑️ حذف

          </button>

        ` : ''}

      </div>

    `;

  }).join('');



  container.querySelectorAll('.btn-del-cat').forEach(btn => {

    btn.onclick = async () => {

      const catToDelete = btn.getAttribute('data-cat');

      if (!catToDelete) return;



      const usedCount = ctx.cache.filter(f => f.category === catToDelete && !f.archived).length;

      let confirmMsg = `هل أنت متأكد من حذف الفئة المخصصة "${catToDelete}"؟`;

      if (usedCount > 0) {

        confirmMsg = `⚠️ تنبيه: الفئة "${catToDelete}" مستخدمة حالياً في (${usedCount}) صنف بالمكتبة.

إذا حذفتها، ستبقى الأصناف ولكن لن تظهر الفئة في قائمة الإضافة الجديدة.



هل تريد المتابعة وحذفها؟`;

      }



      if (!confirm(confirmMsg)) return;



      customCategories = customCategories.filter(c => c !== catToDelete);

      try {

        await setDoc(CATS_DOC_REF, { custom: customCategories, updatedAt: serverTimestamp() }, { merge: true });

        refreshActiveCategories();

        renderCategoriesList();

        ctx.toast(`✅ تم حذف الفئة "${catToDelete}" بنجاح`);

      } catch (err) {

        console.error(err);

        alert('خطأ أثناء حفظ التعديل: ' + err.message);

      }

    };

  });

}



export async function handleAddCustomCategory() {

  const input = $('new-cat-name');

  const valMsg = $('cats-val-msg');

  const name = input?.value?.trim();



  if (!name) {

    if (valMsg) {

      valMsg.textContent = 'يرجى كتابة اسم الفئة.';

      valMsg.classList.remove('hidden');

    }

    input?.focus();

    return;

  }



  if (activeCategories.some(c => c.toLowerCase() === name.toLowerCase())) {

    if (valMsg) {

      valMsg.textContent = `الفئة "${name}" موجودة بالفعل.`;

      valMsg.classList.remove('hidden');

    }

    input?.focus();

    return;

  }



  if (valMsg) valMsg.classList.add('hidden');

  customCategories.push(name);



  try {

    await setDoc(CATS_DOC_REF, { custom: customCategories, updatedAt: serverTimestamp() }, { merge: true });

    refreshActiveCategories();

    renderCategoriesList();

    if (input) input.value = '';

    ctx.toast(`✅ تم إضافة الفئة الجديدة "${name}" بنجاح`);



    // لو نافذة تعديل الصنف مفتوحة، نحدد الفئة الجديدة مباشرة لتسهيل الإدخال

    if ($('category')) {

      $('category').value = name;

    }

  } catch (err) {

    console.error(err);

    if (valMsg) {

      valMsg.textContent = 'خطأ أثناء حفظ الفئة: ' + err.message;

      valMsg.classList.remove('hidden');

    }

    customCategories = customCategories.filter(c => c !== name);

  }

}
