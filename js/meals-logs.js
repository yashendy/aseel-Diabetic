// js/meals-logs.js
// استرجاع سجلات اليوم والقياس السابق وحذف الوجبة
// نُقل حرفيًا من js/meals.js (القسم المقابل) بلا تغيير في المنطق.
// الفرق الوحيد: ما كان يعتمد على متغيرات meals.js (state, els, ...) يصله الآن من setupMealsLogs(ctx) الذي يستدعيه meals.js قبل أي استخدام.
import { auth } from './firebase-config.js';
import { doc, getDoc, updateDoc, deleteField, getDocs, query, where, deleteDoc } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { esc, round, localDateStr, toDateObj, convert, isMealDoc, glucoseMgdl } from './dose-engine.js?v=2';
import { calculateBolus, resetManualDose } from './meals-dose.js?v=1';

let addHoursToTimeStr, PRE_TO_POST_SLOT, state, els, measColl, showLoader, getSlotLabel, updateDietProgress, loadIOB;
export function setupMealsLogs(ctx) { ({ addHoursToTimeStr, PRE_TO_POST_SLOT, state, els, measColl, showLoader, getSlotLabel, updateDietProgress, loadIOB } = ctx); }

// ========================================================

// 8. استرجاع سجلات اليوم

// ========================================================

export const latestByWhen = arr => arr.reduce((a, b) => (!a || (toDateObj(b.when) || 0) > (toDateObj(a.when) || 0)) ? b : a, null);

export async function autoFetchPreMeasurement() {

  els.btnFetchPre.textContent = "⏳...";

  try {

    const snap = await getDocs(query(measColl(), where('date', '==', state.date)));

    const found = latestByWhen(snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(d => d.slotKey === state.slot && !d.doseOnly));

    if (found) {

      els.preBg.value = found.value ?? "";

      if (found.unit) { els.preBgUnit.value = found.unit; state.currentBgUnit = found.unit; }

      els.measureSource.value = found.measureMethod === 'sensor' ? 'cgm' : 'bgm';

      els.measureSource.dispatchEvent(new Event('change'));

      if (found.carbs) { els.manualCarbs.value = found.carbs; state.manualCarbDirty = true; } else { els.manualCarbs.value = ""; }

      if (isMealDoc(found) && found.totalDose !== undefined) {

        els.doseFinalInput.value = found.totalDose;

        state.finalDoseVal = found.totalDose;

        state.manualDoseDirty = true;

      }

      if (els.hypoTreatment) els.hypoTreatment.value = found.hypoTreatment || "";

      if (els.mealNotes) els.mealNotes.value = found.notes || ""; if (isMealDoc(found) && found.time) { els.timeInput.value = found.time; state.time = found.time; }
      { const dtm = document.getElementById("doseTimeMeal"); if (dtm) dtm.value = found.doseTime || ""; const btm = document.getElementById("bgTimeMeal"); if (btm) btm.value = found.bgTime || ""; }

      calculateBolus();

      els.btnFetchPre.textContent = "✅ تم الجلب";

    } else {

      els.preBg.value = ""; els.manualCarbs.value = "";

      if (els.hypoTreatment) els.hypoTreatment.value = "";

      if (els.mealNotes) els.mealNotes.value = "";
      { const dtm = document.getElementById("doseTimeMeal"); if (dtm) dtm.value = ""; const btm = document.getElementById("bgTimeMeal"); if (btm) btm.value = ""; }

      resetManualDose();

      els.btnFetchPre.textContent = "❌ جديد";

    }

    setTimeout(() => els.btnFetchPre.textContent = "🔄 جلب", 2000);

  } catch (e) { console.error(e); els.btnFetchPre.textContent = "🔄 جلب"; }

}

export async function loadTodayMeals() {

  const snap = await getDocs(query(measColl(), where('date', '==', state.date)));

  state.eatenToday = 0; state.caloriesEatenToday = 0;

  const allDocs = snap.docs.map(d => ({ id: d.id, ...d.data() }));

  const validDocs = allDocs.filter(m => m.carbs > 0 || m.totalDose > 0);

  state.allDocs = allDocs;

  state.validDocs = validDocs;

  if (validDocs.length === 0) {

    els.dailyMealsBody.innerHTML = `<tr><td colspan="8" class="muted u539b047e">لا توجد وجبات أو قياسات مسجلة في هذا اليوم</td></tr>`;

  } else {

    validDocs.sort((a, b) => (toDateObj(a.when) || 0) - (toDateObj(b.when) || 0));

    els.dailyMealsBody.innerHTML = validDocs.map(m => {

      state.eatenToday += Number(m.carbs || 0); state.caloriesEatenToday += Number(m.calories || 0);

      // البحث عن قياس ما بعد الوجبة المتطابق

      const postSlotKey = PRE_TO_POST_SLOT[m.slotKey] || 'OTHER';

      const expectedTime = addHoursToTimeStr(m.time || '12:00', 2);

      const mDateObj = toDateObj(m.when);

      // نبحث أولاً عن وثيقة بنفس slotKey ما بعد الوجبة

      let postDoc = allDocs.find(d => d.id !== m.id && d.slotKey === postSlotKey);

      if (!postDoc && mDateObj) {

        // أو نبحث عن وثيقة تم قياسها بين 75 دقيقة و 210 دقيقة بعد الوجبة

        const mEpoch = mDateObj.getTime();

        postDoc = allDocs.find(d => {

          if (d.id === m.id) return false;

          const dEpoch = (toDateObj(d.when) || 0).getTime();

          const diffMins = (dEpoch - mEpoch) / 60000;

          return diffMins >= 75 && diffMins <= 210;

        });

      }

      let outcomeHTML = '';

      if (postDoc && postDoc.value !== undefined && postDoc.value !== null && postDoc.value !== '') {

        const postVal = Number(postDoc.value);

        const postUnit = postDoc.unit || state.therapy.unit;

        const postNorm = ((g) => g === null ? NaN : convert(g, 'mg/dL', state.therapy.unit))(glucoseMgdl(postDoc, state.therapy.unit));

        const preVal = (m.value !== undefined && m.value !== null && m.value !== '') ? Number(m.value) : null;

        const preNorm = preVal !== null ? ((g) => g === null ? NaN : convert(g, 'mg/dL', state.therapy.unit))(glucoseMgdl(m, state.therapy.unit)) : null;

        let diffStr = '';

        let diffVal = null;

        if (preNorm !== null) {

          diffVal = round(postNorm - preNorm, 1);

          diffStr = diffVal > 0 ? `+${diffVal}` : `${diffVal}`;

        }

        const L = state.therapy.limits;

        if (postNorm < L.low) {

          outcomeHTML = `

            <div class="badge-outcome danger">

              <span>🚨 هبوط: ${postVal} ${postUnit}</span>

              <small>${diffStr ? `فارق (${diffStr} ${state.therapy.unit}) • ` : ''}جرعة زائدة أو نشاط كبير</small>

            </div>`;

        } else if (postNorm > L.high || (diffVal !== null && diffVal > (state.therapy.unit === 'mmol/L' ? 4 : 70))) {

          outcomeHTML = `

            <div class="badge-outcome warn">

              <span>⚠️ ارتفاع: ${postVal} ${postUnit}</span>

              <small>${diffStr ? `فارق (${diffStr} ${state.therapy.unit}) • ` : ''}راجع معامل الكارب CR</small>

            </div>`;

        } else {

          outcomeHTML = `

            <div class="badge-outcome success">

              <span>🎯 في الهدف: ${postVal} ${postUnit}</span>

              <small>${diffStr ? `فارق (${diffStr} ${state.therapy.unit}) • ` : ''}جرعة ووجبة ممتازة</small>

            </div>`;

        }

      } else {

        // لا يوجد قياس بعد الوجبة مسجل حتى الآن

        const now = new Date();

        const isToday = state.date === localDateStr(now);

        let isDue = false;

        if (isToday && m.time) {

          const [mh, mm] = m.time.split(':').map(Number);

          const mealT = new Date(); mealT.setHours(mh, mm, 0, 0);

          const elapsedMins = (now - mealT) / 60000;

          if (elapsedMins >= 110) isDue = true;

        }

        const measUrl = `measurements.html?child=${encodeURIComponent(state.childId)}&slot=${encodeURIComponent(postSlotKey)}&date=${encodeURIComponent(state.date)}&time=${encodeURIComponent(expectedTime)}`;

        if (isDue) {

          outcomeHTML = `

            <div class="u535415fe">

              <span class="ub9530786">⏰ حان موعد القياس!</span>

              <a href="${measUrl}" class="btn-measure-pill alert-pulse">🩸 سجّل القياس الآن</a>

            </div>`;

        } else if (isToday) {

          outcomeHTML = `

            <div class="u535415fe">

              <span class="ud08c624e">⏳ موعد القياس: ${expectedTime}</span>

              <a href="${measUrl}" class="btn-measure-pill">📊 تسجيل القياس</a>

            </div>`;

        } else {

          outcomeHTML = `<span class="muted tiny">— لم يُسجل</span>`;

        }

      }

      return `

        <tr>

          <td><b>${getSlotLabel(m.slotKey)}</b><br><span class="muted tiny">🕒 ${esc(m.time || '—')}</span>${m.createdBy && m.createdByName && m.createdBy !== auth.currentUser?.uid ? `<br><span class="muted tiny">👤 ${esc(m.createdByName)}</span>` : ''}</td>

          <td>${esc(m.carbs || 0)}g</td>

          <td>${Number(m.calories || 0).toFixed(0)} kcal</td>

          <td>${esc(m.carbDose || 0)}U</td>

          <td>${esc(m.correctionDose || 0)}U</td>

          <td><strong class="ufd87ab19">${esc(m.totalDose || m.totalInsulin || 0)}U</strong></td>

          <td>${outcomeHTML}</td>

          <td>

            <button class="btn ghost sm u75f0fd0c" data-act="edit" data-slot="${esc(m.slotKey)}">✏️ تعديل</button>

            <button class="btn danger sm u75f0fd0c" data-act="del" data-id="${esc(m.id)}">🗑️</button>

          </td>

        </tr>`;

    }).join('');

  }

  updateDietProgress();

}

// حذف الوجبة والجرعة فقط، ويُبقي قراءة السكر لو كانت مسجلة في نفس الوثيقة

export async function deleteMeal(docId) {

  try {

    showLoader(true);

    const ref = doc(measColl(), docId);

    const snap = await getDoc(ref);

    if (!snap.exists()) return;

    const d = snap.data();

    const hasBg = d.value !== undefined && d.value !== null && d.value !== '';

    const earlier = Number(d.earlierCorrectionDose) || 0;

    if (!confirm(hasBg ? "سيتم حذف الوجبة والجرعة فقط، وتبقى قراءة السكر في السجل. متابعة؟" : "هل أنت متأكد من حذف هذه الوجبة نهائياً؟")) return;

    if (hasBg || earlier > 0) {

      await updateDoc(ref, {

        carbs: deleteField(), calories: deleteField(), protein: deleteField(), fat: deleteField(), fiber: deleteField(), avgGI: deleteField(),

        carbDose: deleteField(), totalDose: deleteField(), suggestedDose: deleteField(), doseOverridden: deleteField(),

        iobUsed: deleteField(), cfUsed: deleteField(), crUsed: deleteField(), targetUsed: deleteField(), netCarbRule: deleteField(),

        mealItemsRef: deleteField(), earlierCorrectionDose: deleteField(), mealSaved: deleteField(),

        correctionDose: earlier > 0 ? earlier : deleteField()

      });

    } else {

      await deleteDoc(ref);

    }

    alert("تم الحذف 🗑️");

    await loadTodayMeals(); await loadIOB(); autoFetchPreMeasurement();

  } catch (error) { console.error(error); alert("حدث خطأ أثناء الحذف."); }

  finally { showLoader(false); }

}
