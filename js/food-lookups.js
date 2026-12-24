// js/food-lookups.js
// بحث الباركود (Open Food Facts) وبحث USDA في نموذج صنف الأدمن: نُقلا حرفيًا من js/food-items.js بلا تغيير في المنطق.
// الفرق الوحيد أن كل كتلة صارت دالة مُصدَّرة تستقبل مساعدات الصفحة ($ و setVal و ensureOption)، ويستدعيها food-items.js في نفس مكانها القديم.
// لا يحفظ أي منهما شيئًا: يملأ النموذج فقط والأدمن يراجع ثم يحفظ.
import { app } from './firebase-config.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/12.1.0/firebase-functions.js';
import { candidateToForm, candidateSummary } from './usda-lookup.js';
import { isValidBarcode, normalizeBarcode, scan, scannerSupported, lookupOpenFoodFacts } from './barcode.js';

// ===== Barcode -> Open Food Facts prefill (admin form). Only the barcode number leaves the device.
// Fills name / carbs per 100 g / barcode, marks source 'import' and verified OFF. Never saves: the admin reviews and presses save.
export function initBarcodeFetch({ $, setVal, ensureOption }) {
  const info = $('offInfo'); if (!info) return;
  let session = null;
  const stopScan = () => { try { session?.stop(); } catch { /* ignore */ } session = null; $('offVideo').style.display = 'none'; };
  const fire = id => $(id).dispatchEvent(new Event('input', { bubbles: true }));
  async function fetchAndFill(raw) {
    const code = normalizeBarcode(raw);
    if (!isValidBarcode(code)) { info.textContent = 'رقم الباركود غير صحيح'; return; }
    $('barcode').value = code;
    info.textContent = 'جاري البحث في Open Food Facts...';
    let r;
    try { r = await lookupOpenFoodFacts(code); } catch { info.textContent = 'تعذر الاتصال بـ Open Food Facts'; return; }
    if (!r || !r.name) { info.textContent = 'غير موجود في Open Food Facts. أدخل البيانات يدوياً.'; return; }
    if ($('name').value.trim() && !confirm('استبدال الاسم والكربوهيدرات بقيم Open Food Facts؟')) { info.textContent = 'لم يتغير شيء'; return; }
    setVal('name', r.name); fire('name');
    if (r.carbs100g != null) { setVal('carbs_g', r.carbs100g); fire('carbs_g'); }
    ensureOption($('source'), 'import', 'استيراد خارجي'); $('source').value = 'import';
    $('verified').checked = false;
    info.textContent = `تم الملء من Open Food Facts (غير موثّق)${r.carbs100g == null ? '، الكربوهيدرات غير متوفرة فأدخلها يدوياً' : ''}. راجع القيم مع ملصق العبوة ثم احفظ.`;
  }
  $('btnBarcodeFetch').onclick = () => fetchAndFill($('barcode').value);
  $('barcode').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); fetchAndFill($('barcode').value); } });
  $('btnBarcodeScan').onclick = async () => {
    if (session) { stopScan(); return; }
    if (!scannerSupported()) { info.textContent = 'الكاميرا غير مدعومة هنا، اكتب الرقم.'; return; }
    $('offVideo').style.display = 'block'; info.textContent = '';
    try { session = scan($('offVideo')); const code = await session.promise; stopScan(); if (code) await fetchAndFill(code); }
    catch { stopScan(); info.textContent = 'تعذر تشغيل الكاميرا، اكتب الرقم.'; }
  };
  $('edit-dialog')?.addEventListener('close', stopScan);
}

// ===== USDA FoodData Central lookup (admin only, staged). The key stays on the server (searchUsdaFood).
// Candidates are listed for review; clicking one only fills the form (source usda, verified OFF, FDC id kept in notes). Never saves.
export function initUsdaLookup({ $, setVal, ensureOption }) {
  const btn = $('btnUsda'); if (!btn) return;
  const info = $('usdaInfo'), list = $('usdaList');
  const call = httpsCallable(getFunctions(app, 'europe-west1'), 'searchUsdaFood', { timeout: 25000 });
  const fire = id => $(id).dispatchEvent(new Event('input', { bubbles: true }));
  const show = (c) => {
    const f = candidateToForm(c);
    if ($('name').value.trim() && !confirm('استبدال الاسم والقيم الغذائية بقيم USDA؟ لن يُحفظ شيء قبل ضغط حفظ.')) return;
    setVal('name', f.name); fire('name');
    ['carbs_g', 'fiber_g', 'protein_g', 'fat_g', 'cal_kcal'].forEach(k => { setVal(k, f.per100[k] ?? ''); fire(k); });
    ensureOption($('source'), 'usda', 'قاعدة بيانات USDA'); $('source').value = 'usda';
    $('verified').checked = false;
    $('src-note').value = f.notes;
    info.textContent = 'تم الملء من USDA (غير موثّق). تأكد أن الصنف نفسه تماماً (النوع والعبوة) ثم احفظ، وتحقق ثم وثّق يدوياً.';
    list.innerHTML = '';
  };
  btn.onclick = async () => {
    const q = $('name').value.trim();
    if (q.length < 2) { info.textContent = 'اكتب اسم الصنف أولاً (بالإنجليزية للنتائج الأفضل).'; return; }
    info.textContent = 'جاري البحث في USDA...'; list.innerHTML = ''; btn.disabled = true;
    try {
      const out = await call({ query: q });
      const cands = out?.data?.candidates || [];
      if (!cands.length) { info.textContent = 'لا نتائج. جرّب اسماً إنجليزياً أبسط.'; return; }
      info.textContent = 'اختر الصنف المطابق تماماً (لن يُحفظ شيء تلقائياً):';
      cands.forEach(c => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost sm'; b.style.cssText = 'text-align:start;display:block;width:100%;white-space:normal';
        const t = document.createElement('div'); t.textContent = `${c.description}${c.brand ? ' — ' + c.brand : ''} [${c.dataType}]`;
        const d = document.createElement('div'); d.className = 'tiny muted'; d.textContent = candidateSummary(c) + (c.complete ? '' : ' · ناقص') + (c.serving ? ` · الحصة ${c.serving.size ?? ''}${c.serving.unit || ''}` : '');
        b.append(t, d); b.onclick = () => show(c); list.appendChild(b);
      });
    } catch (e) {
      info.textContent = e?.code === 'functions/permission-denied' ? 'للأدمن فقط.' : 'تعذر الاتصال بـ USDA الآن.';
    } finally { btn.disabled = false; }
  };
  $('edit-dialog')?.addEventListener('close', () => { list.innerHTML = ''; info.textContent = ''; $('src-note').value = ''; });
}
