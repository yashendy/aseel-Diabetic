// js/school-card.js - one-page school/nursery emergency card.
// Reads only the child's name, birth date and glucose limits. No readings, doses, meals, labs or visits.
// Contacts and notes are typed by the family and kept in localStorage on this device (no Firestore writes).
import { auth, db } from './firebase-config.js';
import { getLimits, getUnit } from './child-protocol.js';
import { esc } from './ui-utils.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const childId = params.get('child') || localStorage.getItem('selectedChildId') || localStorage.getItem('lastChildId');
const KEY = 'schoolCard:' + childId;
const FIELDS = ['name', 'age', 'allergy', 'p1', 'p2', 'doc', 'docPhone', 'emerg', 'hypoAmt', 'glucagon', 'trained', 'notes'];

function ageText(dob) {
  const d = new Date(dob);
  if (!dob || isNaN(d)) return '';
  const now = new Date();
  let y = now.getFullYear() - d.getFullYear();
  if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) y--;
  return y >= 1 ? `${y} سنة` : '';
}

function loadSaved() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
}
function save() {
  const o = {};
  FIELDS.forEach(f => { o[f] = $(f).value; });
  try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* storage full or blocked */ }
}

FIELDS.forEach(f => $(f).addEventListener('input', save));
$('printBtn').onclick = () => window.print();

onAuthStateChanged(auth, async user => {
  if (!user) { location.replace('index.html'); return; }
  if (!childId) { location.replace('parent.html'); return; }
  const parentId = params.get('parentId') || user.uid;
  $('back').href = 'child.html?child=' + encodeURIComponent(childId) + (params.get('parentId') ? '&parentId=' + encodeURIComponent(params.get('parentId')) : '');
  const saved = loadSaved();
  try {
    const snap = await getDoc(doc(db, 'parents', parentId, 'children', childId));
    const c = snap.exists() ? snap.data() : {};
    $('name').value = saved.name ?? (c.name || '');
    $('age').value = saved.age ?? ageText(c.identity?.dob || c.birthDate);
    const unit = getUnit(c) || 'mmol/L';
    const L = getLimits(c, unit);
    const fmt = v => v == null ? '—' : esc(v) + ' ' + esc(unit);
    $('limits').innerHTML =
      `<span>هبوط: أقل من ${fmt(L.low)}</span><span>الهدف: ${fmt(L.low)} إلى ${fmt(L.high)}</span><span>ارتفاع: فوق ${fmt(L.high)}</span>`;
    // the child's own hypo-treatment amount is only shown when the profile has it explicitly
    const hc = Number(c.hypoCarbs);
    $('hypoAmt').value = saved.hypoAmt ?? (Number.isFinite(hc) && hc > 0 ? `${hc} جم كربوهيدرات سريعة` : '');
    $('doc').value = saved.doc ?? (c.assignedDoctorInfo?.name || '');
  } catch (e) {
    $('limits').textContent = 'تعذر تحميل بيانات الطفل. يمكن تعبئة البطاقة يدوياً.';
  }
  ['p1', 'p2', 'docPhone', 'emerg', 'allergy', 'glucagon', 'trained', 'notes'].forEach(f => { if (saved[f] != null) $(f).value = saved[f]; });
});
