// js/parent.js
import { app, auth, db } from './firebase-config.js';
import { onAuthStateChanged, signOut, EmailAuthProvider, reauthenticateWithCredential } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import { clearSessionData } from './session-clear.js';
import './caregiver-ui.js?v=1';
import {
  collection, getDocs, query, orderBy, doc, getDoc, writeBatch, updateDoc,
  serverTimestamp, limit
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-functions.js";
import { MGDL_PER_MMOL, glucoseMgdl, getProtocol, classifyGlucose } from './child-protocol.js';
import { esc } from './food-utils.js';
import { looksLikeFeatureRequest, openSuggestionBox, offerSuggestion } from './suggest.js?v=1';
import { deleteAccountPhraseMatches, deleteAccountErrorMessage, platformLocalKeys } from './delete-account-ui.js?v=1';

const $ = id => document.getElementById(id);

let currentUser = null;
let kids = [], filtered = [];
const aiState = { child: null, history: [] };

function loader(x) { $('loader').classList.toggle('hidden', !x); }
function calcAge(bd) {
  if (!bd) return '-';
  const b = new Date(bd), t = new Date();
  let a = t.getFullYear() - b.getFullYear();
  if (t.getMonth() < b.getMonth() || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate())) a--;
  return a;
}
function avatarColor(i) { const c = ['#3b82f6','#8b5cf6','#10b981','#f59e0b','#ec4899']; return c[i % c.length]; }
function pad(n) { return String(n).padStart(2, '0'); }
function todayStr() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

// تحويل أي قراءة مسجلة إلى وحدة الطفل المعتمدة في البروتوكول
function readingInChildUnit(meas, targetUnit) {
  if (!meas) return null;
  const mgv = glucoseMgdl(meas, targetUnit);
  if (mgv === null) return null;
  return targetUnit === 'mmol/L' ? +(mgv / MGDL_PER_MMOL).toFixed(1) : Math.round(mgv);
}

$('logoutBtn').onclick = async () => {
  await signOut(auth);
  clearSessionData();
  location.href = 'index.html';
};

onAuthStateChanged(auth, async (u) => {
  if (!u) { location.href = 'index.html'; return; }
  currentUser = u;
  
  const parentName = u.displayName || (u.email ? u.email.split('@')[0] : 'ولي الأمر');
  if($('parentNameDisplay')) $('parentNameDisplay').textContent = `مرحباً، ${parentName}`;
  if($('parentAvatar')) $('parentAvatar').textContent = parentName.charAt(0).toUpperCase();
  
  $('search').value = '';
  await loadKids();
  $('accountDanger')?.classList.remove('hidden');

  // رسالة عابرة بعد حذف طفل (#84): تُعرض مرة واحدة ثم تُمسح
  const flash = sessionStorage.getItem('aseelFlash');
  if (flash) { sessionStorage.removeItem('aseelFlash'); alert(flash); }
});

$('search').addEventListener('input', (e) => {
  const q = e.target.value.toLowerCase().trim();
  filtered = q ? kids.filter(k => (k.name||'').toLowerCase().includes(q)) : kids;
  render();
});

async function loadKids() {
  loader(true);
  try {
    const qy = query(collection(db, `parents/${currentUser.uid}/children`), orderBy('name', 'asc'));
    const snap = await getDocs(qy);
    
    kids = snap.docs.map(d => {
      const data = d.data();
      const proto = getProtocol(data);
      const unit = proto.unit;
      
      const limits = {
        critLow: proto.limits.critical_low,
        low: proto.limits.low,
        high: proto.limits.high,
        critHigh: proto.limits.critical_high,
        target: proto.target ?? '—'
      };
      
      const cf = proto.CF ?? '—';
      const crObj = proto.CR || {};
      const crStr = (crObj.breakfast || crObj.lunch || crObj.dinner)
        ? `${crObj.breakfast || '-'}/${crObj.lunch || '-'}/${crObj.dinner || '-'}`
        : '—';

      return { id: d.id, ...data, _proto: proto, _limits: limits, _cf: cf, _crStr: crStr, _unit: unit };
    });

    // جلب آخر قراءة (مرتبة بالأحدث) وتأكيد القاعدي لكل طفل
    const tStr = todayStr();
    await Promise.all(kids.map(async k => {
      try {
        const mRef = collection(db, `parents/${currentUser.uid}/children/${k.id}/measurements`);
        let mSnap;
        try {
          mSnap = await getDocs(query(mRef, orderBy('when', 'desc'), limit(5)));
        } catch (eOrder) {
          mSnap = await getDocs(query(mRef, limit(10)));
        }
        if (!mSnap.empty) {
          const sorted = mSnap.docs.map(d => d.data()).sort((a,b) => {
            const ta = a.when?.toDate ? a.when.toDate() : new Date(a.when || a.date || 0);
            const tb = b.when?.toDate ? b.when.toDate() : new Date(b.when || b.date || 0);
            return tb - ta;
          });
          const latest = sorted.find(z => !z.doseOnly) || sorted[0];
          const valInUnit = readingInChildUnit(latest, k._unit);
          if (valInUnit !== null) {
            k._lastGlucoseNorm = valInUnit;
            k._lastGlucoseDisplay = valInUnit;
            k._lastGlucoseUnit = k._unit;
          }
        }
      } catch (e) {}

      try {
        const bCache = localStorage.getItem(`basal_${k.id}_${tStr}`);
        let bData = null;
        if (bCache) {
          try {
            const parsed = JSON.parse(bCache);
            if (parsed.taken && parsed.date === tStr) bData = parsed;
          } catch(e){}
        }
        if (!bData) {
          const bSnap = await getDoc(doc(db, `parents/${currentUser.uid}/children/${k.id}/basalLogs/${tStr}`));
          if (bSnap.exists() && bSnap.data().taken) {
            bData = bSnap.data();
            localStorage.setItem(`basal_${k.id}_${tStr}`, JSON.stringify(bData));
          }
        }
        k._basalStatus = bData;
      } catch(e){}
    }));

    filtered = kids;
    render();
  } catch (e) { alert('تعذّر تحميل قائمة الأطفال'); console.error(e); } 
  finally { loader(false); }
}

// دالة التلوين المحدثة بناءً على وحدة الطفل الموحدة
function getGlucoseStatus(valDisplay, valNorm, child) {
  if (valDisplay == null) return null;
  const L = child._limits;
  const v = valNorm ?? valDisplay; 
  const u = child._unit;
  const disp = `<span dir="ltr">${esc(valDisplay)} <span style="font-size:11px;font-weight:normal">${esc(u)}</span></span>`;

  const key = classifyGlucose(v, L);
  if (key === 'critLow') return { text: `هبوط حرج 🚨 ${disp}`, cls: 'g-danger', alert: true };
  if (key === 'low') return { text: `هبوط ↓ ${disp}`, cls: 'g-sev', alert: true };
  if (key === 'critHigh') return { text: `ارتفاع حرج 🚨 ${disp}`, cls: 'g-danger', alert: true };
  if (key === 'high') return { text: `ارتفاع ↑ ${disp}`, cls: 'g-warn', alert: false };
  return { text: `طبيعي ✅ ${disp}`, cls: 'g-ok', alert: false };
}

function render() {
  const grid = $('kidsGrid'); grid.innerHTML = '';
  if (!filtered.length) { $('empty').classList.remove('hidden'); return; }
  $('empty').classList.add('hidden');

  filtered.forEach((k, idx) => {
    const linked = !!k.assignedDoctor;
    const docBadge = linked ? `<span class="doc-badge linked">مرتبط بطبيب ✓</span>` : `<span class="doc-badge unlinked">غير مرتبط</span>`;
    
    const gs = getGlucoseStatus(k._lastGlucoseDisplay, k._lastGlucoseNorm, k);
    const glucoseHtml = gs ? `<div class="glucose-box ${gs.cls}">آخر قراءة: ${gs.text}</div>` : `<div class="glucose-box" style="background:#f1f5f9; color:#64748b">لا توجد قراءات حديثة</div>`;

    const basalHtml = k._basalStatus && k._basalStatus.taken
      ? `<div class="basal-pill done" title="تم تسجيل أخذ جرعة القاعدي اليوم">💉 القاعدي اليوم: تم (${esc(k._basalStatus.dose)}U في ${esc(k._basalStatus.time || '—')}) ✓</div>`
      : `<div class="basal-pill pending" title="لم يتم تسجيل جرعة القاعدي اليوم بعد">⏳ القاعدي اليوم: لم يُسجّل بعد</div>`;

    const cName = k.identity?.name || k.name || 'الطفل';
    const cGender = (k.identity?.gender || k.gender) === 'female' ? 'أنثى' : 'ذكر';
    const cDob = k.identity?.dob || k.birthDate;

    const card = document.createElement('div');
    card.className = 'kid-card';
    card.innerHTML = `
      <div class="kc-head">
        <div class="avatar" style="background:${avatarColor(idx)}">${esc((cName||'?').charAt(0))}</div>
        <div class="kc-info">
          <h3>${esc(cName)}</h3>
          <span class="kc-meta">${cGender} • ${calcAge(cDob)} سنة</span><br>
          ${docBadge}
        </div>
      </div>
      
      ${glucoseHtml}
      ${basalHtml}

      <div class="kc-factors">
        <span class="factor-chip" title="معامل الكارب (فطار/غدا/عشا)">CR: 🍔 <b>${esc(k._crStr)}</b></span>
        <span class="factor-chip">التصحيحي: 💉 <b>${esc(k._cf)}</b></span>
        <span class="factor-chip">الهدف: 🎯 <b>${esc(k._limits.target)}</b></span>
      </div>

      ${linked ? `<label class="tiny" style="display:block;margin:6px 0"><input type="checkbox" class="consent-toggle" ${(k.sharingConsent === true || k.sharingConsent?.doctor === true) ? 'checked' : ''}> مشاركة بيانات الطفل مع الطبيب المعالج</label>
      <div class="kc-doc-actions">
        <button class="btn ghost doc-change">🔁 تغيير الطبيب</button>
        <button class="btn ghost danger doc-unlink">فك الربط</button>
      </div>` : ''}
      <div class="kc-actions">
        <a class="btn primary" href="child.html?child=${k.id}">فتح الملف 📂</a>
        <a class="btn secondary" href="child.html?child=${k.id}&openEmergency=1" title="عرض وطباعة بطاقة الطوارئ والمدرسة">🪪 كارت الطوارئ</a>
        <button class="btn ghost open-ai" data-id="${k.id}">المساعد 🤖</button>
      </div>
    `;

    card.querySelector('.open-ai').onclick = () => openAIForChild(k);
    const ct = card.querySelector('.consent-toggle');
    if (ct) ct.onchange = async () => {
      const on = ct.checked;
      try {
        await updateDoc(doc(db, `parents/${currentUser.uid}/children/${k.id}`), { sharingConsent: { doctor: on } });
        k.sharingConsent = { doctor: on };
      } catch (e) { console.error('consent error:', e); ct.checked = !on; alert('تعذر حفظ الاختيار. حاول مرة أخرى.'); }
    };
    const dchg = card.querySelector('.doc-change');
    if (dchg) dchg.onclick = () => openLinkDialog(k.id);
    const dunl = card.querySelector('.doc-unlink');
    if (dunl) dunl.onclick = async () => {
      if (!confirm(`فك ربط الطبيب عن ${cName}؟ سيفقد الطبيب الحالي الوصول لبيانات الطفل فوراً.`)) return;
      loader(true);
      try {
        await updateDoc(doc(db, `parents/${currentUser.uid}/children/${k.id}`), {
          assignedDoctor: null, assignedDoctorInfo: null, linkCode: null, sharingConsent: { doctor: false }
        });
        alert('تم فك ربط الطبيب ✅');
        loadKids();
      } catch (e) { console.error('unlink error:', e); alert('تعذر فك الربط. حاول مرة أخرى.'); }
      finally { loader(false); }
    };
    if (gs?.alert) showCriticalAlert(k, gs);
    grid.appendChild(card);
  });
}

function showCriticalAlert(child, gs) {
  const key = `alert_${child.id}`;
  if (sessionStorage.getItem(key) === String(child._lastGlucoseDisplay)) return;
  sessionStorage.setItem(key, String(child._lastGlucoseDisplay));
  
  const div = document.createElement('div');
  div.style.cssText = `position:fixed; top:20px; left:50%; transform:translateX(-50%); background:#dc2626; color:#fff; padding:15px 24px; border-radius:12px; font-weight:bold; z-index:9999; box-shadow:0 10px 25px rgba(220,38,38,0.5); cursor:pointer;`;
  div.textContent = `🚨 تحذير: قراءة سكر حرجة لـ (${child.identity?.name || child.name})`; 
  div.onclick = () => div.remove();
  document.body.appendChild(div);
  setTimeout(() => div.remove(), 8000);
}

// ------ ربط الطبيب وتغييره ------
// childId = null: ربط جديد (لا أحد محدد افتراضياً). childId محدد: تغيير الطبيب لطفل واحد (يُحدَّد مسبقاً)
let linkDlgChildId = null;
function openLinkDialog(childId = null) {
  linkDlgChildId = childId;
  const change = !!childId;
  $('linkMsg').textContent=''; $('linkMsg').classList.add('hidden'); $('linkCodeInput').value='';
  $('linkDlgTitle').textContent = change ? '🔁 تغيير الطبيب' : '🔗 ربط حساب الطبيب';
  $('linkDlgHint').textContent = change
    ? 'أدخل الكود الذي أعطاه لك الطبيب الجديد. سيفقد الطبيب الحالي الوصول فوراً.'
    : 'أدخل الكود المكون من حروف وأرقام الذي أعطاه لك الطبيب.';
  $('linkSubmit').textContent = change ? 'تأكيد التغيير' : 'تأكيد الربط';
  const list = change ? kids.filter(k => k.id === childId) : kids;
  $('linkKids').innerHTML = (change ? '' : '<div class="muted" style="margin-bottom:6px">اختر الطفل/الأطفال الذين سيراهم الطبيب:</div>') +
    list.map(k => `<label style="display:block;margin:4px 0"><input type="checkbox" class="link-kid" value="${esc(k.id)}" ${change ? 'checked' : ''}> ${esc(k.identity?.name || k.name || 'الطفل')}</label>`).join('');
  $('linkDlg').classList.remove('hidden');
}
$('openLinkDlg').onclick = () => openLinkDialog(null);
$('linkCancel').onclick = () => { linkDlgChildId = null; $('linkDlg').classList.add('hidden'); };
$('linkSubmit').onclick = async () => {
  const code = $('linkCodeInput').value.trim().toUpperCase();
  if(!code) return;
  loader(true); $('linkMsg').textContent='جاري التحقق...'; $('linkMsg').classList.remove('hidden');
  try {
    if (!kids.length) { $('linkMsg').textContent = 'أضف طفلاً أولاً قبل ربط الطبيب.'; return; }

    const codeRef = doc(db, 'linkCodes', code);
    const s = await getDoc(codeRef);
    if (!s.exists() || s.data().used) { $('linkMsg').textContent = 'الكود غير صحيح أو مستخدم.'; return; }

    const d = s.data();
    if (!d.doctorId) { $('linkMsg').textContent = 'الكود غير صحيح أو مستخدم.'; return; }

    const expMs = d.expiresAt && typeof d.expiresAt.toMillis === 'function' ? d.expiresAt.toMillis() : null;
    if (expMs !== null && expMs < Date.now()) {
      $('linkMsg').textContent = 'انتهت صلاحية هذا الكود. اطلب كوداً جديداً من الطبيب.';
      return;
    }

    const picked = new Set([...document.querySelectorAll('.link-kid:checked')].map(x => x.value));
    if (!picked.size) { $('linkMsg').textContent = 'اختر طفلاً واحداً على الأقل لربطه بالطبيب.'; return; }

    const batch = writeBatch(db);
    kids.filter(k => picked.has(k.id)).forEach(k => {
      batch.update(doc(db, `parents/${currentUser.uid}/children/${k.id}`), {
        assignedDoctor: d.doctorId,
        assignedDoctorInfo: { uid: d.doctorId, name: d.doctorName || null, center: d.doctorCenter || null },
        parentId: currentUser.uid,
        linkCode: code,
        sharingConsent: { doctor: true }
      });
    });
    batch.update(codeRef, { used: true, parentId: currentUser.uid, usedAt: serverTimestamp() });
    await batch.commit();
    const wasChange = !!linkDlgChildId; linkDlgChildId = null;
    $('linkDlg').classList.add('hidden');
    loadKids(); alert(wasChange ? 'تم تغيير الطبيب بنجاح ✅' : 'تم ربط حساب الطبيب بنجاح ✅');
  } catch(e) { console.error('link error:', e); $('linkMsg').textContent='حدث خطأ أثناء الربط.'; }
  finally { loader(false); }
};

// ------ المساعد الذكي المتطور (Parent AI Assistant) ------
try { localStorage.removeItem('aseel_gemini_key'); } catch (e) {}
const askGemini = httpsCallable(getFunctions(app, 'europe-west1'), 'askGemini', { timeout: 15000 });

$('aiFab').onclick = () => openAIForChild(kids.length ? kids[0] : null);
$('aiClose').onclick = () => $('aiWidget').classList.add('hidden');
$('aiMin').onclick = () => $('aiWidget').classList.toggle('minimized'); 
document.querySelectorAll('.ai-chip').forEach(c => c.onclick = () => {
  if (c.dataset.suggest) { openSuggestionBox($('aiMessages'), '', 'parent'); return; }
  $('aiInput').value = c.dataset.q; sendAI();
});
$('aiSend').onclick = sendAI;
$('aiInput')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendAI(); }
});

function openAIForChild(child) {
  aiState.child = child; aiState.history = [];
  $('aiWidget').classList.remove('hidden');
  $('aiMessages').innerHTML = '';
  $('aiKeyWarn').classList.add('hidden');
  
  if (child) {
    const cName = child.identity?.name || child.name;
    $('aiContext').textContent = `الطفل: ${cName} (${child._unit})`;
    appendMsg('sys', `أهلاً بك! أنا مساعد أسيل الطبي الخاص بـ **${cName}** 🤖.\n- **وحدة القياس:** ${child._unit}\n- **معامل الكارب (CR):** ${child._crStr}\n- **معامل التصحيح (CF):** ${child._cf} ${child._unit}\n- **الهدف المستهدف:** ${child._limits.target} ${child._unit}\n\nأنا للشرح العام فقط. الجرعات تُحسب في حاسبة المنصة بتعليمات الطبيب.`);
  } else {
    $('aiContext').textContent = 'استشارة عامة';
    appendMsg('sys', 'مرحباً بك! أنا مساعد أسيل الطبي الذكي. اسألني أي سؤال عام عن الكارب أو تغذية السكري. الجرعات تُحسب في حاسبة المنصة بتعليمات الطبيب.');
  }
}

// مراجع PubMed (روابط فقط، من الخادم). نبني العناصر بـ textContent ونقبل رابط PubMed فقط.
function appendRefs(refs) {
  const box = document.createElement('div');
  box.className = 'msg sys';
  const h = document.createElement('div'); h.textContent = '📚 مراجع للقراءة من PubMed (للاطلاع العام، وليست توصية علاجية):';
  box.appendChild(h);
  refs.slice(0, 3).forEach(r => {
    if (!/^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/\d+\/$/.test(String(r?.url || ''))) return;
    const a = document.createElement('a'); a.href = r.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.dir = 'ltr';
    a.textContent = `${String(r.title || '').slice(0, 200)} (${String(r.journal || '').slice(0, 60)} ${String(r.year || '').slice(0, 4)}, PMID ${String(r.pmid || '').slice(0, 10)})`;
    a.style.display = 'block'; a.style.marginTop = '4px';
    box.appendChild(a);
  });
  if (box.children.length > 1) $('aiMessages').appendChild(box);
}

function appendMsg(role, txt, isDisclaimer = false) {
  const div = document.createElement('div');
  div.className = `msg ${role === 'user' ? 'user' : role === 'sys' ? 'sys' : 'assistant'}`;
  
  // نهرب النص أولاً (XSS) ثم نطبق التنسيق الآمن فقط (غامق + أسطر)
  let html = esc(txt)
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br>');
    
  if (role === 'assistant' && !isDisclaimer) {
    html += '<div style="margin-top:8px; padding:6px 8px; background:#fffbeb; border:1px solid #fde68a; border-radius:6px; font-size:11px; color:#92400e; font-weight:600;">⚠️ تنبيه طبي: هذا الشات استرشادي ولا يغني عن مراجعة الطبيب.</div>';
  }

  div.innerHTML = html;
  $('aiMessages').appendChild(div);
  $('aiMessages').scrollTop = $('aiMessages').scrollHeight;
  return div;
}

const PARENT_DOSE_SAFE = 'لا أذكر ولا أحسب جرعات الأنسولين. الجرعات تُحسب في حاسبة المنصة بتعليمات الطبيب المعالج. اسألني عن الفهم والشرح العام.';
function parentGuardDose(t) {
  if (!t) return t;
  const x = String(t).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  if (/\d+(?:[.,]\d+)?\s*(?:وحدات|وحده|وحدة|units?|u\b|iu\b)/i.test(x) || /(?:وحدات|وحده|وحدة|units?)\s*[:=]?\s*\d/i.test(x)) return PARENT_DOSE_SAFE;
  return t;
}

function generateLocalParentReply(text, child) {
  const q = text.toLowerCase();
  const cName = child ? (child.identity?.name || child.name) : 'الطفل';

  if (/(ارز|أرز|رز)/.test(q)) {
    return `### 🍚 الأرز لـ **${cName}**:\n` +
      `- **طبق الأرز المتوسط (حوالي 150 جرام مطبوخ / 8 ملاعق كبيرة):** حوالي **40 إلى 45 جرام كارب**.\n` +
      `- **طبق صغير (5 إلى 6 ملاعق كبيرة):** حوالي **25 إلى 30 جرام كارب**.\n\n` +
      `الجرعة تُحسب في **حاسبة المنصة** بتعليمات الطبيب، ولا أحسبها أنا.`;
  }

  if (/(مكرون|مكرونة)/.test(q)) {
    return `### 🍝 المكرونة لـ **${cName}**:\n` +
      `- طبق المكرونة المسلوقة المتوسط حوالي **35 إلى 40 جرام كارب**.\n` +
      `الجرعة تُحسب في **حاسبة المنصة** بتعليمات الطبيب.`;
  }

  if (/(خبز|عيش|توست|سندوتش)/.test(q)) {
    return `### 🍞 الخبز لـ **${cName}**:\n` +
      `- **نصف رغيف بلدي:** حوالي **25 جرام كارب**.\n` +
      `- احسب إجمالي الكارب في الحاسبة؛ الجرعة تُحسب هناك بتعليمات الطبيب.`;
  }

  return `### 🧮 الجرعات والحاسبة:\n` +
    `- الجرعات تُحسب في **حاسبة المنصة** بتعليمات الطبيب المعالج، ولا أحسبها أنا.\n` +
    `- أقدر أشرح معلومة عامة أو أقدّر كارب صنف تذكره لي.`;
}

async function sendAI() {
  const text = $('aiInput').value.trim();
  if(!text) return;
  $('aiInput').value = '';
  appendMsg('user', text);
  const waitEl = appendMsg('assistant', 'جاري التفكير ⏳...', true);
  $('aiSend').disabled = true;

  try {
    let reply = null;

    let refs = [];
    if (currentUser) {
      const child = aiState.child;
      const cName = child ? (child.identity?.name || child.name) : 'الطفل';
      const cUnit = child ? child._unit : 'mg/dL';
      const cTarget = child ? child._limits.target : 'غير محدد';
      const cCf = child ? child._cf : 'غير محدد';
      const cCr = child ? child._crStr : 'غير محدد';

      const sysPrompt = `أنت مساعد أسيل التعليمي العام لأولياء أمور أطفال سكري النوع الأول. لا ترى أي بيانات عن الطفل ولا تخمّنها؛ أجب بشكل عام فقط. نطاقك شرح المنصة ومعلومات تعليمية عامة، وهذا ليس نصيحة طبية. إذا سُئلت عن علاج هبوط أو ارتفاع السكر أو "أعمل إيه دلوقتي" لحالة طفل، اعتذر بسطر واحد ووجّه لبطاقة الطوارئ وخطة الطبيب.
لا تذكر ولا تحسب ولا تقترح أي رقم جرعة أنسولين أو عدد وحدات، ولا تعدّل جرعة، حتى لو طُلب منك. الجرعات تُحسب في حاسبة المنصة بتعليمات الطبيب. لا تعطِ أرقام جرامات لعلاج الهبوط؛ وجّه لبطاقة الطوارئ وخطة الطبيب، وفي الخطر اطلب الإسعاف 112. أجب بالعربية.`;

      try {
        const out = await askGemini({
          feature: 'parent_chat',
          systemInstruction: sysPrompt,
          contents: [{ role: 'user', parts: [{ text: text.slice(0, 3500) }] }],
          temperature: 0.4,
          maxOutputTokens: 600
        });
        reply = parentGuardDose(out?.data?.text || null);
        refs = Array.isArray(out?.data?.references) ? out.data.references : [];
      } catch (err) {
        console.warn('askGemini:', err?.code || err);
      }
    }

    if (!reply) {
      await new Promise(r => setTimeout(r, 350));
      reply = generateLocalParentReply(text, aiState.child);
    }

    waitEl.remove();
    appendMsg('assistant', reply);
    if (refs.length) appendRefs(refs);
    if (looksLikeFeatureRequest(text)) offerSuggestion($('aiMessages'), text, 'parent');
  } catch(e) {
    console.warn('AI parent fallback:', e);
    waitEl.remove();
    const fallback = generateLocalParentReply(text, aiState.child);
    appendMsg('assistant', fallback);
  } finally {
    $('aiSend').disabled = false;
    $('aiInput')?.focus();
  }
}

// ── حذف حساب ولي الأمر نهائيًا (#84 شريحة 3) ──────────────────────────
// تأكيد بكتابة العبارة + إعادة مصادقة بكلمة السر، والدالة تتحقق خادميًا
// من حداثة تسجيل الدخول. لا كلمة سر ولا أسماء في console.
(function initDeleteAccount() {
  const dlg = $('deleteAccountDlg');
  if (!dlg) return;
  const phrase = $('deleteAccountPhrase'), pass = $('deleteAccountPassword');
  const confirmBtn = $('deleteAccountConfirm'), cancelBtn = $('deleteAccountCancel');
  const msg = $('deleteAccountMsg');
  let busy = false;
  const refresh = () => { confirmBtn.disabled = busy || !deleteAccountPhraseMatches(phrase.value) || !pass.value; };
  phrase.addEventListener('input', refresh);
  pass.addEventListener('input', refresh);
  $('deleteAccountBtn').onclick = () => {
    phrase.value = ''; pass.value = ''; msg.classList.add('hidden');
    dlg.classList.remove('hidden'); refresh(); phrase.focus();
  };
  cancelBtn.onclick = () => { if (!busy) dlg.classList.add('hidden'); };
  confirmBtn.onclick = async () => {
    if (busy || !currentUser) return;
    busy = true; refresh(); cancelBtn.disabled = true;
    msg.classList.remove('hidden'); msg.textContent = 'جارٍ حذف الحساب وكل البيانات… لا تغلق الصفحة.';
    try {
      const cred = EmailAuthProvider.credential(currentUser.email, pass.value);
      await reauthenticateWithCredential(currentUser, cred);
      pass.value = '';
      const del = httpsCallable(getFunctions(app, 'europe-west1'), 'deleteAccount', { timeout: 540000 });
      await del({});
      // مسح بيانات المنصة المحلية على هذا الجهاز ثم خروج وتحويل للدخول
      try {
        const keys = [];
        for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
        platformLocalKeys(keys).forEach((k) => localStorage.removeItem(k));
        sessionStorage.clear();
      } catch (e) { /* التخزين محجوب */ }
      try { await signOut(auth); } catch (e) { /* الحساب حُذف أصلًا */ }
      alert('تم حذف حسابك وكل بياناتك نهائيًا.');
      location.replace('index.html');
    } catch (e) {
      pass.value = '';
      msg.textContent = deleteAccountErrorMessage(e && e.code);
      busy = false; cancelBtn.disabled = false; refresh();
    }
  };
})();
