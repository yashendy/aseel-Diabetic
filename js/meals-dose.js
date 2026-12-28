// js/meals-dose.js
// عرض نتيجة محرك الجرعات (حساب البولس وعرضه)
// نُقل حرفيًا من js/meals.js (القسم المقابل) بلا تغيير في المنطق.
// الفرق الوحيد: ما كان يعتمد على متغيرات meals.js (state, els, ...) يصله الآن من setupMealsDose(ctx) الذي يستدعيه meals.js قبل أي استخدام.
import { esc, round, calcBolus, roundToStep } from './dose-engine.js?v=2';
import { mealVerification } from './dose-gate.js?v=1';

let fmt, state, els;
export function setupMealsDose(ctx) { ({ fmt, state, els } = ctx); }

// ========================================================

// 7. عرض نتيجة محرك الجرعات

// ========================================================

export function calculateBolus() {

  const t = state.therapy; if (!t) return;

  // بوابة التوثيق: صنف غير موثّق في الوجبة = لا ملء تلقائي لخانة الجرعة
  const gate = mealVerification(state.mealItems);

  state.mealVerification = gate;

  if (gate.hasUnverified) renderDoseGate(gate); else hideDoseGate();

  if (state.manualDoseDirty) return;

  const bg = parseFloat(els.preBg?.value) || 0;

  const carbs = parseFloat(els.manualCarbs?.value) || 0;

  const iob = parseFloat(els.iobValue?.value) || 0;

  const trend = els.measureSource?.value === 'cgm' ? (Number(els.trendArrow?.value) || 0) : 0;

  const r = calcBolus({ therapy: t, slotKey: state.slot, bg, bgUnit: els.preBgUnit?.value, carbs, iob, trend, stats: state.mealStats });

  state.lastCalc = r; state.finalDoseVal = r.finalDose;

  if (els.doseCarbs) els.doseCarbs.value = r.blocked ? '' : fmt(r.carbDose);

  if (els.doseCorrection) {

    els.doseCorrection.value = r.blocked ? '' : fmt(Math.max(0, r.correction));

    els.doseCorrection.parentElement.style.display = (r.correction > 0) ? 'flex' : 'none';

  }

  if (els.doseFinalInput) {

    els.doseFinalInput.value = r.blocked ? '' : fmt(r.finalDose);

    const bad = r.isHypo || r.blocked || r.capped;

    els.doseFinalInput.style.borderColor = bad ? '#fca5a5' : '#86efac';

    els.doseFinalInput.style.color = bad ? 'var(--danger)' : 'var(--ok)';

  }

  if (els.hypoRescueArea) els.hypoRescueArea.style.display = r.isHypo ? 'block' : 'none';

  if (els.doseDetailsStr) {

    if (!r.blocked && !r.isHypo && (carbs > 0 || bg > 0)) {

      els.doseDetailsStr.style.display = 'block';

      els.doseDetailsStr.className = 'muted tiny';

      els.doseDetailsStr.textContent = `كارب ${fmt(r.carbDose)} + تصحيح ${fmt(r.correction)} − IOB ${fmt(r.iobUsed)} = ${fmt(r.rawDose)} → ${fmt(r.finalDose)}U (تقريب ${t.step}U)`;

    } else els.doseDetailsStr.style.display = 'none';

  }

  if (els.smartAlerts) {

    let html = '';

    if (r.blocked) html += `<strong>⛔ لا يمكن حساب الجرعة:</strong> ${esc(r.blocked)}<br>`;

    r.alerts.forEach(a => { html += a.text + '<br>'; });

    // حساب مكافئ الدهون والبروتين (FPU) والتأثير المتأخر

    const fat = state.mealStats.fat || 0;

    const pro = state.mealStats.pro || 0;

    const fpu = ((fat * 9) + (pro * 4)) / 100;

    if (fpu >= 1.5 || fat >= 20 || pro >= 30) {

      html += `<div class="uada0830d">🧀🥩 <b>تنبيه وجبة غنية بالدهون والبروتين (${round(fat, 1)}g دهون، ${round(pro, 1)}g بروتين ≈ ${round(fpu, 1)} FPU):</b> الدهون والبروتين تؤخر إفراغ المعدة وقد تؤدي لارتفاع متأخر في السكر بعد 3 إلى 5 ساعات. انتبه لقياس السكر بعد ساعتين وبعد 4 ساعات واستشر الطبيب بشأن جرعة ممتدة.</div>`;

    }

    if (state.mealStats.avgGI >= 70) {

      html += `<div class="u7edac6e4">⚡ <b>مؤشر جلايسيمي مرتفع (GI = ${state.mealStats.avgGI}):</b> الكربوهيدرات سريعة الامتصاص، يُفضل حقن الأنسولين قبل تناول الوجبة بـ 15-20 دقيقة للحد من قفزة السكر الحادة.</div>`;

    } else if (state.mealStats.avgGI > 0 && state.mealStats.avgGI <= 55) {

      html += `<div class="uf4d3ed2b">🥗 <b>مؤشر جلايسيمي منخفض (GI = ${state.mealStats.avgGI}):</b> الوجبة غنية بالألياف وسيكون ارتفاع السكر تدريجياً ومستقراً.</div>`;

    }

    els.smartAlerts.style.display = html ? 'block' : 'none';

    els.smartAlerts.innerHTML = html;

    // تفعيل أو إظهار خيار تجزئة الجرعة للوجبات الدسمة (Dual-Wave)

    const isHighFatPro = (fpu >= 1.5 || fat >= 20 || pro >= 30) && state.finalDoseVal > 0 && !r.blocked && !r.isHypo;

    if (els.splitBolusBox) {

      if (isHighFatPro || state.splitBolus.enabled) {

        els.splitBolusBox.classList.remove('hidden');

        updateSplitBolusCalculations();

      } else {

        els.splitBolusBox.classList.add('hidden');

      }

    }

  }

  if (gate.hasUnverified) {

    // لا نملأ الجرعة من قيم غير موثّقة: نمسح ما حسبته الحاسبة ونترك الخانة للمستخدم
    state.finalDoseVal = 0;

    if (els.doseCarbs) els.doseCarbs.value = '';

    if (els.doseCorrection) { els.doseCorrection.value = ''; els.doseCorrection.parentElement.style.display = 'none'; }

    if (els.doseFinalInput) { els.doseFinalInput.value = ''; els.doseFinalInput.style.borderColor = '#fca5a5'; els.doseFinalInput.style.color = 'var(--danger)'; }

    if (els.doseDetailsStr) els.doseDetailsStr.style.display = 'none';

    if (els.splitBolusBox) els.splitBolusBox.classList.add('hidden');

    if (els.splitDetailsArea) els.splitDetailsArea.classList.add('hidden');

  }

}

export function updateSplitBolusCalculations() {

  const total = Number(state.finalDoseVal) || 0;

  if (!state.splitBolus.enabled || total <= 0) {

    if (els.splitDetailsArea) els.splitDetailsArea.classList.add('hidden');

    return;

  }

  if (els.splitDetailsArea) els.splitDetailsArea.classList.remove('hidden');

  const ratio = state.splitBolus.ratio || 60;

  const nowRaw = total * (ratio / 100);

  const now = roundToStep(nowRaw, state.therapy?.step || 0.5);

  const later = roundToStep(Math.max(0, total - now), state.therapy?.step || 0.5);

  state.splitBolus.now = now;

  state.splitBolus.later = later;

  if (els.splitNowVal) els.splitNowVal.textContent = fmt(now);

  if (els.splitLaterVal) els.splitLaterVal.textContent = fmt(later);

}

export const resetManualDose = () => { state.manualDoseDirty = false; calculateBolus(); };

// ===== تنبيه بوابة التوثيق فوق خانة الجرعة =====

function renderDoseGate(gate) {

  const box = els.doseGateWarn; if (!box) return;

  box.textContent = '';

  const head = document.createElement('strong');

  head.textContent = '⚠️ لن تُملأ خانة الجرعة تلقائيًا: في الوجبة أصناف غير موثّقة';

  const why = document.createElement('div');

  why.textContent = 'القيم الغذائية لهذه الأصناف لم تُراجَع بعد، فوقفت الحاسبة الملء التلقائي للجرعة. راجع القيم مع ملصق العبوة أو الطبيب، أو أدخل الجرعة بنفسك بعد المراجعة.';

  const ul = document.createElement('ul');

  gate.unverified.forEach(n => { const li = document.createElement('li'); li.textContent = n; ul.appendChild(li); });

  box.append(head, why, ul);

  box.classList.remove('hidden');

}

function hideDoseGate() {

  const box = els.doseGateWarn; if (!box) return;

  box.classList.add('hidden');

  box.textContent = '';

}
