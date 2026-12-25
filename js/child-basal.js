// js/child-basal.js
// متابعة الأنسولين القاعدي اليومي (Basal Tracker)
// نُقل حرفيًا من js/child.js (القسم المقابل) بلا تغيير في المنطق.
// الفرق الوحيد: ما كان يعتمد على متغيرات child.js (childId, setText, ...) يصله الآن من setupChildBasal
import { db } from './firebase-config.js';
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { getProtocol } from './child-protocol.js';

const $ = id => document.getElementById(id);
let deps;
export function setupChildBasal(d) { deps = d; }

// ---------------- متابعة الأنسولين القاعدي اليومي (Basal Tracker) ----------------
export async function initBasalTracker(uid, child) {
  const basalCard = $('basalCard');
  if (!basalCard) return;

  const proto = getProtocol(child);
  const basalName = proto.insulin.basal || 'الأنسولين القاعدي';
  const basalDose = proto.insulin.basalDose;
  const basalTime = child.basalTime || child.insulin?.basalTime || 'مساءً';

  deps.setText($('basalTypeName'), basalName);
  deps.setText($('basalDoseRec'), basalDose ? `${basalDose} وحدة` : 'حسب الوصفة');
  deps.setText($('basalTimeRec'), basalTime || 'مساءً');

  const today = deps.todayStr();
  const cacheKey = `basal_${deps.childId}_${today}`;
  let loggedData = null;

  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (parsed.taken && parsed.date === today) loggedData = parsed;
    }
  } catch(e){}

  if (!loggedData) {
    try {
      const snap = await getDoc(doc(db, `parents/${uid}/children/${deps.childId}/basalLogs/${today}`));
      if (snap.exists() && snap.data().taken) {
        loggedData = snap.data();
        localStorage.setItem(cacheKey, JSON.stringify(loggedData));
      }
    } catch(e) {
      console.warn('Could not read basal log:', e);
    }
  }

  function renderBasalState(data) {
    const badge = $('basalStatusBadge');
    const btnConfirm = $('btnConfirmBasal');
    const loggedInfo = $('basalLoggedInfo');
    const loggedText = $('basalLoggedText');
    const form = $('basalConfirmForm');

    if (data && data.taken) {
      if (badge) {
        badge.className = 'basal-status-badge done';
        badge.textContent = '✅ تم أخذ جرعة اليوم';
      }
      if (btnConfirm) btnConfirm.classList.add('hidden');
      if (loggedInfo) loggedInfo.classList.remove('hidden');
      if (loggedText) loggedText.textContent = `✅ تم التسجيل: ${data.dose} وحدة (${data.time || '—'})`;
      if (form) form.classList.add('hidden');
    } else {
      if (badge) {
        badge.className = 'basal-status-badge pending';
        badge.textContent = '⏳ لم تُسجّل جرعة اليوم بعد';
      }
      if (btnConfirm) btnConfirm.classList.remove('hidden');
      if (loggedInfo) loggedInfo.classList.add('hidden');
      if (form) form.classList.add('hidden');
    }
  }

  renderBasalState(loggedData);

  // ---- اختيار تاريخ الجرعة (يدعم تسجيل جرعة يوم سابق) ----
  const dateInput = $('basalDateInput');
  const dateWarn = $('basalDateWarn');
  const saveBtn = $('btnSaveBasalDose');
  const logRef = (d) => doc(db, `parents/${uid}/children/${deps.childId}/basalLogs/${d}`);
  const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && d <= deps.todayStr();
  const describe = (x) => `${x.dose} وحدة (${x.time || '—'})`;

  async function refreshSelectedDate() {
    const d = dateInput?.value || '';
    if (dateWarn) { dateWarn.className = 'basal-date-warn hidden'; dateWarn.textContent = ''; }
    if (saveBtn) saveBtn.textContent = !d ? 'اختر التاريخ أولا' : (d === deps.todayStr() ? 'حفظ وتأكيد ✓' : `حفظ جرعة يوم ${d} ✓`);
    if (!validDate(d)) return;
    try {
      const s = await getDoc(logRef(d));
      if ((dateInput?.value || '') !== d || !dateWarn) return;
      if (s.exists() && s.data().taken) {
        dateWarn.textContent = `⚠️ فيه جرعة مسجلة بالفعل ليوم ${d}: ${describe(s.data())}. الحفظ هيستبدلها بعد التأكيد.`;
        dateWarn.style.color = '#b45309';
      } else {
        dateWarn.textContent = `لا توجد جرعة مسجلة ليوم ${d}.`;
        dateWarn.style.color = '#475569';
      }
      dateWarn.className = 'basal-date-warn';
    } catch (e) {
      console.warn('basal date check failed', e);
    }
  }

  function openBasalForm(mode) {
    const form = $('basalConfirmForm');
    if (!form) return;
    form.classList.remove('hidden');
    if (dateInput) {
      dateInput.max = deps.todayStr();
      dateInput.value = mode === 'today' ? deps.todayStr() : '';
    }
    if ($('basalTimeInput')) {
      const now = new Date();
      const cfgM = /^(\d{1,2}):(\d{2})$/.exec(String(child.basalTime || child.insulin?.basalTime || '').trim());
      const cfgTime = cfgM ? `${deps.pad(+cfgM[1])}:${cfgM[2]}` : '';
      // الوقت المبدئي من الإعدادات (قابل للتعديل)، وإن لم يكن مسجلاً: الوقت الحالي لليوم وفارغ ليوم آخر
      $('basalTimeInput').value = cfgTime || (mode === 'today' ? `${deps.pad(now.getHours())}:${deps.pad(now.getMinutes())}` : '');
    }
    if ($('basalDoseInput')) $('basalDoseInput').value = (basalDose ?? '');
    refreshSelectedDate();
    (mode === 'today' ? $('basalDoseInput') : dateInput)?.focus();
  }

  dateInput?.addEventListener('change', () => {
    const t = $('basalTimeInput');
    if (t) {
      if (dateInput.value === deps.todayStr()) {
        const now = new Date();
        t.value = `${deps.pad(now.getHours())}:${deps.pad(now.getMinutes())}`;
      } else {
        t.value = '';
      }
    }
    refreshSelectedDate();
  });

  // زر فتح النموذج
  $('btnConfirmBasal')?.addEventListener('click', () => {
    const form = $('basalConfirmForm');
    if (form && !form.classList.contains('hidden')) { form.classList.add('hidden'); return; }
    openBasalForm('today');
  });
  $('btnBasalOtherDay')?.addEventListener('click', () => openBasalForm('other'));

  // زر إلغاء النموذج
  $('btnCancelBasalDose')?.addEventListener('click', () => {
    $('basalConfirmForm')?.classList.add('hidden');
  });

  // زر حفظ وتأكيد الجرعة
  $('btnSaveBasalDose')?.addEventListener('click', async () => {
    if (dateInput && !dateInput.value) {
      alert('اختر تاريخ الجرعة ثم الوقت قبل الحفظ.');
      return;
    }
    const selDate = dateInput?.value || deps.todayStr();
    const isToday = selDate === deps.todayStr();
    const doseVal = parseFloat($('basalDoseInput')?.value);
    const timeVal = $('basalTimeInput')?.value || (isToday ? `${deps.pad(new Date().getHours())}:${deps.pad(new Date().getMinutes())}` : '');
    if (!validDate(selDate)) {
      alert('اختر تاريخ صحيح (اليوم أو يوم سابق).');
      return;
    }
    if (!isToday && !$('basalTimeInput')?.value) {
      alert('اختر وقت أخذ الجرعة قبل الحفظ.');
      return;
    }
    if (!doseVal || doseVal <= 0) {
      alert('يرجى إدخال عدد وحدات الجرعة بشكل صحيح');
      return;
    }

    deps.loader(true);
    try {
      const existing = await getDoc(logRef(selDate));
      if (existing.exists() && existing.data().taken) {
        deps.loader(false);
        if (!confirm(`فيه جرعة مسجلة بالفعل ليوم ${selDate}: ${describe(existing.data())}.\nهل تريد استبدالها بـ ${doseVal} وحدة؟`)) return;
        deps.loader(true);
      }
      const payload = {
        taken: true,
        date: selDate,
        dose: doseVal,
        time: timeVal,
        insulin: basalName,
        recordedAt: serverTimestamp()
      };
      await setDoc(logRef(selDate), payload, { merge: true });
      if (isToday) {
        localStorage.setItem(cacheKey, JSON.stringify(payload));
        loggedData = payload;
        renderBasalState(loggedData);
      } else {
        $('basalConfirmForm')?.classList.add('hidden');
        alert(`تم حفظ جرعة يوم ${selDate}: ${doseVal} وحدة${timeVal ? ' (' + timeVal + ')' : ''}.`);
      }
    } catch(err) {
      console.error(err);
      alert('تعذر حفظ جرعة القاعدي، يرجى المحاولة مرة أخرى.');
    } finally {
      deps.loader(false);
    }
  });

  // زر التراجع
  $('btnUndoBasal')?.addEventListener('click', async () => {
    if (!confirm('هل أنت متأكد من إلغاء تأكيد جرعة القاعدي لليوم؟')) return;
    deps.loader(true);
    try {
      await setDoc(doc(db, `parents/${uid}/children/${deps.childId}/basalLogs/${today}`), { taken: false }, { merge: true });
      localStorage.removeItem(cacheKey);
      loggedData = null;
      renderBasalState(null);
    } catch(err) {
      console.error(err);
      alert('تعذر إلغاء التسجيل.');
    } finally {
      deps.loader(false);
    }
  });
}
