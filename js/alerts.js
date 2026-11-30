// js/alerts.js v1 - parent reminders (option c: no server, runs only while the app/page is open).
// Notification texts carry no glucose values, no dose, no child details. Opt-in per device, per child.
import { auth, db } from './firebase-config.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import { collection, doc, getDoc, getDocs, query, orderBy, limit } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";

const q = new URLSearchParams(location.search);
const childId = q.get('child') || q.get('childId');
const parentIdParam = q.get('parentId');
if (!childId) { /* not a child page */ } else {
  const TEXT = {
    late: 'تذكير من أسيل: مر وقت من آخر قياس مسجل. سجّل القياس لما تقيسه. للطوارئ 112.',
    out: 'تنبيه من أسيل: في قراءة جديدة خارج المدى. افتح المنصة للتفاصيل. للطوارئ 112.',
    review: 'تذكير من أسيل: موعد مراجعة إعدادات الجرعات مع الدكتور قرب. ما تغيّرش أي إعداد من غير الدكتور. للطوارئ 112.'
  };
  const LATE_MS = 4 * 3600e3, CAP_MS = 2 * 3600e3, OUT_FRESH_MS = 3600e3;
  const CK = 'aseelAlerts:' + childId, SK = 'aseelAlertsState:' + childId;
  const load = (k, d) => { try { return Object.assign({}, d, JSON.parse(localStorage.getItem(k) || '{}')); } catch (e) { return Object.assign({}, d); } };
  const cfgDef = { on: false, late: true, out: true, review: true, quietFrom: '23:00', quietTo: '07:00' };
  const cfg = () => load(CK, cfgDef);
  const saveCfg = c => localStorage.setItem(CK, JSON.stringify(c));
  const st = () => load(SK, { late: 0, out: 0, outId: '', review: {} });
  const saveSt = s => localStorage.setItem(SK, JSON.stringify(s));

  function kw(now) { // Kuwait wall clock
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuwait', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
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
    // 3) dose-settings review date: day before and on the day, from 10:00 Kuwait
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
    const render = () => {
      const c = cfg();
      const supported = typeof Notification !== 'undefined';
      const perm = supported ? Notification.permission : 'unsupported';
      const row = (id, label, checked) => `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="${id}" ${checked ? 'checked' : ''}> ${label}</label>`;
      panel.innerHTML = `<b>🔔 تذكيرات أسيل</b>
<div style="font-size:12px;color:#475569">تذكيرات للمتابعة فقط، مش جهاز إنذار. إنذار الهبوط والارتفاع الحقيقي على الحساس. للطوارئ 112، والمنصة لا تغني عن الطبيب.</div>
<div style="font-size:12px;color:#475569;margin:6px 0">بتشتغل طالما أسيل مفتوحة على الجهاز. لو قفلتها تماماً مش هتوصل تنبيهات. على الآيفون لازم تكون مثبتة على الشاشة الرئيسية.</div>
${!supported ? '<div style="color:#b91c1c">المتصفح ده لا يدعم الإشعارات.</div>' : perm === 'denied' ? '<div style="color:#b91c1c">الإشعارات محظورة من إعدادات المتصفح.</div>' : ''}
${row('alOn', 'تفعيل التذكيرات على هذا الجهاز', c.on && perm === 'granted')}
${row('alLate', 'قياس متأخر (4 ساعات)', c.late)}
${row('alOut', 'قراءة خارج المدى (بعد تسجيلها)', c.out)}
${row('alRev', 'موعد مراجعة إعدادات الجرعات', c.review)}
<div style="margin-top:6px">ساعات الهدوء: من <input type="time" id="alQf" value="${c.quietFrom}"> إلى <input type="time" id="alQt" value="${c.quietTo}"></div>
<div style="font-size:12px;color:#475569">لا تظهر أرقام السكر أو الجرعات في نص التنبيه. بحد أقصى تنبيه من كل نوع كل ساعتين.</div>`;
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
      [['alLate', 'late'], ['alOut', 'out'], ['alRev', 'review']].forEach(([id, key]) => { $(id).onchange = e => { const n = cfg(); n[key] = e.target.checked; saveCfg(n); }; });
      [['alQf', 'quietFrom'], ['alQt', 'quietTo']].forEach(([id, key]) => { $(id).onchange = e => { const n = cfg(); if (e.target.value) n[key] = e.target.value; saveCfg(n); }; });
    };
    btn.onclick = () => { if (panel.style.display === 'none') { render(); panel.style.display = 'block'; } else panel.style.display = 'none'; };
  }

  onAuthStateChanged(auth, user => {
    if (!user) return;
    // only the parent who owns this child's family (doctors/admins viewing other families get nothing)
    const pid = parentIdParam || localStorage.getItem('selectedParentId') || user.uid;
    if (pid !== user.uid) return;
    parentId = pid;
    const start = () => { ui(); setTimeout(tick, 4000); setInterval(tick, 60e3); };
    if (document.body) start(); else addEventListener('DOMContentLoaded', start);
  });
  window.__aseelAlerts = { tick, TEXT };
}
