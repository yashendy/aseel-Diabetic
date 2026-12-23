// js/alerts.js v3 - reminders. In-page reminders run only while the page is open; the optional
// server push (js/push.js, FCM) also reaches a closed app. Reminders only, never an alarm device.
// Notification texts carry no glucose values, no dose, no child details. Opt-in per device, per child.
import { auth, db } from './firebase-config.js';
import { support as pushSupport, isEnabled as pushIsOn, enable as pushEnable, disable as pushOff, syncPrefs as pushSync } from './push.js';
import { careRole } from './caregiver.js';
import { cleanHHMM } from './push-core.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import { collection, doc, getDoc, getDocs, query, orderBy, limit } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";

const q = new URLSearchParams(location.search);
const childId = q.get('child') || q.get('childId');
const parentIdParam = q.get('parentId');
if (!childId) { /* not a child page */ } else {
  const TEXT = {
    late: 'تذكير من أسيل: مر وقت من آخر قياس مسجل. سجّل القياس لما تقيسه. للطوارئ 112.',
    out: 'تنبيه من أسيل: في قراءة جديدة خارج المدى. افتح المنصة للتفاصيل. للطوارئ 112.',
    meal: 'تذكير من أسيل: موعد الوجبة قرب. راجع خطة الأنسولين حسب تعليمات الدكتور. للطوارئ 112.',
    review: 'تذكير من أسيل: موعد مراجعة إعدادات الجرعات مع الدكتور قرب. ما تغيّرش أي إعداد من غير الدكتور. للطوارئ 112.'
  };
  const LATE_MS = 4 * 3600e3, CAP_MS = 2 * 3600e3, OUT_FRESH_MS = 3600e3;
  const CK = 'aseelAlerts:' + childId, SK = 'aseelAlertsState:' + childId;
  const load = (k, d) => { try { return Object.assign({}, d, JSON.parse(localStorage.getItem(k) || '{}')); } catch (e) { return Object.assign({}, d); } };
  const MEALS = [['breakfast', 'الفطار'], ['lunch', 'الغدا'], ['dinner', 'العشا'], ['snack', 'سناك']];
  const cfgDef = { on: false, late: true, out: true, review: true, meal: false, mealBefore: 15, meals: { breakfast: '', lunch: '', dinner: '', snack: '' }, quietFrom: '23:00', quietTo: '07:00' };
  const cfg = () => load(CK, cfgDef);
  const saveCfg = c => localStorage.setItem(CK, JSON.stringify(c));
  // تفضيلات إشعارات الخادم: لكل جهاز (الرمز لكل مستخدم لا لكل طفل)
  const PK = 'aseelPushPrefs';
  const pushDef = { out: true, review: true, basal: true, quietFrom: '', quietTo: '' };
  const pushPrefs = () => load(PK, pushDef);
  const savePushPrefs = c => localStorage.setItem(PK, JSON.stringify(c));
  let pushOnly = false; // مقدم رعاية: إشعارات الخادم فقط، بدون تذكيرات الصفحة
  const st = () => load(SK, { late: 0, out: 0, outId: '', review: {}, meal: 0, mealDone: {} });
  const saveSt = s => localStorage.setItem(SK, JSON.stringify(s));

  // Wall clock in the device's own time zone; Asia/Kuwait only if the device does not report a valid one.
  const TZ = (() => { try { const z = Intl.DateTimeFormat().resolvedOptions().timeZone; if (z) { new Intl.DateTimeFormat('en-CA', { timeZone: z }); return z; } } catch (e) {} return 'Asia/Kuwait'; })();
  function kw(now) {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
    const g = t => p.find(x => x.type === t).value;
    return { date: `${g('year')}-${g('month')}-${g('day')}`, min: Number(g('hour')) * 60 + Number(g('minute')) };
  }
  const toMin = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  function isQuiet(c, min) {
    const a = toMin(c.quietFrom), b = toMin(c.quietTo);
    if (a === null || b === null || a === b) return false;
    return a < b ? (min >= a && min < b) : (min >= a || min < b);
  }
  function addDays(dateStr, n) { const d = new Date(dateStr + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  const whenMs = m => { const w = m.when; if (!w) return 0; if (w.toMillis) return w.toMillis(); const d = new Date(w); return isNaN(d) ? 0 : d.getTime(); };

  async function notify(type) {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
    const opts = { body: TEXT[type], tag: 'aseel-' + type, lang: 'ar', dir: 'rtl', icon: undefined };
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg && reg.showNotification) { await reg.showNotification('أسيل', opts); return true; }
    } catch (e) {}
    try { new Notification('أسيل', opts); return true; } catch (e) { return false; }
  }

  let parentId = null, childCache = { at: 0, review: '' };
  async function tick(nowDate) {
    const now = nowDate || new Date();
    const c = cfg();
    if (!c.on || !parentId) return [];
    const fired = [];
    const k = kw(now), quiet = isQuiet(c, k.min), s = st();
    let latest = [];
    try {
      const snap = await getDocs(query(collection(db, 'parents', parentId, 'children', childId, 'measurements'), orderBy('when', 'desc'), limit(8)));
      latest = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(m => !m.doseOnly && m.value != null);
    } catch (e) { return fired; }
    const nowMs = now.getTime();
    const last = latest[0];
    // 1) late measurement
    if (c.late && last && !quiet && (nowMs - whenMs(last)) >= LATE_MS && (nowMs - s.late) >= CAP_MS) {
      if (await notify('late')) { s.late = nowMs; fired.push('late'); }
    }
    // 2) out of range (newest recorded reading, only if fresh; skipped in quiet hours, not deferred)
    if (c.out && last && !quiet && last.id !== s.outId && last.state && last.state !== 'في النطاق'
        && (nowMs - whenMs(last)) <= OUT_FRESH_MS && (nowMs - s.out) >= CAP_MS) {
      if (await notify('out')) { s.out = nowMs; s.outId = last.id; fired.push('out'); }
    }
    // 3) dose-settings review date: day before and on the day, from 10:00 local time
    if (c.review && !quiet && k.min >= 600) {
      if (nowMs - childCache.at > 5 * 60e3 || nowDate) {
        try { const cs = await getDoc(doc(db, 'parents', parentId, 'children', childId)); childCache = { at: nowMs, review: (cs.data() || {}).settingsReviewDate || '' }; } catch (e) {}
      }
      const rd = childCache.review;
      if (/^\d{4}-\d{2}-\d{2}$/.test(rd)) {
        const kind = k.date === rd ? 'day' : (k.date === addDays(rd, -1) ? 'before' : '');
        const key = rd + ':' + kind;
        if (kind && !(s.review || {})[key] && (nowMs - (s.reviewLast || 0)) >= CAP_MS) {
          if (await notify('review')) { s.review = Object.assign({}, s.review, { [key]: nowMs }); s.reviewLast = nowMs; fired.push('review'); }
        }
      }
    }
    // 4) pre-meal reminder (reminder only: no dose, nothing logged). Meal times are set on this device.
    if (c.meal && !quiet && (nowMs - (s.meal || 0)) >= CAP_MS) {
      const before = Math.min(120, Math.max(1, Number(c.mealBefore) || 15));
      for (const [key] of MEALS) {
        const mm = toMin((c.meals || {})[key]);
        const dk = k.date + ':' + key;
        if (mm === null || (s.mealDone || {})[dk]) continue;
        if (k.min >= mm - before && k.min < mm) {
          if (await notify('meal')) {
            const keep = {}; Object.keys(s.mealDone || {}).filter(x => x.slice(0, 10) === k.date).forEach(x => keep[x] = 1);
            keep[dk] = 1; s.mealDone = keep; s.meal = nowMs; fired.push('meal');
          }
          break;
        }
      }
    }
    if (fired.length) saveSt(s);
    return fired;
  }

  function ui() {
    const old = document.getElementById('aseelAlertsBtn'); if (old) return;
    const btn = document.createElement('button');
    btn.id = 'aseelAlertsBtn'; btn.textContent = '🔔'; btn.setAttribute('aria-label', 'التنبيهات');
    btn.className = 'no-print';
    btn.style.cssText = 'position:fixed;bottom:70px;right:14px;z-index:99997;width:44px;height:44px;border-radius:50%;border:1px solid #cbd5e1;background:#fff;box-shadow:0 4px 14px rgba(0,0,0,.15);font-size:20px;cursor:pointer';
    const panel = document.createElement('div');
    panel.id = 'aseelAlertsPanel'; panel.setAttribute('dir', 'rtl');
    panel.style.cssText = 'display:none;position:fixed;bottom:122px;right:14px;z-index:99997;width:min(320px,calc(100vw - 28px));background:#fff;color:#0f172a;border:1px solid #cbd5e1;border-radius:14px;box-shadow:0 8px 28px rgba(0,0,0,.2);padding:14px;font:14px Segoe UI,Tahoma,Arial;line-height:1.7';
    document.body.appendChild(panel); document.body.appendChild(btn);
    const msg = t => { const m = panel.querySelector('#alPushMsg'); if (m) m.textContent = t || ''; };
    function bindPush() {
      const $ = id => panel.querySelector('#' + id);
      const save = (k, v) => { const n = pushPrefs(); n[k] = v; savePushPrefs(n); if (pushIsOn()) pushSync(n); };
      $('alPush').onchange = async e => {
        if (e.target.checked) {
          msg('جاري التفعيل...');
          const r = await pushEnable(pushPrefs());
          if (!r.ok) { e.target.checked = false; msg(r.why); } else msg('تم التفعيل على هذا الجهاز.');
        } else { await pushOff(); msg('تم الإيقاف على هذا الجهاز.'); }
      };
      $('alPOut').onchange = e => save('out', e.target.checked);
      $('alPRev').onchange = e => save('review', e.target.checked);
      $('alPBasal').onchange = e => save('basal', e.target.checked);
      $('alPQf').onchange = e => save('quietFrom', cleanHHMM(e.target.value));
      $('alPQt').onchange = e => save('quietTo', cleanHHMM(e.target.value));
    }
    const render = () => {
      const c = cfg();
      const supported = typeof Notification !== 'undefined';
      const perm = supported ? Notification.permission : 'unsupported';
      const row = (id, label, checked) => `<label class="ufaaa794c"><input type="checkbox" id="${id}" ${checked ? 'checked' : ''}> ${label}</label>`;
      const pp = pushPrefs(), pOn = pushIsOn(), ps = pushSupport();
      const pushHtml = `<div class="u5df53e93"><b>إشعارات حتى لو أسيل مقفولة</b></div>
<div class="u561e8018">بتوصلك تذكيرات من الخادم على الجهاز ده. مش جهاز إنذار، والإنذار الحقيقي على الحساس. الدكتور مش بيستلم إشعارات.</div>
${ps.ok || pOn ? '' : '<div class="u53875d1b">' + ps.why + '</div>'}
${row('alPush', 'تفعيل على هذا الجهاز', pOn)}
${row('alPOut', 'قراءة خارج المدى (بعد تسجيلها)', pp.out)}
${row('alPRev', 'مواعيد المراجعة والزيارة والتحاليل', pp.review)}
${row('alPBasal', 'تذكير جرعة الإنسولين طويل المفعول', pp.basal !== false)}
<div class="u9e3c4ccb">ساعات هدوء للإشعارات: من <input type="time" id="alPQf" value="${cleanHHMM(pp.quietFrom)}"> إلى <input type="time" id="alPQt" value="${cleanHHMM(pp.quietTo)}"></div>
<div id="alPushMsg" class="u53875d1b"></div>`;
      if (pushOnly) { panel.innerHTML = `<b>🔔 إشعارات أسيل</b>` + pushHtml; bindPush(); return; }
      panel.innerHTML = `<b>🔔 تذكيرات أسيل</b>
<div class="u561e8018">تذكيرات للمتابعة فقط، مش جهاز إنذار. إنذار الهبوط والارتفاع الحقيقي على الحساس. للطوارئ 112، والمنصة لا تغني عن الطبيب.</div>
<div class="u5df53e93">بتشتغل طالما أسيل مفتوحة على الجهاز. لو قفلتها تماماً مش هتوصل تنبيهات. على الآيفون لازم تكون مثبتة على الشاشة الرئيسية.</div>
${!supported ? '<div class="u53875d1b">المتصفح ده لا يدعم الإشعارات.</div>' : perm === 'denied' ? '<div class="u53875d1b">الإشعارات محظورة من إعدادات المتصفح.</div>' : ''}
${row('alOn', 'تفعيل التذكيرات على هذا الجهاز', c.on && perm === 'granted')}
${row('alLate', 'قياس متأخر (4 ساعات)', c.late)}
${row('alOut', 'قراءة خارج المدى (بعد تسجيلها)', c.out)}
${row('alRev', 'موعد مراجعة إعدادات الجرعات', c.review)}
${row('alMeal', 'تذكير قبل الوجبة (اختياري)', c.meal)}
<div id="alMealBox" style="font-size:13px;margin:2px 0 4px;${c.meal ? '' : 'opacity:.5'}">قبل الموعد بـ <input type="number" id="alMb" min="1" max="120" value="${c.mealBefore}" class="u8dbc4f19"> دقيقة<br>${MEALS.map(([k, n]) => `${n}: <input type="time" data-meal="${k}" value="${(c.meals || {})[k] || ''}">`).join(' ')}<div class="uc1e05aec">اترك الموعد فاضي لو مش عايز تذكير للوجبة دي. تذكير بس، من غير أي جرعة.</div></div>
<div class="u9e3c4ccb">ساعات الهدوء: من <input type="time" id="alQf" value="${c.quietFrom}"> إلى <input type="time" id="alQt" value="${c.quietTo}"></div>
<div class="u561e8018">لا تظهر أرقام السكر أو الجرعات في نص التنبيه. بحد أقصى تنبيه من كل نوع كل ساعتين.</div>
${pushHtml}`;
      bindPush();
      const $ = id => panel.querySelector('#' + id);
      $('alOn').onchange = async e => {
        const n = cfg();
        if (e.target.checked) {
          if (!supported) { e.target.checked = false; return; }
          let p = Notification.permission;
          if (p === 'default') { try { p = await Notification.requestPermission(); } catch (x) { p = 'denied'; } }
          n.on = p === 'granted';
        } else n.on = false;
        saveCfg(n); render();
        if (n.on) { tick(); }
      };
      $('alMeal').onchange = e => { const n = cfg(); n.meal = e.target.checked; saveCfg(n); render(); };
      $('alMb').onchange = e => { const n = cfg(); n.mealBefore = Math.min(120, Math.max(1, Number(e.target.value) || 15)); saveCfg(n); };
      panel.querySelectorAll('[data-meal]').forEach(i => { i.onchange = e => { const n = cfg(); n.meals = Object.assign({}, n.meals, { [i.dataset.meal]: e.target.value || '' }); saveCfg(n); }; });
      [['alLate', 'late'], ['alOut', 'out'], ['alRev', 'review']].forEach(([id, key]) => { $(id).onchange = e => { const n = cfg(); n[key] = e.target.checked; saveCfg(n); }; });
      [['alQf', 'quietFrom'], ['alQt', 'quietTo']].forEach(([id, key]) => { $(id).onchange = e => { const n = cfg(); if (e.target.value) n[key] = e.target.value; saveCfg(n); }; });
    };
    btn.onclick = () => { if (panel.style.display === 'none') { render(); panel.style.display = 'block'; } else panel.style.display = 'none'; };
  }

  onAuthStateChanged(auth, user => {
    if (!user) return;
    // only the parent who owns this child's family (doctors/admins viewing other families get nothing)
    const pid = parentIdParam || localStorage.getItem('selectedParentId') || user.uid;
    if (pid !== user.uid) {
      // مقدم رعاية (viewer/logger): إشعارات الخادم فقط. الطبيب والأدمن لا يظهر لهما شيء.
      careRole(pid, childId).then(role => {
        if (!role) return;
        pushOnly = true;
        const go = () => ui();
        if (document.body) go(); else addEventListener('DOMContentLoaded', go);
      });
      return;
    }
    parentId = pid;
    const start = () => { ui(); setTimeout(tick, 4000); setInterval(tick, 60e3); };
    if (document.body) start(); else addEventListener('DOMContentLoaded', start);
  });
  window.__aseelAlerts = { tick, TEXT };
}
