// js/ketones.js - ketone log (parent side). Data: parents/{pid}/children/{cid}/ketones/{id}
import { auth, db } from './firebase-config.js';
import { esc } from './ui-utils.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import { collection, doc, getDoc, getDocs, addDoc, query, orderBy, limit, serverTimestamp, Timestamp } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { classifyKetone, formatKetone, DANGER_SIGNS } from './ketone-ref.js';
import { getProtocol } from './child-protocol.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const childId = params.get('child') || localStorage.getItem('selectedChildId') || localStorage.getItem('lastChildId');
let parentId = null;
let glucoseUnit = 'mmol/L'; // وحدة سكر الطفل (تُحدَّث من ملفه)
const SICK = { illness: 'مرض أو حمى', vomiting: 'قيء أو إسهال', high_bg: 'ارتفاع جلوكوز', pump_issue: 'مشكلة في المضخة أو الإبرة', routine: 'فحص روتيني' };
const pad = n => String(n).padStart(2, '0');
const nowLocal = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };

$('danger').innerHTML = DANGER_SIGNS.map(s => `<li>${esc(s)}</li>`).join('');
$('when').value = nowLocal();
$('type').onchange = () => {
  const urine = $('type').value === 'urine';
  $('bloodBox').classList.toggle('hidden', urine);
  $('urineBox').classList.toggle('hidden', !urine);
};

const col = () => collection(db, 'parents', parentId, 'children', childId, 'ketones');

async function loadList() {
  const snap = await getDocs(query(col(), orderBy('when', 'desc'), limit(20)));
  if (snap.empty) { $('list').innerHTML = '<div class="muted">لا توجد فحوصات مسجلة.</div>'; return; }
  $('list').innerHTML = snap.docs.map(d => {
    const e = d.data();
    const c = classifyKetone(e);
    const w = e.when?.toDate ? e.when.toDate() : null;
    const ts = w ? `${w.getFullYear()}-${pad(w.getMonth() + 1)}-${pad(w.getDate())} ${pad(w.getHours())}:${pad(w.getMinutes())}` : '';
    return `<div class="item"><div><span class="chip ${c ? c.tone : ''}">${esc(c ? c.ar : '—')}</span> <b>${esc(formatKetone(e))}</b>
      <span class="muted">${esc(ts)}</span></div>
      ${e.glucose != null ? `<div class="muted">الجلوكوز: ${esc(e.glucose)} ${esc(e.glucoseUnit || 'mmol/L')}</div>` : ''}
      ${e.context ? `<div class="muted">${esc(SICK[e.context] || e.context)}</div>` : ''}
      ${e.notes ? `<div class="muted">📝 ${esc(e.notes)}</div>` : ''}</div>`;
  }).join('');
}

$('f').onsubmit = async ev => {
  ev.preventDefault();
  const type = $('type').value;
  const entry = { type };
  if (type === 'blood') {
    const v = parseFloat($('value').value);
    if (!Number.isFinite(v) || v < 0 || v > 8) { alert('أدخل نتيجة صحيحة بين 0 و8 مليمول/ل'); return; }
    entry.value = Math.round(v * 10) / 10;
  } else entry.level = $('level').value;
  const c = classifyKetone(entry);
  if (!c) { alert('نتيجة غير صالحة'); return; }
  const g = parseFloat($('glucose').value);
  const when = $('when').value ? new Date($('when').value) : new Date();
  const payload = {
    ...entry, state: c.key,
    glucose: Number.isFinite(g) ? g : null, glucoseUnit,
    context: $('sick').value || null, notes: $('notes').value.trim() || null,
    when: Timestamp.fromDate(when), createdAt: serverTimestamp(), createdBy: auth.currentUser?.uid || null,
  };
  try {
    await addDoc(col(), payload);
    const r = $('result');
    r.className = 'result' + (c.tone === 'ok' ? '' : ' danger');
    r.innerHTML = `<span class="chip ${c.tone}">${esc(c.ar)}</span> ${esc(c.advice)}`;
    $('value').value = ''; $('notes').value = '';
    await loadList();
  } catch (e) { alert('تعذر الحفظ: ' + (e.message || e)); }
};

onAuthStateChanged(auth, async user => {
  if (!user) { location.replace('index.html'); return; }
  if (!childId) { location.replace('parent.html'); return; }
  parentId = params.get('parentId') || user.uid;
  const q = `?child=${encodeURIComponent(childId)}` + (params.get('parentId') ? `&parentId=${encodeURIComponent(params.get('parentId'))}` : '');
  $('navHome').href = 'child.html' + q; $('navMeas').href = 'measurements.html' + q; $('navRep').href = 'reports.html' + q;
  try {
    const c = await getDoc(doc(db, 'parents', parentId, 'children', childId));
    if (c.exists()) {
      $('childName').textContent = '· ' + (c.data().name || '');
      glucoseUnit = getProtocol(c.data()).unit === 'mg/dL' ? 'mg/dL' : 'mmol/L';
      const gl = document.querySelector('label[for="glucose"]');
      if (gl) gl.textContent = `الجلوكوز وقت الفحص (اختياري، ${glucoseUnit})`;
    }
    await loadList();
  } catch (e) { $('list').innerHTML = `<div class="muted">تعذر التحميل: ${esc(e.message || e)}</div>`; }
});
