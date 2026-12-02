// js/meals-scan.js - barcode button for the food library in meals.html.
// It only fills the library search box with the barcode (meals.js matches the `barcode` field of food items).
// If nothing in the library has that barcode, it shows a public Open Food Facts hint (unverified, info only).
// Nothing is saved unless the user presses 'add': then a pending request goes to the admin (existing foodRequests flow).
import { auth, db } from './firebase-config.js';
import { collection, addDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { isValidBarcode, normalizeBarcode, scan, scannerSupported, lookupOpenFoodFacts } from './barcode.js';

const $ = id => document.getElementById(id);
let session = null;

function closeScan() { try { session?.stop(); } catch { /* ignore */ } session = null; $('scanBox').style.display = 'none'; }

async function applyCode(raw) {
  const code = normalizeBarcode(raw);
  const info = $('scanInfo');
  if (!isValidBarcode(code)) { info.textContent = 'رقم الباركود غير صحيح'; return; }
  const box = $('searchBox');
  box.value = code;
  box.dispatchEvent(new Event('input'));   // meals.js re-renders the list
  closeScan();
  const hasLocal = document.querySelector('#itemsGrid')?.children.length > 0 && !/لا توجد|لا يوجد/.test($('itemsGrid').textContent);
  if (hasLocal) { info.textContent = 'تم البحث بالباركود ' + code; return; }
  info.textContent = 'غير موجود في المكتبة. جاري البحث العام...';
  try {
    const r = await lookupOpenFoodFacts(code);
    if (!r) { info.textContent = 'غير موجود في المكتبة ولا في Open Food Facts.'; return; }
    info.textContent = `غير موجود في مكتبتنا. Open Food Facts (تحت التدقيق، غير معتمد): ${r.name || 'بدون اسم'}${r.carbs100g != null ? `، كربوهيدرات ${r.carbs100g} جم لكل 100 جم` : ''}. بيانات من مستخدمين، للعلم فقط. تحقق من ملصق العبوة. لا تدخل في حساب الجرعة. `;
    if (r.name) {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'btn secondary sm';
      btn.textContent = '➕ أضف لمكتبتي (طلب للمراجعة)';
      btn.onclick = () => sendRequest(r, btn, info);
      info.appendChild(btn);
    }
  } catch { info.textContent = 'غير موجود في المكتبة (تعذر البحث العام).'; }
}

// Parents cannot write library items (rules: admin only). Reuse the existing request flow:
// admin/global/foodRequests with status 'pending', reviewed by the admin like any other request.
// Only runs when the user presses the button. Barcode goes in `notes` (rules allow only fixed keys).
async function sendRequest(r, btn, info) {
  btn.disabled = true;
  try {
    const u = auth.currentUser;
    await addDoc(collection(db, 'admin', 'global', 'foodRequests'), {
      name: String(r.name).slice(0, 120),
      category: 'أخرى',
      notes: `الباركود: ${r.code}. المصدر: Open Food Facts (تحت التدقيق، غير معتمد)، تحقق من العبوة قبل الاعتماد.`,
      per100: { carbs_g: r.carbs100g },
      status: 'pending',
      requestedByUid: u?.uid || '',
      requestedByName: u?.displayName || u?.email || 'ولي أمر',
      childId: new URLSearchParams(location.search).get('child') || localStorage.getItem('selectedChildId') || null,
      createdAt: serverTimestamp()
    });
    info.textContent = 'تم إرسال الطلب للأدمن (تحت التدقيق، غير معتمد). لن يظهر في المكتبة إلا بعد الاعتماد.';
  } catch (e) { btn.disabled = false; info.textContent = 'تعذر إرسال الطلب: ' + (e.message || e); }
}

$('btnScanBarcode')?.addEventListener('click', async () => {
  $('scanBox').style.display = 'block';
  $('scanInfo').textContent = '';
  if (!scannerSupported()) { $('scanVideo').style.display = 'none'; $('scanInfo').textContent = 'الكاميرا غير مدعومة هنا، اكتب الرقم.'; return; }
  $('scanVideo').style.display = 'block';
  try {
    session = scan($('scanVideo'));
    const code = await session.promise;
    if (code) await applyCode(code);
  } catch (e) { $('scanVideo').style.display = 'none'; $('scanInfo').textContent = 'تعذر تشغيل الكاميرا (تأكد من الإذن)، اكتب الرقم.'; }
});
$('scanGo')?.addEventListener('click', () => applyCode($('scanManual').value));
$('scanStop')?.addEventListener('click', closeScan);
