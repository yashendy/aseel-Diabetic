// js/meals-scan.js - barcode button for the food library in meals.html.
// It only fills the library search box with the barcode (meals.js matches the `barcode` field of food items).
// Not in the library: shows an Open Food Facts result (only the barcode number is sent). Nothing is saved
// unless the user presses the button, which creates a PENDING request in the existing foodRequests flow.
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
  info.textContent = 'غير موجود في المكتبة. جاري البحث...';
  try {
    const r = await lookupOpenFoodFacts(code);
    if (!r || !r.name) { info.textContent = 'غير موجود في المكتبة.'; return; }
    info.textContent = `${r.name}${r.carbs100g != null ? `، كربوهيدرات ${r.carbs100g} جم لكل 100 جم` : ''} (من Open Food Facts) `;
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'btn secondary sm';
    btn.textContent = 'إرسال كطلب للمكتبة';
    btn.onclick = () => sendRequest(r, btn, info);
    info.appendChild(btn);
  } catch { info.textContent = 'غير موجود في المكتبة (تعذر البحث).'; }
}

// Parents cannot write library items (rules: admin only). Uses the existing request flow:
// admin/global/foodRequests, status 'pending', reviewed by the admin. Barcode goes in `notes`
// (the rules allow only fixed keys). Runs only when the button is pressed.
async function sendRequest(r, btn, info) {
  btn.disabled = true;
  try {
    const u = auth.currentUser;
    await addDoc(collection(db, 'admin', 'global', 'foodRequests'), {
      name: String(r.name).slice(0, 120),
      category: 'أخرى',
      notes: `الباركود: ${r.code}. المصدر: Open Food Facts`,
      per100: { carbs_g: r.carbs100g },
      status: 'pending',
      requestedByUid: u?.uid || '',
      requestedByName: u?.displayName || u?.email || 'ولي أمر',
      childId: new URLSearchParams(location.search).get('child') || localStorage.getItem('selectedChildId') || null,
      createdAt: serverTimestamp()
    });
    info.textContent = 'تم إرسال الطلب للأدمن.';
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
