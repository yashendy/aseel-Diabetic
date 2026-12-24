// js/meals-save.js
// حفظ الوجبة وتذكير ما بعد الوجبة
// نُقل حرفيًا من js/meals.js (القسم المقابل) بلا تغيير في المنطق.
// الفرق الوحيد: ما كان يعتمد على متغيرات meals.js (state, els, ...) يصله الآن من setupMealsSave(ctx) الذي يستدعيه meals.js قبل أي استخدام.
import { db } from './firebase-config.js';
import { stamp } from './caregiver.js?v=3';
import { doc, setDoc, addDoc, getDocs, query, where, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { round, whenFromParts, mealOfSlot, SLOT_ORDER, isMealDoc, glucoseFields, validateGlucoseEntry } from './dose-engine.js?v=2';
import { itemMacros } from './meals-library.js?v=1';
import { latestByWhen, loadTodayMeals } from './meals-logs.js?v=1';

let addHoursToTimeStr, PRE_TO_POST_SLOT, state, els, measColl, loadIOB;
export function setupMealsSave(ctx) { ({ addHoursToTimeStr, PRE_TO_POST_SLOT, state, els, measColl, loadIOB } = ctx); }

// ========================================================

// 9. الحفظ

// ========================================================


function showPostMealReminder(timeStr, slotKey, dateStr, splitInfo = null) {

  if (!els.postMealReminderBanner) return;

  const postTime = addHoursToTimeStr(timeStr, 2);

  const postSlot = PRE_TO_POST_SLOT[slotKey] || 'OTHER';

  if (els.pmTime) els.pmTime.textContent = postTime;

  if (els.pmActionBtn) {

    els.pmActionBtn.href = `measurements.html?child=${encodeURIComponent(state.childId)}&slot=${encodeURIComponent(postSlot)}&date=${encodeURIComponent(dateStr)}&time=${encodeURIComponent(postTime)}`;

  }

  if (els.pmSplitAlert) {

    if (splitInfo && splitInfo.enabled && splitInfo.later > 0) {

      els.pmSplitAlert.style.display = 'block';

      els.pmSplitAlert.innerHTML = `🍕 <b>تذكير جرعة مؤجلة (Dual-Wave):</b> الجرعة الثانية المطلوبة هي <b>${splitInfo.later} U</b> تؤخذ بعد ساعتين مع فحص السكر للتأكد.`;

    } else {

      els.pmSplitAlert.style.display = 'none';

    }

  }

  els.postMealReminderBanner.classList.remove('hidden');

  els.postMealReminderBanner.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

}


export function initMealSave() {
  els.btnSaveMeal.onclick = async () => {

    const t = state.therapy; if (!t) return;

    const carbs = parseFloat(els.manualCarbs.value) || 0;

    const bg = parseFloat(els.preBg.value);

    if (!carbs && isNaN(bg)) { alert("أدخل الكارب أو قراءة السكر للحفظ."); return; }
    if (String(els.preBg.value ?? '').trim() !== '') { const _chk = validateGlucoseEntry(els.preBg.value, els.preBgUnit.value); if (!_chk.ok) { alert(_chk.error); return; } }

    const totalDose = parseFloat(els.doseFinalInput.value) || 0;

    const calc = state.lastCalc;

    const suggested = calc && !calc.blocked ? calc.finalDose : null;

    // ---- حواجز الأمان قبل الحفظ ----

    if (t.maxDose && totalDose > t.maxDose) {

      alert(`⛔ الجرعة (${totalDose}U) أعلى من الحد الأقصى المحدد للطفل (${t.maxDose}U). عدّل الجرعة أو راجع الطبيب لتعديل الحد.`);

      return;

    }

    if (calc?.isHypo && totalDose > 0 && !confirm("⚠️ السكر منخفض الآن! هل أنت متأكد من إعطاء أنسولين؟")) return;

    if (suggested === null && totalDose > 0 && !confirm("الجرعة مُدخلة يدوياً بدون حساب من الحاسبة (إعدادات ناقصة). هل راجعتِها مع الطبيب؟")) return;

    if (suggested !== null && Math.abs(totalDose - suggested) > Math.max(t.step, suggested * 0.2) &&

        !confirm(`الجرعة المدخلة (${totalDose}U) تختلف عن المحسوبة (${suggested}U). تأكيد الحفظ؟`)) return;

    els.btnSaveMeal.disabled = true; els.btnSaveMeal.textContent = "جاري الحفظ...";

    try {

      const timeObj = whenFromParts(state.date, state.time);

      // أهداف الدايت

      const updates = {};

      const tCarb = Number(els.dailyCarbTarget.value); const tCal = Number(els.dailyCalorieTarget.value);

      if (tCarb > 0 && tCarb !== state.child.dietGoal) updates.dietGoal = tCarb;

      if (tCal > 0 && tCal !== state.child.calorieGoal) updates.calorieGoal = tCal;

      if (Object.keys(updates).length > 0) { await setDoc(doc(db, `parents/${state.parentId}/children/${state.childId}`), updates, { merge: true }); Object.assign(state.child, updates); }

      // أحدث وثيقة لنفس اليوم والوجبة

      const snap = await getDocs(query(measColl(), where("date", "==", state.date)));

      const target = latestByWhen(snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(d => d.slotKey === state.slot && !d.doseOnly));

      // تصحيح أُعطي مسبقاً من صفحة القياس (لم يكن وجبة) → يُحفظ ويُحسب ضمن إجمالي الجرعات

      const earlier = (target && !isMealDoc(target)) ? (Number(target.correctionDose) || 0) : 0;

      const items = state.mealItems.map(it => {

        const m = itemMacros(it);

        return { name: it.name, foodId: it.id || null, qty: it.mealQty, unit: m.unitLabel, grams: round(m.grams, 1), carbs_g: round(m.carbs, 1), netCarb_g: round(m.net, 1), fiber_g: round(m.fiber, 1), protein_g: round(m.protein, 1), fat_g: round(m.fat, 1), kcal: round(m.kcal, 0), gi: m.gi || null };

      });

      const payload = {

        date: state.date, time: state.time, when: timeObj, slotKey: state.slot, slotOrder: SLOT_ORDER[state.slot] || 200,

        mealSaved: true,

        carbs, calories: round(state.currentMealCalories, 1),

        protein: round(state.mealStats.pro, 1), fat: round(state.mealStats.fat, 1), fiber: round(state.mealStats.fiber, 1), avgGI: state.mealStats.avgGI || null,

        carbDose: calc && !calc.blocked ? round(calc.carbDose, 2) : null,

        correctionDose: calc && !calc.blocked ? round(Math.max(0, calc.correction), 2) : (parseFloat(els.doseCorrection?.value) || 0),

        totalDose: round(totalDose + earlier, 2),

        earlierCorrectionDose: earlier > 0 ? earlier : null,

        suggestedDose: suggested,

        doseOverridden: suggested !== null ? Math.abs(totalDose - suggested) > 1e-9 : true,

        iobUsed: calc ? round(calc.iobUsed, 2) : null,

        cfUsed: t.CF, crUsed: calc?.cr ?? t.CR[mealOfSlot(state.slot)] ?? null, targetUsed: t.target,

        netCarbRule: state.rule,

        hypoTreatment: els.hypoTreatment?.value || "",

        notes: els.mealNotes?.value || "",
        doseTime: (document.getElementById("doseTimeMeal")?.value) || null,
        bgTime: (document.getElementById("bgTimeMeal")?.value) || null

      };

      if (items.length > 0) payload.mealItemsRef = items;

      if (!isNaN(bg)) {

        Object.assign(payload, glucoseFields(bg, els.preBgUnit.value, t));

        payload.measureMethod = els.measureSource.value === 'cgm' ? 'sensor' : 'blood';

      }

      if (state.splitBolus?.enabled && state.splitBolus.later > 0) {

        payload.splitBolus = {

          enabled: true,

          ratio: state.splitBolus.ratio,

          now: state.splitBolus.now,

          later: state.splitBolus.later,

          delayHours: state.splitBolus.delayHours || 2

        };

      }

      if (target && !isMealDoc(target) && !payload.bgTime && target.time) payload.bgTime = target.time;
      if (target) await setDoc(doc(measColl(), target.id), { ...payload, updatedAt: serverTimestamp() }, { merge: true });

      else await addDoc(measColl(), stamp({ ...payload, createdAt: serverTimestamp() }));

      showPostMealReminder(state.time, state.slot, state.date, payload.splitBolus);

      await loadTodayMeals(); loadIOB();

    } catch (e) {

      console.error(e);

      alert("خطأ في الحفظ: " + e.message);

    } finally { els.btnSaveMeal.disabled = false; els.btnSaveMeal.textContent = "💾 اعتماد الجرعة وحفظ الوجبة"; }

  };
}
