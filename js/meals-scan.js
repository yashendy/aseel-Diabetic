// js/meals-scan.js - barcode button for the food library in meals.html.
// It only fills the library search box with the barcode (meals.js matches the `barcode` field of food items).
// If nothing in the library has that barcode, it shows a public Open Food Facts hint (info only, never saved).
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
    info.textContent = r
      ? `غير موجود في مكتبتنا. Open Food Facts: ${r.name || 'بدون اسم'}${r.carbs100g != null ? `، كربوهيدرات ${r.carbs100g} جم لكل 100 جم` : ''}. للعلم فقط، تحقق من الملصق ولا يُحفظ تلقائياً.`
      : 'غير موجود في المكتبة ولا في Open Food Facts.';
  } catch { info.textContent = 'غير موجود في المكتبة (تعذر البحث العام).'; }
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
