// js/meals-scan.js - barcode button for the food library in meals.html.
// After a scan (or a typed number) it shows an info card: the library item (name, brand, per 100 g values, source,
// verified) or, when the library has no such barcode, the Open Food Facts result marked unverified.
// Only the barcode number is sent to Open Food Facts. Nothing is saved unless the user presses "send as request",
// which creates a PENDING request in the existing foodRequests flow. Scanning works on iPhone through js/vendor/zxing.
import { auth, db } from './firebase-config.js';
import { collection, addDoc, serverTimestamp, query, where, limit, getDocs } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { isValidBarcode, normalizeBarcode, scan, scannerSupported, lookupOpenFoodFacts, libraryToInfo } from './barcode.js';

const $ = id => document.getElementById(id);
let session = null;

function closeScan() { try { session?.stop(); } catch { /* ignore */ } session = null; $('scanBox').style.display = 'none'; }

function cardEl() {
  let c = $('scanCard');
  if (!c) {
    c = document.createElement('div'); c.id = 'scanCard';
    c.style.cssText = 'display:none;margin-bottom:8px;padding:10px;border:1px solid #cbd5e1;border-radius:10px;background:#f8fafc;font-size:13px;line-height:1.7';
    $('scanBox').insertAdjacentElement('afterend', c);
  }
  return c;
}
const fmt = (v, unit) => v === null || v === undefined ? '-' : `${Math.round(v * 10) / 10}${unit}`;

// info: {code,name,brand,carbs100g,kcal100g,protein100g,fat100g,fiber100g, source, verified}
function showCard(info, { fromLibrary, onAdd, onRequest }) {
  const c = cardEl(); c.textContent = '';
  const row = (txt, bold) => { const d = document.createElement('div'); d.textContent = txt; if (bold) d.style.fontWeight = '700'; c.appendChild(d); return d; };
  row(info.name || '(بدون اسم)', true);
  row(`الماركة: ${info.brand || '-'}    الباركود: ${info.code}`);
  row(`لكل 100 جم: كربوهيدرات ${fmt(info.carbs100g, ' جم')} | سعرات ${fmt(info.kcal100g, '')} | بروتين ${fmt(info.protein100g, ' جم')} | دهون ${fmt(info.fat100g, ' جم')} | ألياف ${fmt(info.fiber100g, ' جم')}`);
  row(fromLibrary ? `المصدر: ${info.source} | ${info.verified ? 'موثّق ✔' : 'غير موثّق'}` : 'المصدر: Open Food Facts | غير موثّق، راجع القيم مع العبوة');
  const bar = document.createElement('div'); bar.style.cssText = 'display:flex;gap:8px;margin-top:6px;flex-wrap:wrap';
  const btn = (t, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn secondary sm'; b.textContent = t; b.onclick = () => fn(b); bar.appendChild(b); };
  if (fromLibrary && onAdd) btn('إضافة للوجبة', onAdd);
  if (!fromLibrary && onRequest) btn('إرسال كطلب للمكتبة', onRequest);
  btn('إغلاق', () => { c.style.display = 'none'; });
  c.appendChild(bar); c.style.display = 'block';
}

async function findLibraryItem(code) {
  const col = collection(db, 'admin', 'global', 'foodItems');
  let snap = await getDocs(query(col, where('barcode', '==', code), limit(1)));
  if (snap.empty) snap = await getDocs(query(col, where('barcodes', 'array-contains', code), limit(1)));  // extra codes (box / bag)
  if (snap.empty) return null;
  return { id: snap.docs[0].id, data: snap.docs[0].data() };
}

async function applyCode(raw) {
  const code = normalizeBarcode(raw);
  const info = $('scanInfo');
  if (!isValidBarcode(code)) { info.textContent = 'رقم الباركود غير صحيح'; return; }
  // The library list only shows foods on the "all" tab. On favorites / most-used / presets the scanned item is not in the
  // list, so the card's add button found nothing and added nothing. Switch to "all" first (this also re-renders the list).
  const allTab = document.querySelector('#libTabs .lib-tab[data-tab="all"]');
  if (allTab && !allTab.classList.contains('active')) allTab.click();
  const box = $('searchBox');
  box.value = code;
  box.dispatchEvent(new Event('input'));   // meals.js re-renders the list
  closeScan();
  info.textContent = 'جاري البحث عن ' + code + '...';
  try {
    const hit = await findLibraryItem(code);
    if (hit) {
      info.textContent = 'موجود في المكتبة.';
      // The list search matches the main barcode only. When the scanned code is an extra one, search by the main code so the item is listed.
      if (hit.data.barcode && hit.data.barcode !== code) { box.value = hit.data.barcode; box.dispatchEvent(new Event('input')); }
      showCard(libraryToInfo({ ...hit.data, barcode: code }), {
        fromLibrary: true,
        onAdd: b => {
          const add = document.querySelector(`#itemsGrid [data-id="${CSS.escape(hit.id)}"] button[data-act="add"]`);
          if (add) { add.click(); b.disabled = true; b.textContent = 'تمت الإضافة'; } else { info.textContent = 'تعذر إضافة الصنف من هنا. اضغط زر الإضافة على الصنف في القائمة بالأسفل.'; }
        }
      });
      return;
    }
  } catch { /* fall through to Open Food Facts */ }
  info.textContent = 'غير موجود في المكتبة. جاري البحث في Open Food Facts...';
  try {
    const r = await lookupOpenFoodFacts(code);
    if (!r || !r.name) { info.textContent = 'غير موجود في المكتبة ولا في Open Food Facts.'; $('scanCard') && ($('scanCard').style.display = 'none'); return; }
    info.textContent = 'غير موجود في المكتبة.';
    showCard(r, { fromLibrary: false, onRequest: b => sendRequest(r, b, info) });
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
    session?.stop();
    session = scan($('scanVideo'));
    const code = await session.promise;
    if (code) await applyCode(code);
  } catch (e) { $('scanVideo').style.display = 'none'; $('scanInfo').textContent = 'تعذر تشغيل الكاميرا (تأكد من الإذن)، اكتب الرقم.'; }
});
$('scanGo')?.addEventListener('click', () => applyCode($('scanManual').value));
$('scanStop')?.addEventListener('click', closeScan);
