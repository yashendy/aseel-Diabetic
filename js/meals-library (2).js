// js/meals-library.js
// مكتبة الأصناف وبطاقة الصنف وجدول مكوّنات الوجبة
// نُقل حرفيًا من js/meals.js (القسم المقابل) بلا تغيير في المنطق.
// الفرق الوحيد: ما كان يعتمد على متغيرات meals.js (state, els, ...) يصله الآن من setupMealsLibrary(ctx) الذي يستدعيه meals.js قبل أي استخدام.
import { db } from './firebase-config.js';
import { collection, doc, setDoc, getDocs } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import * as FS from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { loadFoodLibrary } from './food-cache.js';
import { esc } from './dose-engine.js?v=2';
import { normAr } from './food-utils.js';
import { calculateBolus } from './meals-dose.js?v=2';
import { mealVerification } from './dose-gate.js?v=1';

let $, fmt, SAFE_PLACEHOLDER, state, els, fiberFactor, updateDietProgress;
export function setupMealsLibrary(ctx) { ({ $, fmt, SAFE_PLACEHOLDER, state, els, fiberFactor, updateDietProgress } = ctx); }

// ========================================================

// 6. مكتبة الأصناف

// ========================================================

export async function fetchFoodLibrary() {

  try {

    let all;
    try { all = (await loadFoodLibrary(db, FS)).foods; }
    catch (_) { const snap = await getDocs(collection(db, "admin/global/foodItems")); all = snap.docs.map(d => ({ id: d.id, ...d.data() })); }

    state.globalFoods = all.filter(f => f.isActive !== false);

    renderLibrary(); els.loadingLibrary.style.display = 'none';

  } catch (err) { els.loadingLibrary.textContent = "⚠️ خطأ في تحميل المكتبة."; }

}

export function renderLibrary() {

  if (!els.itemsGrid) return;

  const rawQ = els.searchBox ? els.searchBox.value : '';

  const words = normAr(rawQ).split(' ').filter(Boolean);

  let list = state.globalFoods.filter(f => {

    if (!f._norm) {

      f._norm = normAr(`${f.name || ''} ${f.barcode || ''} ${f.category || ''} ${(f.tags || []).join(' ')} ${(f.units || []).map(u => u.label).join(' ')}`);

    }

    return !words.length || words.every(w => f._norm.includes(w));

  });

  if (state.isRescueMode) {

    list = list.filter(f => f.tags && f.tags.includes('#علاج_هبوط'));

  } else if (state.libTab === 'presets') {

    if (!state.presetMeals.length) {

      els.itemsGrid.innerHTML = `<div class="ua2fba54a">لا توجد وجبات محفوظة بعد.<br><br>ركّب أي وجبة في الجدول واضغط على زر "⭐ حفظ كوصفة / وجبة جاهزة" لتظهر هنا!</div>`;

      return;

    }

    const q = words.join(' ');

    let pList = state.presetMeals;

    if (q) pList = pList.filter(p => normAr(p.name).includes(q));

    if (!pList.length) {

      els.itemsGrid.innerHTML = `<div class="ua2fba54a">لا توجد وجبة جاهزة مطابقة لبحثك.</div>`;

      return;

    }

    els.itemsGrid.innerHTML = pList.map(p => {

      const summary = p.items.map(i => `${esc(i.name)} (${i.mealQty} ${i.availableUnits?.[i.selectedUnitIndex]?.label || 'حصة'})`).join(' • ');

      return `

        <div class="preset-card" data-id="${esc(p.id)}">

          <div class="preset-head">

            <span class="preset-title">🍱 ${esc(p.name)}</span>

            <div class="preset-macros">

              <span class="ufd8aea27">كارب: ${fmt(p.totalCarbs)}g</span>

              <span class="u953f8fcf">سعرات: ${fmt(p.totalCalories, 0)} kcal</span>

            </div>

          </div>

          <div class="preset-summary">${summary}</div>

          <div class="preset-actions">

            <button class="btn danger sm" type="button" data-act="del-preset" data-id="${esc(p.id)}">🗑️ حذف</button>

            <button class="btn primary sm" type="button" data-act="apply-preset" data-id="${esc(p.id)}">➕ تطبيق هذه الوجبة</button>

          </div>

        </div>`;

    }).join('');

    return;

  } else if (state.libTab === 'favorites') {

    list = list.filter(f => state.favorites.has(f.id));

  } else if (state.libTab === 'most-used') {

    const mostUsedSet = new Set(state.mostUsedIds);

    list = list.filter(f => mostUsedSet.has(f.id));

    list.sort((a, b) => state.mostUsedIds.indexOf(a.id) - state.mostUsedIds.indexOf(b.id));

  }

  if (!list.length) {

    let emptyMsg = 'لا توجد نتائج مطابقة لبحثك.';

    if (state.isRescueMode) emptyMsg = 'لا توجد أصناف مخصصة لعلاج الهبوط في المكتبة.';

    else if (state.libTab === 'favorites') emptyMsg = 'لا توجد أصناف في المفضلة بعد. اضغط على النجمة ⭐ بجانب أي صنف لإضافته للمفضلة!';

    else if (state.libTab === 'most-used') emptyMsg = 'لم يتم تسجيل وجبات سابقة بعد لاستنتاج الأصناف الأكثر استخداماً.';

    els.itemsGrid.innerHTML = `<div class="ua2fba54a">${emptyMsg}</div>`;

    return;

  }

  els.itemsGrid.innerHTML = list.map(f => {

    return libCardHtml(f);


  }).join('');

}

export async function toggleFavorite(foodId) {

  if (state.favorites.has(foodId)) {

    state.favorites.delete(foodId);

  } else {

    state.favorites.add(foodId);

  }

  const arr = [...state.favorites];

  localStorage.setItem(`fav_foods_${state.childId}`, JSON.stringify(arr));

  if ($('favCount')) $('favCount').textContent = arr.length;

  renderLibrary();

  try {

    if (state.childId && state.parentId) {

      await setDoc(doc(db, `parents/${state.parentId}/children/${state.childId}`), { favoriteFoodIds: arr }, { merge: true });

    }

  } catch (err) {

    console.warn('Sync favorite failed:', err);

  }

}

export function addItemToMeal(id) {

  const food = state.globalFoods.find(f => f.id === id);

  if (!food) return;

  if (state.isRescueMode) {

    const carbsPer100 = Number(food.per100?.carbs_g) || 0;

    if (carbsPer100 <= 0) { alert('هذا الصنف لا يحتوي على كارب فلا يصلح لرفع السكر. اختر صنفاً آخر.'); return; }

    const target = state.therapy?.hypoCarbs || 15;

    const roundedGrams = Math.round((target / carbsPer100) * 100);

    if (els.hypoTreatment) els.hypoTreatment.value = `تم الرفع بـ ${roundedGrams} جرام/مل من ${food.name} (${target} جم كارب) 🧃`;

    els.libModal.classList.remove('open');

    state.isRescueMode = false;

    return;

  }

  const _sel = takeLibSel(food); state.mealItems.push({ uid: Date.now().toString(), ...food, mealQty: _sel.qty, selectedUnitIndex: _sel.unitIdx, availableUnits: food.units?.length ? food.units : [{ label: '100 جرام', grams: 100 }] });

  state.manualCarbDirty = false;

  if (els.searchBox) els.searchBox.value = '';

  renderLibrary(); renderMealTable(); updateMealTotals();

  els.libModal.classList.remove('open');

}

// حساب مكونات صنف واحد (مصدر واحد للجدول والإجماليات والحفظ)

export function itemMacros(item) {

  const unit = item.availableUnits[item.selectedUnitIndex];

  const grams = (Number(item.mealQty) || 0) * (unit?.grams || 100);

  const ratio = grams / 100;

  const p = item.per100 || {};

  const carbs = (p.carbs_g || 0) * ratio, fiber = (p.fiber_g || 0) * ratio;

  return {

    unitLabel: unit?.label || '100 جرام', grams, carbs, fiber,

    net: Math.max(0, carbs - fiber * fiberFactor()),

    protein: (p.protein_g || 0) * ratio, fat: (p.fat_g || 0) * ratio, kcal: (p.cal_kcal || 0) * ratio,

    gi: Number(p.gi) || 0

  };

}

export function renderMealTable() {

  if (!state.mealItems.length) { els.mealBody.innerHTML = `<tr><td colspan="10" class="muted uf11f776f">لم يتم إضافة أصناف للوجبة بعد.</td></tr>`; return; }

  els.mealBody.innerHTML = state.mealItems.map((item, idx) => {

    const m = itemMacros(item);

    const opts = item.availableUnits.map((u, i) => `<option value="${i}" ${item.selectedUnitIndex == i ? 'selected' : ''}>${esc(u.label)}</option>`).join('');

    return `

      <tr data-idx="${idx}">

        <td class="u043cdaec">${esc(item.name)} ${item.verified === true ? '' : '<span class="badge warn">غير موثّق</span> '}${m.gi > 70 ? '<span class="ufddbc8bf">عالي GI</span>' : ''}</td>

        <td><input type="number" step="0.5" class="qty-input input ucba0e28d" value="${esc(item.mealQty)}"></td>

        <td><select class="unit-select input uff25b348">${opts}</select></td>

        <td class="ue6d28bc9">${fmt(m.net)}</td>

        <td class="muted">${fmt(m.fiber)}</td>

        <td class="muted">${fmt(m.protein)}</td>

        <td class="muted">${fmt(m.fat)}</td>

        <td class="muted">${fmt(m.kcal)}</td>

        <td class="muted">${m.gi || '—'}</td>

        <td><button class="del-btn">✕</button></td>

      </tr>`;

  }).join('');

  // تحديث الإجماليات فقط أثناء الكتابة (بدون إعادة رسم الجدول حتى لا يفقد الحقل التركيز)

  document.querySelectorAll('.qty-input').forEach(i => i.oninput = e => {

    state.mealItems[e.target.closest('tr').dataset.idx].mealQty = Number(e.target.value) || 0;

    state.manualCarbDirty = false; updateMealTotals(); refreshRowCells(e.target.closest('tr'));

  });

  document.querySelectorAll('.unit-select').forEach(s => s.onchange = e => { state.mealItems[e.target.closest('tr').dataset.idx].selectedUnitIndex = Number(e.target.value); state.manualCarbDirty = false; renderMealTable(); updateMealTotals(); });

  document.querySelectorAll('.del-btn').forEach(b => b.onclick = e => { state.mealItems.splice(e.target.closest('tr').dataset.idx, 1); state.manualCarbDirty = false; renderMealTable(); updateMealTotals(); });

}

function refreshRowCells(tr) {

  const m = itemMacros(state.mealItems[tr.dataset.idx]); const td = tr.querySelectorAll('td');

  td[3].textContent = fmt(m.net); td[4].textContent = fmt(m.fiber); td[5].textContent = fmt(m.protein); td[6].textContent = fmt(m.fat); td[7].textContent = fmt(m.kcal);

}

export function updateMealTotals() {

  let sumNet = 0, sumFib = 0, sumFat = 0, sumPro = 0, sumCal = 0, weightedGI = 0, giSum = 0;

  state.mealItems.forEach(item => {

    const m = itemMacros(item);

    sumNet += m.net; sumFib += m.fiber; sumFat += m.fat; sumPro += m.protein; sumCal += m.kcal;

    if (m.gi > 0 && m.net > 0) { weightedGI += m.gi * m.net; giSum += m.net; }

  });

  const avgGI = giSum > 0 ? Math.round(weightedGI / giSum) : 0;

  els.sumCarbsNet.textContent = `${fmt(sumNet)} g`; els.sumFiber.textContent = `${fmt(sumFib)} g`;

  els.sumProtein.textContent = `${fmt(sumPro)} g`; els.sumFat.textContent = `${fmt(sumFat)} g`;

  els.sumCalories.textContent = `${fmt(sumCal, 0)} kcal`; els.avgGI.textContent = avgGI || '—';

  state.currentMealCarbs = sumNet; state.currentMealCalories = sumCal;

  state.mealStats = { fat: sumFat, pro: sumPro, avgGI, fiber: sumFib };

  state.mealVerification = mealVerification(state.mealItems);

  if (!state.manualCarbDirty) els.manualCarbs.value = fmt(sumNet, 1);

  updateDietProgress(state.currentMealCarbs, state.currentMealCalories);

  calculateBolus();

}


// ===== بطاقة مكتبة الطعام: الأرقام حسب الكمية والوحدة المختارة (عرض فقط، لا تغيير في حساب الجرعة) =====
var LIB_DEFAULT_UNITS = [{ label: '100 جرام', grams: 100 }];
function libUnits(f) { return f.units?.length ? f.units : LIB_DEFAULT_UNITS; }
function libSelMap() { return state.libSel || (state.libSel = {}); }
function libSel(f) { return libSelMap()[f.id] || { qty: 1, unitIdx: 0 }; }
function takeLibSel(f) {
  const s = libSel(f); delete libSelMap()[f.id];
  return { qty: s.qty > 0 ? s.qty : 1, unitIdx: libUnits(f)[s.unitIdx] ? s.unitIdx : 0 };
}
function libScaled(f, qty, unitIdx) {
  const u = libUnits(f)[unitIdx] || libUnits(f)[0];
  const grams = (Number(qty) || 0) * (Number(u.grams) || 100);
  const p = f.per100 || {};
  const sc = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) ? null : Number(v) * grams / 100;
  return { grams, carbs: sc(p.carbs_g), fiber: sc(p.fiber_g), protein: sc(p.protein_g), fat: sc(p.fat_g), kcal: sc(p.cal_kcal) };
}
function libNum(v, d = 1) { return v === null ? '—' : (+v).toFixed(d); }
function libCardHtml(f) {
  const isFav = state.favorites.has(f.id);
  const imgUrl = f.image?.thumb || f.image?.url || f.imageUrl || SAFE_PLACEHOLDER;
  const gi = Number(f.per100?.gi);
  const giHtml = gi > 0
    ? `<span class="lib-gi ${gi > 70 ? 'high' : ''}">GI: ${esc(gi)} <small>غير موثّق</small></span>`
    : `<span class="lib-gi unknown">GI: غير معروف</span>`;
  const rescue = state.isRescueMode;
  const s = rescue ? { qty: 1, unitIdx: 0 } : libSel(f);
  const m = rescue ? libScaled({ ...f, units: LIB_DEFAULT_UNITS }, 1, 0) : libScaled(f, s.qty, s.unitIdx);
  const mm = m;
  const opts = libUnits(f).map((u, i) => `<option value="${i}" ${s.unitIdx == i ? 'selected' : ''}>${esc(u.label)}</option>`).join('');
  const sel = rescue
    ? `<div class="lib-sel"><span class="lib-grams">القيم لكل 100 جم</span></div>`
    : `<div class="lib-sel"><input type="number" class="lib-qty input" min="0.1" step="any" value="${esc(s.qty)}" inputmode="decimal"><select class="lib-unit input">${opts}</select><span class="lib-grams">= ${libNum(m.grams)} جم</span></div>`;
  return `
      <div class="food-lib-item" data-id="${esc(f.id)}">
        <button class="fav-btn ${isFav ? 'is-fav' : ''}" type="button" data-act="toggle-fav" title="${isFav ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}">${isFav ? '★' : '☆'}</button>
        <div class="food-img-col"><img src="${esc(imgUrl)}" onerror="this.src='${SAFE_PLACEHOLDER}';" alt="${esc(f.name)}" loading="lazy"></div>
        <div class="details">
          <div class="food-title">${esc(f.name)}</div>
          ${sel}
          <div class="macros-grid">
            <div class="m-box"><span class="m-val" data-k="carbs">${libNum(mm.carbs)}${mm.carbs === null ? '' : 'g'}</span><span class="m-lbl">كارب</span></div>
            <div class="m-box"><span class="m-val" data-k="fiber">${libNum(mm.fiber)}${mm.fiber === null ? '' : 'g'}</span><span class="m-lbl">ألياف</span></div>
            <div class="m-box"><span class="m-val" data-k="protein">${libNum(mm.protein)}${mm.protein === null ? '' : 'g'}</span><span class="m-lbl">بروتين</span></div>
            <div class="m-box"><span class="m-val" data-k="fat">${libNum(mm.fat)}${mm.fat === null ? '' : 'g'}</span><span class="m-lbl">دهون</span></div>
            <div class="m-box"><span class="m-val u2a4cda41" data-k="kcal">${libNum(mm.kcal, 0)}</span><span class="m-lbl">kcal</span></div>
          </div>
          <div class="lib-gi-row">${giHtml}</div>
        </div>
        <button class="btn primary sm add-btn" data-act="add">${rescue ? 'اختيار للرفع' : 'إضافة'}</button>
      </div>`;
}
function libRefreshCard(card) {
  const f = state.globalFoods.find(x => x.id === card.dataset.id); if (!f) return;
  const qty = Number(card.querySelector('.lib-qty').value);
  const unitIdx = Number(card.querySelector('.lib-unit').value) || 0;
  libSelMap()[f.id] = { qty, unitIdx };
  const m = libScaled(f, qty > 0 ? qty : 0, unitIdx);
  const put = (k, v, d = 1) => { const el = card.querySelector(`[data-k="${k}"]`); if (el) el.textContent = libNum(v, d) + (v === null || k === 'kcal' ? '' : 'g'); };
  put('carbs', m.carbs); put('fiber', m.fiber); put('protein', m.protein); put('fat', m.fat); put('kcal', m.kcal, 0);
  card.querySelector('.lib-grams').textContent = `= ${libNum(m.grams)} جم`;
  const btn = card.querySelector('.add-btn'); if (btn) btn.disabled = !(qty > 0);
}
document.addEventListener('input', e => { const c = e.target.closest?.('.food-lib-item'); if (c && e.target.matches('.lib-qty')) libRefreshCard(c); });
document.addEventListener('change', e => { const c = e.target.closest?.('.food-lib-item'); if (c && e.target.matches('.lib-unit')) libRefreshCard(c); });
