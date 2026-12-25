// js/child-emergency.js
// بطاقة الطوارئ والمدرسة وبطاقة الجلوكاجون
// نُقل حرفيًا من js/child.js (القسم المقابل) بلا تغيير في المنطق.
// الفرق الوحيد: ما كان يعتمد على متغيرات child.js (childId, setText, ...) يصله الآن من setupChildEmergency
import { db } from './firebase-config.js';
import { doc, getDoc, setDoc, updateDoc } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { getProtocol } from './child-protocol.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
let deps;
export function setupChildEmergency(d) { deps = d; }

// ---------------- بطاقة الطوارئ والمدرسة ----------------
function normalizePhone(v) {
  return String(v || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[\s\-().]/g, '').replace(/^00/, '+');
}

// ---- بطاقة الجلوكاجون (معلومات مسجلة فقط، بدون جرعات أو تعليمات من المنصة) ----
function glucagonRows(g, todayIso) {
  g = g || {};
  const v = x => (x == null ? '' : String(x)).trim();
  const exp = v(g.expiry);
  let expTxt = exp;
  if (exp && todayIso && exp < todayIso) expTxt = `${exp} (منتهي الصلاحية)`;
  const presc = g.prescribed === 'yes' ? 'نعم' : (g.prescribed === 'no' ? 'لا' : '');
  return [
    ['موصوف من الطبيب', presc],
    ['النوع / اسم المنتج', v(g.product)],
    ['مكان الحفظ', v(g.location)],
    ['تاريخ الانتهاء', expTxt],
    ['المدرّبون على استخدامه', v(g.trained)],
    ['تاريخ آخر مراجعة مع الطبيب', v(g.lastReview)]
  ].map(([l, t]) => [l, t || '—']);
}

function renderGlucagonInfo(g) {
  const box = $('emGlucagonRows');
  if (!box) return;
  box.textContent = '';
  const today = new Date().toISOString().slice(0, 10);
  glucagonRows(g, today).forEach(([l, t]) => {
    const row = document.createElement('div');
    row.className = 'em-rchip';
    const s = document.createElement('span'); s.textContent = l + ':';
    const st = document.createElement('strong'); st.textContent = t;
    row.append(s, document.createTextNode(' '), st);
    box.appendChild(row);
  });
}

export function initEmergencyCard(user, child, ctx = {}) {
  const dialog = $('emergencyCardDialog');
  const btnOpen = $('btnEmergencyCard');
  const btnClose = $('btnCloseEmergencyCard');
  const btnPrint = $('btnPrintEmergencyCard');

  if (!dialog) return;

  const proto = getProtocol(child);
  const name = child.identity?.name || child.name || 'الطفل';
  const gender = child.identity?.gender || child.gender || '-';
  const dob = child.identity?.dob || child.birthDate || null;
  const ageStr = `${gender === 'female' ? 'أنثى' : (gender === 'male' ? 'ذكر' : gender)} • ${deps.calcAge(dob)} سنة`;
  const unit = proto.unit;
  const min = proto.limits.low;
  const max = proto.limits.high;
  const hypoCarbs = proto.safety.hypoCarbs;

  deps.setText($('emChildName'), name);
  deps.setText($('emChildAge'), ageStr);
  deps.setText($('emGlucoseRange'), `${min} - ${max} ${unit}`);

  // تحديث أرقام بروتوكول الهبوط داخل الصندوق الأصفر حسب وحدة الطفل وإعداداته
  const lowWithUnit = `${min} ${unit}`;
  const hypoText = `${hypoCarbs} جرام`;
  deps.setText($('emLowLimit1'), lowWithUnit);
  deps.setText($('emLowLimit2'), lowWithUnit);
  deps.setText($('emLowLimit3'), lowWithUnit);
  deps.setText($('emHypoGrams1'), hypoText);
  deps.setText($('emHypoGrams2'), hypoText);

  // ولي الأمر: من بيانات الطفل (emergencyContact) ثم رقم حسابه من التسجيل
  const ec = child.emergencyContact || {};
  const parentName = ec.name || child.parentName || user.displayName || 'ولي الأمر';
  deps.setText($('emParentName'), parentName);
  const parentPhone = ec.phone || child.parentPhone || user.phoneNumber || '';
  const pPhoneBtn = $('emParentPhoneBtn');
  const showParentPhone = (p) => {
    pPhoneBtn.href = `tel:${p}`;
    pPhoneBtn.textContent = `📞 ${p}`;
    pPhoneBtn.onclick = null;
  };
  const askParentPhone = async (e) => {
    e.preventDefault();
    const raw = prompt('أدخل رقم هاتف ولي الأمر للتواصل في الطوارئ (سيُحفظ في بيانات الطفل):');
    if (!raw) return;
    const p = normalizePhone(raw);
    if (!/^\+?\d{7,15}$/.test(p)) { alert('رقم غير صحيح. اكتب أرقاماً فقط (من 7 إلى 15 رقماً).'); return; }
    showParentPhone(p);
    try {
      if (ctx.parentId && ctx.childId) {
        await updateDoc(doc(db, 'parents', ctx.parentId, 'children', ctx.childId), { 'emergencyContact.phone': p, 'emergencyContact.name': parentName });
      }
      await setDoc(doc(db, 'users', user.uid), { phone: p }, { merge: true });
    } catch (err) {
      console.warn('save parent phone:', err);
      alert('تعذّر حفظ الرقم، وسيظهر الآن فقط. يمكنك إضافته من صفحة إعدادات الطفل.');
    }
  };
  if (pPhoneBtn) {
    if (parentPhone) {
      showParentPhone(parentPhone);
    } else {
      pPhoneBtn.href = '#';
      pPhoneBtn.textContent = '📞 غير مسجل — اضغط للإضافة';
      pPhoneBtn.onclick = askParentPhone;
      getDoc(doc(db, 'users', user.uid))
        .then(s => { const p = s.exists() ? s.data().phone : ''; if (p) showParentPhone(p); })
        .catch(() => {});
    }
  }

  // الطبيب المعالج
  const docInfo = child.assignedDoctorInfo || {};
  const docName = docInfo.name || child.assignedDoctorName || 'غير مسند بعد';
  deps.setText($('emDoctorName'), docName);
  const docPhoneBtn = $('emDoctorPhoneBtn');
  if (docPhoneBtn) {
    const docPhone = docInfo.phone || child.doctorPhone || '';
    if (docPhone) {
      docPhoneBtn.href = `tel:${docPhone}`;
      docPhoneBtn.textContent = `📞 ${docPhone}`;
      docPhoneBtn.classList.remove('hidden');
    } else {
      docPhoneBtn.textContent = '📞 بدون هاتف';
      docPhoneBtn.classList.add('hidden');
    }
  }

  // الأنسولين (من البروتوكول الموحد)
  const basal = proto.insulin.basal || 'طويل المفعول';
  const bolus = proto.insulin.bolus || 'سريع المفعول';
  const cf = proto.CF ?? '—';

  deps.setText($('emBasalText'), basal);
  deps.setText($('emBolusText'), bolus);
  deps.setText($('emCFText'), String(cf));
  // كارب علاج الهبوط: يظهر فقط إن كان مسجلاً في إعدادات الطفل، وإلا شرطة (القيمة 15 افتراضية للحاسبة وليست تعليمة مسجلة)
  deps.setText($('emHypoCarbsText'), Number(child.hypoCarbs) > 0 ? `${Number(child.hypoCarbs)} جرام` : '—');

  // الجلوكاجون: معلومات مسجلة فقط، والناقص يظهر شرطة
  renderGlucagonInfo(child.emergencyCard && child.emergencyCard.glucagon);
  const dt = ((child.emergencyCard && child.emergencyCard.glucagon && child.emergencyCard.glucagon.doctorText) || '').trim();
  deps.setText($('emDoctorText'), dt);

  btnOpen?.addEventListener('click', () => dialog.showModal());
  btnClose?.addEventListener('click', () => dialog.close());
  btnPrint?.addEventListener('click', () => window.print());

  if (params.get('openEmergency') === '1' || params.get('emergency') === '1') {
    setTimeout(() => {
      try { dialog.showModal(); } catch(e){}
    }, 300);
  }
}
