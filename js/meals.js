// js/meals.js

// ========================================================

// 1. المكتبات

// ========================================================

import { auth, db } from './firebase-config.js';

import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import { clearSessionData } from './session-clear.js';
import { initFollower } from './caregiver.js?v=3';

import { collection, doc, getDoc, addDoc, getDocs, query, where, orderBy, limit, serverTimestamp, deleteDoc } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import {

  esc, round, localDateStr, localTimeStr, whenFromParts, toDateObj, convert, mealOfSlot, getTherapy, calcIOB, extractDoseEntries, isMealDoc, glucoseMgdl

} from './dose-engine.js?v=2';

import { csvCell } from './csv-safe.js';
import { buildReportPayload, describeRequest, orderRequests, splitVisible } from './food-report.js?v=3';
import { setupMealAiChef, initMealAiChef } from './meals-ai-chef.js?v=2';
import { setupMealsDose, calculateBolus, updateSplitBolusCalculations, resetManualDose } from './meals-dose.js?v=1';
import { setupMealsLibrary, fetchFoodLibrary, renderLibrary, toggleFavorite, addItemToMeal, itemMacros, renderMealTable, updateMealTotals } from './meals-library.js?v=3';
import { setupMealsLogs, autoFetchPreMeasurement, loadTodayMeals, deleteMeal } from './meals-logs.js?v=1';
import { setupMealsSave, initMealSave } from './meals-save.js?v=1';

// ========================================================

// 2. أدوات وحالة الصفحة

// ========================================================

const $ = id => document.getElementById(id);

const fmt = (n, d = 1) => Number.isFinite(n) ? (+n).toFixed(d) : "—";

const SAFE_PLACEHOLDER = 'data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22100%22%20height%3D%22100%22%20style%3D%22background%3A%23f1f5f9%22%3E%3Ctext%20x%3D%2250%25%22%20y%3D%2250%25%22%20dominant-baseline%3D%22middle%22%20text-anchor%3D%22middle%22%20fill%3D%22%2394a3b8%22%20font-size%3D%2220%22%3E%F0%9F%8D%BD%EF%B8%8F%3C%2Ftext%3E%3C%2Fsvg%3E';

export function addHoursToTimeStr(timeStr, hours = 2) {

  if (!timeStr) return '';

  const [h, m] = String(timeStr).split(':').map(Number);

  const totalMins = (h * 60 + (m || 0) + hours * 60) % (24 * 60);

  const nh = Math.floor(totalMins / 60);

  const nm = totalMins % 60;

  return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`;

}

export const PRE_TO_POST_SLOT = {

  PRE_BREAKFAST: 'POST_BREAKFAST',

  PRE_LUNCH: 'POST_LUNCH',

  PRE_DINNER: 'POST_DINNER',

  FASTING: 'POST_BREAKFAST',

  SNACK: 'SNACK'

};

let state = {

  childId: null, parentId: null, child: null, therapy: null,

  date: localDateStr(), time: localTimeStr(), slot: "PRE_BREAKFAST",

  rule: "fullFiber", globalFoods: [], mealItems: [],

  favorites: new Set(), mostUsedIds: [], presetMeals: [], libTab: "all",

  finalDoseVal: 0, lastCalc: null, mealStats: { fat: 0, pro: 0, avgGI: 0, fiber: 0 },

  splitBolus: { enabled: false, ratio: 60, now: 0, later: 0, delayHours: 2 },

  iobDirty: false, iobAuto: 0, iobCount: 0,

  manualCarbDirty: false, manualDoseDirty: false, isRescueMode: false,

  eatenToday: 0, caloriesEatenToday: 0, currentMealCarbs: 0, currentMealCalories: 0, currentBgUnit: "mg/dL"

};

const els = {

  loader: $("loader"), chipCF: $("lblCF"), chipCR: $("lblCR"), chipTarget: $("lblTarget"),

  dateInput: $("dateInput"), timeInput: $("timeInput"), slotSelect: $("slotSelect"),

  preBg: $("preBg"), preBgUnit: $("preBgUnit"), btnFetchPre: $("btnFetchPre"),

  measureSource: $("measureSource"), trendContainer: $("trendContainer"), trendArrow: $("trendArrow"),

  netCarbRule: $("netCarbRule"), doseCorrection: $("doseCorrection"), doseCarbs: $("doseCarbs"),

  manualCarbs: $("manualCarbs"), iobValue: $("iobValue"),

  smartAlerts: $("smartAlerts"), doseFinalInput: $("doseFinalInput"), doseDetailsStr: $("doseDetailsStr"),

  hypoRescueArea: $("hypoRescueArea"), hypoRescueText: $("hypoRescueText"), hypoTreatment: $("hypoTreatment"), btnRescueLib: $("btnRescueLib"), mealNotes: $("mealNotes"),

  btnClearMeal: $("btnClearMeal"), btnSaveMeal: $("btnSaveMeal"), btnOpenLibrary: $("btnOpenLibrary"),

  mealBody: $("mealBody"), sumFiber: $("sumFiber"), sumProtein: $("sumProtein"), sumFat: $("sumFat"),

  sumCarbsNet: $("sumCarbsNet"), sumCalories: $("sumCalories"), avgGI: $("avgGI"),

  libModal: $("libModal"), libOverlay: $("libOverlay"), libClose: $("libClose"),

  searchBox: $("searchBox"), itemsGrid: $("itemsGrid"), loadingLibrary: $("loadingLibrary"),

  dailyCarbTarget: $("dailyCarbTarget"), carbProgressBar: $("carbProgressBar"), carbProgressText: $("carbProgressText"),

  dailyCalorieTarget: $("dailyCalorieTarget"), calProgressBar: $("calProgressBar"), calProgressText: $("calProgressText"),

  todayDateLabel: $("todayDateLabel"), dailyMealsBody: $("dailyMealsBody"),

  postMealReminderBanner: $("postMealReminderBanner"), pmTime: $("pmTime"),

  pmActionBtn: $("pmActionBtn"), pmDismissBtn: $("pmDismissBtn"), pmSplitAlert: $("pmSplitAlert"),

  splitBolusBox: $("splitBolusBox"), enableSplitBolus: $("enableSplitBolus"),

  splitDetailsArea: $("splitDetailsArea"), splitNowVal: $("splitNowVal"),

  splitLaterVal: $("splitLaterVal"), splitDelayHours: $("splitDelayHours"),

  btnOpenTareModal: $("btnOpenTareModal"), tareDialog: $("tareDialog"),

  tareGrossInput: $("tareGrossInput"), tareDishInput: $("tareDishInput"),

  tareNetResult: $("tareNetResult"), copyTareBtn: $("copyTareBtn"), closeTareBtn: $("closeTareBtn"),

  btnSavePresetMeal: $("btnSavePresetMeal"), savePresetDialog: $("savePresetDialog"),

  savePresetForm: $("savePresetForm"), presetMealNameInput: $("presetMealNameInput"),

  presetItemsSummary: $("presetItemsSummary"), closeSavePresetBtn: $("closeSavePresetBtn"),

  cancelSavePresetBtn: $("cancelSavePresetBtn"), presetsCount: $("presetsCount")

};

// عناصر إضافية تُنشأ برمجياً (بدون الحاجة لتعديل HTML)

const iobNote = document.createElement('div');

iobNote.className = 'muted tiny'; iobNote.style.marginTop = '4px';

els.iobValue?.parentElement?.appendChild(iobNote);

const therapyWarn = document.createElement('div');

therapyWarn.style.cssText = 'display:none; background:#fef2f2; border:1px solid #fca5a5; color:#991b1b; padding:10px; border-radius:8px; margin-bottom:10px; font-size:13px;';

(document.querySelector('.calc-row')?.parentElement || document.body).prepend(therapyWarn);

const measColl = () => collection(db, `parents/${state.parentId}/children/${state.childId}/measurements`);

function showLoader(v) { els.loader.classList.toggle('hidden', !v); }

function getSlotLabel(key) { const l = { PRE_BREAKFAST: 'الفطار', PRE_LUNCH: 'الغداء', PRE_DINNER: 'العشاء', SNACK: 'سناك' }; return l[key] || esc(key); }

const fiberFactor = () => state.rule === "fullFiber" ? 1 : state.rule === "halfFiber" ? 0.5 : 0;

// ========================================================

// 3. التحقق من الدخول وتهيئة الصفحة

// ========================================================

onAuthStateChanged(auth, async (u) => {

  if (!u) { location.href = 'index.html'; return; }

  const qp = new URLSearchParams(location.search);

  state.childId = qp.get('child') || localStorage.getItem('selectedChildId');

  const parentIdParam = qp.get('parentId');

  state.parentId = parentIdParam || localStorage.getItem('selectedParentId') || u.uid;

  if (parentIdParam) localStorage.setItem('selectedParentId', parentIdParam);

  if (!state.childId) { location.href = 'parent.html'; return; }

  state.date = qp.get("date") || state.date;

  state.time = qp.get("time") || state.time;

  state.slot = qp.get("slot") || state.slot;

  els.dateInput.value = state.date; els.timeInput.value = state.time; els.slotSelect.value = state.slot;

  const passedBg = qp.get("bg");

  if (passedBg) { els.preBg.value = passedBg; if (qp.get("unit")) els.preBgUnit.value = qp.get("unit"); }

  try {

    await loadChildData();

    setupEvents();

    if (!qp.get("slot")) autoSelectMealSlot();

    fetchFoodLibrary();

    await loadTodayMeals();

    await loadIOB();

    if (passedBg) calculateBolus();
    setupMealAiChef({ state, els, $, getSlotLabel, renderMealTable, updateMealTotals });
    initMealAiChef();

  } catch (e) { console.error(e); alert("تعذر تحميل بيانات الطفل. تأكد من الاتصال وحاول مرة أخرى."); }

  finally { showLoader(false); }

});

// ========================================================

// 4. تحميل بيانات الطفل

// ========================================================

async function loadChildData() {

  let snap = await getDoc(doc(db, `parents/${state.parentId}/children/${state.childId}`));

  if (!snap.exists() && state.parentId !== auth.currentUser?.uid) {

    const fallbackSnap = await getDoc(doc(db, `parents/${auth.currentUser.uid}/children/${state.childId}`));

    if (fallbackSnap.exists()) {

      state.parentId = auth.currentUser.uid;

      snap = fallbackSnap;

      localStorage.setItem('selectedParentId', state.parentId);

    }

  }

  if (!snap.exists()) throw new Error('Child not found');

  const c = snap.data(); state.child = { id: snap.id, ...c };

  state.therapy = getTherapy(c);

  const name = c.name || 'الطفل';

  $('topAvatar').textContent = name.charAt(0); $('topChildName').textContent = name;

  $('topChildMeta').textContent = `${c.gender === 'female' ? 'أنثى' : 'ذكر'} • ${state.therapy.unit}`;

  const isDoctor = state.parentId !== auth.currentUser?.uid;
  if (isDoctor) await initFollower(state.parentId, state.childId);
  const safeChild = encodeURIComponent(state.childId);
  const safeParent = encodeURIComponent(state.parentId);
  const qDoc = `?child=${safeChild}&parentId=${safeParent}`;
  const qChild = `?child=${safeChild}`;
    const qDocParams = isDoctor ? qDoc : qChild;
    const qParams = qDocParams;
  const workstationUrl = `doctor-child.html${qDoc}`;

  const parentNav = $('parentNav');
  const doctorNav = $('doctorNav');
  const backBtn = $('backBtn');
  const breadRoot = $('breadRootLink');

  $('breadChildName').textContent = name;

  if (isDoctor) {
    if (parentNav) { parentNav.classList.add('hidden'); parentNav.style.display = 'none'; }
    if (doctorNav) { doctorNav.classList.remove('hidden'); doctorNav.style.display = 'flex'; }

    $('navDocStation')?.setAttribute('href', workstationUrl);
    $('navDocReports')?.setAttribute('href', `reports.html${qDoc}`);
    $('navDocLabs')?.setAttribute('href', `labs.html${qDoc}`);
    $('navDocVisits')?.setAttribute('href', `visits.html${qDoc}`);
    $('navDocDoses')?.setAttribute('href', `${workstationUrl}#protocolSection`);

    if (backBtn) {
      backBtn.textContent = '🏠 رجوع للوحة العيادة';
      backBtn.onclick = () => location.href = 'doctor-dashboard.html';
    }
    if (breadRoot) {
      breadRoot.textContent = 'عيادتي (قائمة المرضى) 👨‍⚕️';
      breadRoot.href = 'doctor-dashboard.html';
    }
    if ($('breadChildName')) $('breadChildName').href = workstationUrl;
  } else {
    if (doctorNav) { doctorNav.classList.add('hidden'); doctorNav.style.display = 'none'; }
    if (parentNav) { parentNav.classList.remove('hidden'); parentNav.style.display = 'flex'; }

    $('navHome')?.setAttribute('href', `child.html${qChild}`);
    $('navMeas')?.setAttribute('href', `measurements.html${qChild}`);
    $('navMeals')?.setAttribute('href', `meals.html${qChild}`);
    $('navReports')?.setAttribute('href', `reports.html${qChild}`);
    $('navLabs')?.setAttribute('href', `labs.html${qChild}`);
    $('navVisits')?.setAttribute('href', `visits.html${qChild}`);

    if (backBtn) {
      backBtn.textContent = '🏠 رجوع للوحة الطفل';
      backBtn.onclick = () => location.href = `child.html${qChild}`;
    }
    if (breadRoot) {
      breadRoot.textContent = 'أطفالي 👨‍👩‍👧‍👦';
      breadRoot.href = 'parent.html';
    }
    if ($('breadChildName')) $('breadChildName').href = `child.html${qChild}`;
  }

  state.rule = state.therapy.netCarbRule;

  els.netCarbRule.value = state.rule;

  if (!els.preBg.value) els.preBgUnit.value = state.therapy.unit;

  state.currentBgUnit = els.preBgUnit.value;

  els.todayDateLabel.textContent = state.date;

  if (c.dietGoal) els.dailyCarbTarget.value = c.dietGoal;

  if (c.calorieGoal) els.dailyCalorieTarget.value = c.calorieGoal;

  if (els.hypoRescueText) els.hypoRescueText.textContent = `الطفل في حالة هبوط! الجرعة صُفرت. عالج بـ ${state.therapy.hypoCarbs} جرام كارب سريع (اكتب العلاج يدوياً أو دع المنصة تحسب الكمية من المكتبة) ثم أعد القياس بعد 15 دقيقة.`;

  const miss = [...state.therapy.missing];

  ['breakfast', 'lunch', 'dinner', 'snack'].forEach(k => { if (!state.therapy.CR[k]) miss.push('CR ' + ({ breakfast: 'الفطار', lunch: 'الغداء', dinner: 'العشاء', snack: 'السناك' })[k]); });

  if (miss.length) {

    therapyWarn.style.display = 'block';

    therapyWarn.innerHTML = `⚠️ <b>إعدادات الجرعة ناقصة:</b> ${esc(miss.join('، '))}. الحاسبة لن تقترح جرعة للبيانات الناقصة حتى تكتمل من <a href="child-edit.html?id=${encodeURIComponent(state.childId)}">إعدادات الطفل</a>.`;

  }

  updateFactorsDisplay();

  // تحميل المفضلة للأطعمة

  const savedFavs = c.favoriteFoodIds || JSON.parse(localStorage.getItem(`fav_foods_${state.childId}`) || '[]');

  state.favorites = new Set(savedFavs);

  if ($('favCount')) $('favCount').textContent = state.favorites.size;

  loadMostUsedFoods();

  loadPresetMeals();

}

const presetColl = () => collection(db, 'parents', state.parentId, 'children', state.childId, 'presetMeals');

async function loadPresetMeals() {

  try {

    const snap = await getDocs(presetColl());

    state.presetMeals = snap.docs.map(d => ({ id: d.id, ...d.data() }));

    localStorage.setItem(`preset_meals_${state.childId}`, JSON.stringify(state.presetMeals));

  } catch (err) {

    console.warn("تعذر جلب الوجبات الجاهزة من السيرفر، استخدام الذاكرة المحلية:", err);

    state.presetMeals = JSON.parse(localStorage.getItem(`preset_meals_${state.childId}`) || '[]');

  }

  if (els.presetsCount) els.presetsCount.textContent = state.presetMeals.length;

}

async function saveCurrentAsPreset(name) {

  if (!state.mealItems.length) {

    alert("يرجى إضافة أصناف للوجبة أولاً قبل حفظها كوصفة!");

    return;

  }

  const cleanItems = state.mealItems.map(it => {

    const m = itemMacros(it);

    return {

      id: it.id || null,

      name: it.name,

      mealQty: it.mealQty,

      selectedUnitIndex: it.selectedUnitIndex || 0,

      availableUnits: it.availableUnits || [{ label: '100 جرام', grams: 100 }],

      per100: it.per100 || {},

      macros: { net: m.net, kcal: m.kcal, protein: m.protein, fat: m.fat, fiber: m.fiber, gi: m.gi }

    };

  });

  const payload = {

    name: name.trim(),

    items: cleanItems,

    totalCarbs: round(state.currentMealCarbs, 1),

    totalCalories: round(state.currentMealCalories, 0),

    createdAt: serverTimestamp()

  };

  try {

    const docRef = await addDoc(presetColl(), payload);

    state.presetMeals.unshift({ id: docRef.id, ...payload });

    localStorage.setItem(`preset_meals_${state.childId}`, JSON.stringify(state.presetMeals));

    if (els.presetsCount) els.presetsCount.textContent = state.presetMeals.length;

    alert(`تم حفظ الوجبة "${name}" بنجاح في وجباتك الجاهزة! ⭐`);

  } catch (err) {

    console.error(err);

    alert("تعذر حفظ الوجبة الجاهزة: " + err.message);

  }

}

function applyPresetMeal(presetId) {

  const preset = state.presetMeals.find(p => p.id === presetId);

  if (!preset) return;

  state.mealItems = preset.items.map(it => ({

    uid: Date.now().toString() + '_' + Math.random().toString(36).substr(2, 4),

    id: it.id,

    name: it.name,

    mealQty: it.mealQty,

    selectedUnitIndex: it.selectedUnitIndex || 0,

    availableUnits: it.availableUnits || [{ label: '100 جرام', grams: 100 }],

    per100: it.per100 || {}

  }));

  state.manualCarbDirty = false;

  state.manualDoseDirty = false;

  renderMealTable();

  updateMealTotals();

  if (els.libModal) els.libModal.classList.remove('open');

  alert(`تم تطبيق مكونات وجبة "${preset.name}" بنجاح في الحاسبة! 🍱`);

}

async function deletePresetMeal(presetId) {

  if (!confirm("هل أنت متأكد من حذف هذه الوجبة الجاهزة؟")) return;

  try {

    await deleteDoc(doc(presetColl(), presetId));

    state.presetMeals = state.presetMeals.filter(p => p.id !== presetId);

    localStorage.setItem(`preset_meals_${state.childId}`, JSON.stringify(state.presetMeals));

    if (els.presetsCount) els.presetsCount.textContent = state.presetMeals.length;

    renderLibrary();

  } catch (err) {

    console.error(err);

    alert("تعذر حذف الوجبة: " + err.message);

  }

}

async function loadMostUsedFoods() {

  try {

    const snap = await getDocs(query(measColl(), orderBy('when', 'desc'), limit(40)));

    const counts = {};

    snap.docs.forEach(d => {

      const items = d.data().mealItemsRef || [];

      items.forEach(it => {

        if (it.foodId) {

          counts[it.foodId] = (counts[it.foodId] || 0) + 1;

        }

      });

    });

    state.mostUsedIds = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);

  } catch (err) {

    console.warn("تعذر جلب الأصناف الأكثر استخداماً:", err);

  }

}

function autoSelectMealSlot() {

  const h = parseInt(state.time.split(':')[0]);

  if (h >= 5 && h < 11) state.slot = 'PRE_BREAKFAST';

  else if (h >= 11 && h < 16) state.slot = 'PRE_LUNCH';

  else if (h >= 16 && h < 22) state.slot = 'PRE_DINNER';

  else state.slot = 'SNACK';

  els.slotSelect.value = state.slot; updateFactorsDisplay();

}

function updateFactorsDisplay() {

  const t = state.therapy; if (!t) return;

  const cr = t.CR[mealOfSlot(state.slot)];

  els.chipCF.textContent = t.CF ?? '—'; els.chipCR.textContent = cr ?? '—'; els.chipTarget.textContent = t.target ?? '—';

  calculateBolus();

}

function updateDietProgress(mealCarbs = 0, mealCals = 0) {

  const targetCarb = Number(els.dailyCarbTarget.value); const totalCarb = state.eatenToday + mealCarbs;

  if (targetCarb > 0) {

    els.carbProgressText.textContent = `${Math.round(totalCarb)} / ${targetCarb} جرام`;

    const pct = (totalCarb / targetCarb) * 100;

    els.carbProgressBar.style.width = Math.min(100, pct) + '%'; els.carbProgressBar.className = `progress-fill carb-fill ${pct > 100 ? 'danger' : pct > 85 ? 'warn' : ''}`;

  } else { els.carbProgressText.textContent = `إجمالي المستهلك اليوم: ${Math.round(totalCarb)} جرام`; els.carbProgressBar.style.width = '0%'; }

  const targetCal = Number(els.dailyCalorieTarget.value); const totalCal = state.caloriesEatenToday + mealCals;

  if (targetCal > 0) {

    els.calProgressText.textContent = `${Math.round(totalCal)} / ${targetCal} kcal`;

    const pct = (totalCal / targetCal) * 100;

    els.calProgressBar.style.width = Math.min(100, pct) + '%'; els.calProgressBar.className = `progress-fill cal-fill ${pct > 100 ? 'danger' : pct > 85 ? 'warn' : ''}`;

  } else { els.calProgressText.textContent = `إجمالي المستهلك اليوم: ${Math.round(totalCal)} kcal`; els.calProgressBar.style.width = '0%'; }

}

// ========================================================

// 5. الأنسولين النشط IOB (تلقائي من الجرعات المسجلة)

// ========================================================

async function loadIOB() {

  const t = state.therapy; if (!t) return;

  const at = whenFromParts(state.date, state.time);

  const since = new Date(at.getTime() - t.diaHours * 3600e3);

  try {

    const snap = await getDocs(query(measColl(), where('when', '>=', new Date(since.getTime() - 6 * 3600e3)), where('when', '<', new Date(at.getTime() + 6 * 3600e3))));

    let docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));

    // الوثيقة التي ستُستبدل عند الحفظ (وجبة محفوظة لنفس الوقت) لا تُحسب مرتين

    const same = docs.filter(d => d.date === state.date && d.slotKey === state.slot && isMealDoc(d));

    const skipIds = new Set(same.map(d => d.id));

    docs = docs.filter(d => !skipIds.has(d.id));

    const entries = extractDoseEntries(docs);

    state.iobAuto = calcIOB(entries, at, t.diaHours);

    state.iobCount = entries.length;

    if (!state.iobDirty) els.iobValue.value = state.iobAuto > 0 ? state.iobAuto : '';

    iobNote.textContent = entries.length

      ? `محسوب تلقائياً من ${entries.length} جرعة خلال آخر ${t.diaHours} ساعات (تقدير خطي) — يمكنك تعديله.`

      : `لا توجد جرعات مسجلة خلال آخر ${t.diaHours} ساعات.`;

  } catch (e) {

    console.error(e);

    iobNote.textContent = 'تعذر حساب IOB تلقائياً — أدخله يدوياً.';

  }

  calculateBolus();

}

// ========================================================
// 6-9. الجرعة والمكتبة والسجلات والحفظ: نُقلت إلى ملفات مستقلة (meals-dose / meals-library / meals-logs / meals-save)
// ========================================================

setupMealsDose({ fmt, state, els });
setupMealsLibrary({ $, fmt, SAFE_PLACEHOLDER, state, els, fiberFactor, updateDietProgress });
setupMealsLogs({ addHoursToTimeStr, PRE_TO_POST_SLOT, state, els, measColl, showLoader, getSlotLabel, updateDietProgress, loadIOB });
setupMealsSave({ addHoursToTimeStr, PRE_TO_POST_SLOT, state, els, measColl, loadIOB });
initMealSave();

// ========================================================

// 10. الأحداث

// ========================================================

function setupEvents() {

  $('logoutBtn').onclick = () => (clearSessionData(), signOut(auth));

  if (els.pmDismissBtn) {

    els.pmDismissBtn.onclick = () => {

      if (els.postMealReminderBanner) els.postMealReminderBanner.classList.add('hidden');

    };

  }

  const refreshContext = () => { state.iobDirty = false; loadIOB(); };

  els.dateInput.onchange = () => { state.date = els.dateInput.value; els.todayDateLabel.textContent = state.date; loadTodayMeals(); autoFetchPreMeasurement(); refreshContext(); };

  els.timeInput.onchange = () => { state.time = els.timeInput.value; refreshContext(); };

  els.slotSelect.onchange = () => { state.slot = els.slotSelect.value; state.manualDoseDirty = false; updateFactorsDisplay(); autoFetchPreMeasurement(); refreshContext(); };

  els.preBgUnit.onchange = () => {

    const newUnit = els.preBgUnit.value; const bgVal = parseFloat(els.preBg.value);

    if (!isNaN(bgVal) && state.currentBgUnit !== newUnit) {

      const v = convert(bgVal, state.currentBgUnit, newUnit);

      els.preBg.value = newUnit === 'mmol/L' ? v.toFixed(1) : Math.round(v);

    }

    state.currentBgUnit = newUnit; calculateBolus();

  };

  els.netCarbRule.onchange = () => { state.rule = els.netCarbRule.value; renderMealTable(); updateMealTotals(); };

  els.preBg.oninput = resetManualDose;

  els.iobValue.oninput = () => { state.iobDirty = true; resetManualDose(); };

  els.trendArrow.onchange = resetManualDose;

  els.manualCarbs.oninput = () => { state.manualCarbDirty = true; resetManualDose(); };

  els.measureSource.onchange = () => { els.trendContainer.classList.toggle('hidden', els.measureSource.value !== 'cgm'); resetManualDose(); };

  els.doseFinalInput.oninput = () => { state.manualDoseDirty = true; state.finalDoseVal = parseFloat(els.doseFinalInput.value) || 0; };

  els.dailyCarbTarget.oninput = () => updateDietProgress(state.currentMealCarbs, state.currentMealCalories);

  els.dailyCalorieTarget.oninput = () => updateDietProgress(state.currentMealCarbs, state.currentMealCalories);

  els.btnOpenLibrary.onclick = () => { state.isRescueMode = false; renderLibrary(); els.libModal.classList.add('open'); };

  els.btnRescueLib.onclick = () => { state.isRescueMode = true; renderLibrary(); els.libModal.classList.add('open'); };

  els.libClose.onclick = () => { state.isRescueMode = false; els.libModal.classList.remove('open'); };

  els.libOverlay.onclick = () => { state.isRescueMode = false; els.libModal.classList.remove('open'); };

  els.searchBox.oninput = renderLibrary;

  // تبويبات مكتبة الطعام (الكل / المفضلة / الأكثر استخداماً)

  const libTabs = $('libTabs');

  if (libTabs) {

    libTabs.onclick = e => {

      const tabBtn = e.target.closest('.lib-tab[data-tab]');

      if (!tabBtn) return;

      libTabs.querySelectorAll('.lib-tab[data-tab]').forEach(b => b.classList.remove('active'));

      tabBtn.classList.add('active');

      state.libTab = tabBtn.dataset.tab;

      renderLibrary();

    };

  }

  // أحداث بطاقات الأطعمة والوجبات الجاهزة

  if (els.itemsGrid) {

    // بديل onerror المضمّن (يحجبه CSP): حدث error لا يفور فنلتقطه في مرحلة الالتقاط
    els.itemsGrid.addEventListener('error', e => {
      const img = e.target;
      if (img && img.tagName === 'IMG' && img.src !== SAFE_PLACEHOLDER) img.src = SAFE_PLACEHOLDER;
    }, true);

    els.itemsGrid.onclick = async e => {

      const btn = e.target.closest('button[data-act]');

      if (!btn) return;

      const card = btn.closest('.food-lib-item') || btn.closest('.preset-card');

      if (!card) return;

      const id = card.dataset.id;

      if (btn.dataset.act === 'add') {

        addItemToMeal(id);

      } else if (btn.dataset.act === 'report-food') {
        openFoodReport(id);
      } else if (btn.dataset.act === 'toggle-fav') {

        await toggleFavorite(id);

      } else if (btn.dataset.act === 'apply-preset') {

        applyPresetMeal(id);

      } else if (btn.dataset.act === 'del-preset') {

        await deletePresetMeal(id);

      }

    };

  }

  // أحداث تجزئة الجرعة للوجبات الدسمة (Dual-Wave)

  if (els.enableSplitBolus) {

    els.enableSplitBolus.onchange = () => {

      state.splitBolus.enabled = els.enableSplitBolus.checked;

      updateSplitBolusCalculations();

    };

  }

  document.querySelectorAll('.sb-ratio-btn').forEach(btn => {

    btn.onclick = () => {

      document.querySelectorAll('.sb-ratio-btn').forEach(b => b.classList.remove('active'));

      btn.classList.add('active');

      state.splitBolus.ratio = Number(btn.dataset.ratio) || 60;

      updateSplitBolusCalculations();

    };

  });

  // أحداث حاسبة تصفير الميزان وطرح وزن الطبق (Tare)

  if (els.btnOpenTareModal && els.tareDialog) {

    els.btnOpenTareModal.onclick = () => {

      if (els.tareGrossInput) els.tareGrossInput.value = '';

      if (els.tareDishInput) els.tareDishInput.value = '';

      if (els.tareNetResult) els.tareNetResult.textContent = '0';

      els.tareDialog.showModal();

    };

    if (els.closeTareBtn) els.closeTareBtn.onclick = () => els.tareDialog.close();

    const calcNetTare = () => {

      const gross = parseFloat(els.tareGrossInput?.value) || 0;

      const dish = parseFloat(els.tareDishInput?.value) || 0;

      const net = Math.max(0, gross - dish);

      if (els.tareNetResult) els.tareNetResult.textContent = round(net, 1);

    };

    if (els.tareGrossInput) els.tareGrossInput.oninput = calcNetTare;

    if (els.tareDishInput) els.tareDishInput.oninput = calcNetTare;

    if (els.copyTareBtn) {

      els.copyTareBtn.onclick = () => {

        const netVal = parseFloat(els.tareNetResult?.textContent) || 0;

        if (netVal <= 0) {

          alert('الوزن الصافي صفر!');

          return;

        }

        if (state.mealItems.length > 0) {

          const lastIdx = state.mealItems.length - 1;

          state.mealItems[lastIdx].mealQty = round(netVal / 100, 2);

          renderMealTable();

          updateMealTotals();

          alert(`تم تعيين الوزن الصافي (${netVal} جم) للصنف الأخير بالجدول! ✔️`);

        } else {

          navigator.clipboard?.writeText(String(netVal));

          alert(`تم نسخ الوزن الصافي (${netVal} جم) للحافظة! ✔️`);

        }

        els.tareDialog.close();

      };

    }

  }

  // أحداث حفظ الوجبة الحالية كوصفة مجهزة مسبقاً (Presets)

  if (els.btnSavePresetMeal && els.savePresetDialog) {

    els.btnSavePresetMeal.onclick = () => {

      if (!state.mealItems.length) {

        alert("يرجى إضافة أصناف للوجبة أولاً قبل حفظها كوصفة!");

        return;

      }

      if (els.presetMealNameInput) els.presetMealNameInput.value = '';

      const summaryText = state.mealItems.map(i => `${i.name} (${i.mealQty} ${i.availableUnits?.[i.selectedUnitIndex]?.label || 'حصة'})`).join(' • ');

      if (els.presetItemsSummary) {

        els.presetItemsSummary.innerHTML = `<b>الأصناف:</b> ${esc(summaryText)}<br><div class="uf98c6eac"><b>الكارب:</b> ${fmt(state.currentMealCarbs)}g • <b>السعرات:</b> ${fmt(state.currentMealCalories, 0)} kcal</div>`;

      }

      els.savePresetDialog.showModal();

    };

    if (els.closeSavePresetBtn) els.closeSavePresetBtn.onclick = () => els.savePresetDialog.close();

    if (els.cancelSavePresetBtn) els.cancelSavePresetBtn.onclick = () => els.savePresetDialog.close();

    if (els.savePresetForm) {

      els.savePresetForm.onsubmit = async e => {

        e.preventDefault();

        const name = els.presetMealNameInput?.value.trim();

        if (!name) return;

        await saveCurrentAsPreset(name);

        els.savePresetDialog.close();

      };

    }

  }

  // نافذة بلاغ عن خطأ في صنف موجود (تذهب لنفس لوحة الطلبات عند الأدمن وأخصائي التغذية)
  const reportDlg = $('foodReportDialog');
  const reportForm = $('foodReportForm');
  let reportFood = null;
  function openFoodReport(foodId) {
    const f = state.globalFoods.find(x => x.id === foodId);
    if (!f || !reportDlg) return;
    reportFood = f;
    reportForm.reset();
    $('reportFoodName').textContent = f.name;
    reportDlg.showModal();
  }
  if (reportDlg && reportForm) {
    if ($('closeReportDialog')) $('closeReportDialog').onclick = () => reportDlg.close();
    if ($('cancelReportBtn')) $('cancelReportBtn').onclick = () => reportDlg.close();
    reportForm.onsubmit = async e => {
      e.preventDefault();
      const btn = $('submitReportBtn');
      btn.disabled = true;
      try {
        const payload = buildReportPayload({
          food: reportFood,
          reason: $('reportReason').value,
          note: $('reportNotes').value,
          user: auth.currentUser,
          childId: state.childId,
          now: serverTimestamp()
        });
        await addDoc(collection(db, 'admin', 'global', 'foodRequests'), payload);
        alert('تم إرسال البلاغ ✅\nسيراجعه أخصائي التغذية والإدارة.');
        reportDlg.close();
      } catch (err) {
        console.error(err);
        alert('تعذر إرسال البلاغ: ' + err.message);
      } finally {
        btn.disabled = false;
      }
    };
  }

  // بلاغاتي: ولي الأمر يرى بلاغاته وطلباته وحالتها وملاحظة الإدارة (قراءة طلباته هو فقط)
  const myRepDlg = $('myReportsDialog');
  if ($('btnOpenMyReports') && myRepDlg) {
    $('btnOpenMyReports').onclick = async () => {
      const box = $('myReportsList');
      box.textContent = 'جاري التحميل…';
      myRepDlg.showModal();
      try {
        const snap = await getDocs(query(collection(db, 'admin', 'global', 'foodRequests'), where('requestedByUid', '==', auth.currentUser.uid)));
        const rows = orderRequests(snap.docs.map(d => describeRequest(d.data())));
        box.textContent = '';
        box.style.cssText = 'max-height:60vh;overflow-y:auto';
        if (!rows.length) { box.textContent = 'لا توجد بلاغات أو طلبات بعد.'; return; }
        const chip = r => {
          const st = document.createElement('span');
          st.textContent = r.status;
          st.style.cssText = 'margin-inline-start:8px;font-size:12px;padding:2px 8px;border-radius:999px;background:' + (r.done ? '#dcfce7' : '#fef3c7');
          return st;
        };
        const line = (cls, txt) => { const d = document.createElement('div'); d.className = cls; d.textContent = txt; return d; };
        const render = r => {
          // قيد المراجعة: مفتوح بالتفاصيل. المنتهي: سطر واحد يُفتح بالضغط (علامة 💬 إن وُجدت ملاحظة)
          const el = document.createElement(r.done ? 'details' : 'div');
          el.style.cssText = 'padding:10px 0;border-bottom:1px solid #e2e8f0';
          const head = document.createElement(r.done ? 'summary' : 'div');
          if (r.done) head.style.cursor = 'pointer';
          const t = document.createElement('b');
          t.textContent = `${r.kind}: ${r.title}`;
          head.append(t, chip(r));
          if (r.done && r.note) head.append(document.createTextNode(' 💬'));
          el.append(head);
          if (r.reason) el.append(line('muted tiny', 'السبب: ' + r.reason));
          if (r.note) el.append(line('muted tiny', '💬 ملاحظة الإدارة: ' + r.note));
          return el;
        };
        const { shown, hidden } = splitVisible(rows);
        shown.forEach(r => box.append(render(r)));
        if (hidden.length) {
          const more = document.createElement('button');
          more.type = 'button';
          more.className = 'btn ghost sm';
          more.style.marginTop = '8px';
          more.textContent = `عرض الأقدم (${hidden.length})`;
          more.onclick = () => { hidden.forEach(r => box.insertBefore(render(r), more)); more.remove(); };
          box.append(more);
        }
      } catch (e) {
        console.error(e);
        box.textContent = 'تعذر تحميل البلاغات: ' + e.message;
      }
    };
    if ($('closeMyReports')) $('closeMyReports').onclick = () => myRepDlg.close();
  }

  // نافذة طلب إضافة صنف جديد من الأسرة للأدمن

  const btnOpenReq = $('btnOpenRequestModal');

  const reqDlg = $('foodRequestDialog');

  const reqForm = $('foodRequestForm');

  if (btnOpenReq && reqDlg) {

    btnOpenReq.onclick = async () => {

      reqForm.reset();

      try {

        const snap = await getDoc(doc(db, 'admin', 'global', 'settings', 'categories'));

        let cats = ['النشويات', 'الفاكهة', 'الخضروات', 'منتجات الحليب', 'منتجات اللحوم', 'البقوليات', 'المشروبات', 'الحلويات', 'الدهون والزيوت', 'وجبات جاهزة', 'أخرى'];

        if (snap.exists() && Array.isArray(snap.data()?.custom)) {

          cats = Array.from(new Set([...cats, ...snap.data().custom.filter(Boolean)]));

        }

        if ($('reqFoodCategory')) {

          $('reqFoodCategory').innerHTML = cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');

        }

      } catch (err) {

        console.warn('Could not populate reqFoodCategory dynamically:', err);

      }

      reqDlg.showModal();

    };

    if ($('closeReqDialog')) $('closeReqDialog').onclick = () => reqDlg.close();

    if ($('cancelReqBtn')) $('cancelReqBtn').onclick = () => reqDlg.close();

    reqForm.onsubmit = async e => {

      e.preventDefault();

      const submitBtn = $('submitReqBtn');

      submitBtn.disabled = true;

      submitBtn.textContent = 'جاري الإرسال...';

      try {

        const payload = {

          name: $('reqFoodName').value.trim(),

          category: $('reqFoodCategory').value,

          notes: $('reqFoodNotes').value.trim(),

          per100: {

            carbs_g: $('reqFoodCarbs').value ? Number($('reqFoodCarbs').value) : null

          },

          status: 'pending',

          requestedByUid: auth.currentUser?.uid || 'parent',

          requestedByName: auth.currentUser?.displayName || auth.currentUser?.email || state.child?.name || 'ولي أمر',

          childId: state.childId || null,

          createdAt: serverTimestamp()

        };

        await addDoc(collection(db, 'admin', 'global', 'foodRequests'), payload);

        alert('تم إرسال طلب الصنف للأدمن بنجاح! ✅\nسيقوم فريق الإدارة بمراجعته وإضافته للمكتبة.');

        reqDlg.close();

      } catch (err) {

        console.error(err);

        alert('تعذر إرسال الطلب: ' + err.message);

      } finally {

        submitBtn.disabled = false;

        submitBtn.textContent = 'إرسال الطلب للأدمن';

      }

    };

  }

  els.btnClearMeal.onclick = () => {

    state.mealItems = []; state.manualCarbDirty = false; state.manualDoseDirty = false;

    state.currentMealCarbs = 0; state.currentMealCalories = 0;

    renderMealTable(); updateMealTotals(); els.manualCarbs.value = '';

    resetManualDose();

  };

  // أزرار جدول وجبات اليوم (تعديل/حذف) بدون onclick مضمّن

  els.dailyMealsBody.addEventListener('click', e => {

    const btn = e.target.closest('button[data-act]'); if (!btn) return;

    if (btn.dataset.act === 'del') deleteMeal(btn.dataset.id);

    if (btn.dataset.act === 'edit') {

      els.slotSelect.value = btn.dataset.slot; els.slotSelect.dispatchEvent(new Event('change'));

      window.scrollTo({ top: 0, behavior: 'smooth' });

    }

  });

  const btnExportDaily = $('btnExportDailyMeals');

  if (btnExportDaily) btnExportDaily.onclick = exportDailyMealsCSV;

  const btnPrintDaily = $('btnPrintDailyMeals');

  if (btnPrintDaily) btnPrintDaily.onclick = () => window.print();

}

function exportDailyMealsCSV() {

  if (!state.validDocs || !state.validDocs.length) {

    alert("لا توجد وجبات مسجلة في هذا اليوم لتصديرها.");

    return;

  }

  const headers = [

    "تاريخ",

    "وقت الوجبة",

    "الوجبة",

    "الكارب (جم)",

    "السعرات (kcal)",

    "جرعة الكارب (وحدة)",

    "جرعة التصحيح (وحدة)",

    "إجمالي الأنسولين (وحدة)",

    "السكر قبل الوجبة",

    "السكر بعد الوجبة (+2h)",

    "تقييم الاستجابة",

    "مكونات الوجبة وملاحظاتها"

  ];

  const cell = str => csvCell(str || '');

  const rows = state.validDocs.map(m => {

    const postSlotKey = PRE_TO_POST_SLOT[m.slotKey] || 'OTHER';

    const mDateObj = toDateObj(m.when);

    let postDoc = (state.allDocs || []).find(d => d.id !== m.id && d.slotKey === postSlotKey);

    if (!postDoc && mDateObj) {

      const mEpoch = mDateObj.getTime();

      postDoc = (state.allDocs || []).find(d => {

        if (d.id === m.id) return false;

        const dEpoch = (toDateObj(d.when) || 0).getTime();

        const diffMins = (dEpoch - mEpoch) / 60000;

        return diffMins >= 75 && diffMins <= 210;

      });

    }

    let preBgStr = (m.value !== undefined && m.value !== null && m.value !== '') ? `${m.value} ${m.unit || state.therapy.unit}` : '—';

    let postBgStr = (postDoc && postDoc.value !== undefined && postDoc.value !== null && postDoc.value !== '') ? `${postDoc.value} ${postDoc.unit || state.therapy.unit}` : '—';

    let evaluation = 'لم يُسجل بعد';

    if (postDoc && postDoc.value !== undefined && postDoc.value !== null && postDoc.value !== '') {

      const postVal = Number(postDoc.value);

      const postNorm = ((g) => g === null ? NaN : convert(g, 'mg/dL', state.therapy.unit))(glucoseMgdl(postDoc, state.therapy.unit));

      const L = state.therapy.limits;

      if (postNorm < L.low) evaluation = 'هبوط (جرعة زائدة)';

      else if (postNorm > L.high) evaluation = 'ارتفاع (مراجعة معامل الكارب)';

      else evaluation = 'في الهدف (ممتاز)';

    }

    let itemsStr = '';

    if (Array.isArray(m.items) && m.items.length) {

      itemsStr = m.items.map(it => `${it.name} (${it.mealQty || 1} ${it.availableUnits?.[it.selectedUnitIndex]?.label || it.unitLabel || 'حصة'})`).join(' + ');

    } else if (m.notes) {

      itemsStr = m.notes;

    }

    return [

      cell(state.date),

      cell(m.time || '—'),

      cell(getSlotLabel(m.slotKey)),

      cell(m.carbs || 0),

      cell(Number(m.calories || 0).toFixed(0)),

      cell(m.carbDose || 0),

      cell(m.correctionDose || 0),

      cell(m.totalDose || m.totalInsulin || 0),

      cell(preBgStr),

      cell(postBgStr),

      cell(evaluation),

      cell(itemsStr)

    ].join(',');

  });

  const csvContent = '\uFEFF' + [headers.map(h => `"${h}"`).join(','), ...rows].join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });

  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');

  const childName = (state.child?.name || 'child').replace(/[\s\/\\?%*:|"<>]/g, '_');

  a.href = url;

  a.download = `وجبات_${childName}_${state.date}.csv`;

  document.body.appendChild(a);

  a.click();

  document.body.removeChild(a);

  setTimeout(() => URL.revokeObjectURL(url), 1000);

}

