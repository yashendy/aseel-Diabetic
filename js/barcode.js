// js/barcode.js - barcode helpers for the food library. No Firebase.
// scan(): uses the browser BarcodeDetector API (Chrome/Android, some others). If it is missing the caller
// shows manual entry.  lookupOpenFoodFacts(): public product lookup, sends ONLY the barcode number.

export const normalizeBarcode = s => String(s ?? '').replace(/\D/g, '');

// GS1 check digit for EAN-13, EAN-8, UPC-A (12 digits).
export function isValidBarcode(code) {
  const c = normalizeBarcode(code);
  if (![8, 12, 13].includes(c.length)) return false;
  const digits = c.split('').map(Number);
  const check = digits.pop();
  let sum = 0;
  for (let i = digits.length - 1, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) sum += digits[i] * w;
  return (10 - (sum % 10)) % 10 === check;
}

// An item may carry extra barcodes (box, single bag, carton) in the optional `barcodes` array besides its main `barcode`.
export function hasBarcode(item, code) {
  if (!item || !code) return false;
  return item.barcode === code || (Array.isArray(item.barcodes) && item.barcodes.includes(code));
}

export const hasNativeDetector = () => typeof window !== 'undefined' && 'BarcodeDetector' in window;
// Camera scanning works when the browser has a camera API: natively (BarcodeDetector) or through the bundled ZXing fallback (iPhone).
export const scannerSupported = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

// Loads the bundled ZXing library (same origin, js/vendor). Only runs when BarcodeDetector is missing.
let zxingPromise = null;
export function loadZXing() {
  if (typeof window !== 'undefined' && window.ZXing) return Promise.resolve(window.ZXing);
  if (!zxingPromise) {
    zxingPromise = new Promise((resolve, reject) => {
      // The library is stored as two same-origin text parts (GitHub upload size limit). Join them and load as one script.
      const parts = ['zxing-library.part1.js', 'zxing-library.part2.js'].map(n => new URL('./vendor/' + n, import.meta.url).href);
      Promise.all(parts.map(u => fetch(u).then(r => { if (!r.ok) throw new Error('zxing part ' + r.status); return r.text(); })))
        .then(txt => {
          const el = document.createElement('script');
          const url = URL.createObjectURL(new Blob([txt.join('')], { type: 'text/javascript' }));
          el.src = url;
          el.onload = () => { URL.revokeObjectURL(url); window.ZXing ? resolve(window.ZXing) : reject(new Error('zxing missing')); };
          el.onerror = () => { URL.revokeObjectURL(url); zxingPromise = null; reject(new Error('zxing load failed')); };
          document.head.appendChild(el);
        })
        .catch(e => { zxingPromise = null; reject(e); });
    });
  }
  return zxingPromise;
}

// Starts the camera in videoEl and resolves with the first valid code (or null when stopped). Call stop() to cancel.
// Uses BarcodeDetector when present, otherwise the bundled ZXing library (works on iPhone Safari and Chrome iOS).
export function scan(videoEl) {
  let stopped = false, stream = null, cancel = null;
  videoEl.setAttribute('playsinline', ''); videoEl.setAttribute('muted', ''); videoEl.muted = true;
  const stop = () => {
    stopped = true;
    try { stream?.getTracks().forEach(t => t.stop()); } catch { /* ignore */ }
    try { videoEl.srcObject = null; } catch { /* ignore */ }
    if (cancel) cancel(null);
  };
  const viaDetector = async () => {
    const det = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a'] });
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    videoEl.srcObject = stream;
    await videoEl.play();
    while (!stopped) {
      const found = await det.detect(videoEl).catch(() => []);
      for (const f of found) { const c = normalizeBarcode(f.rawValue); if (isValidBarcode(c)) { stop(); return c; } }
      await new Promise(r => setTimeout(r, 250));
    }
    return null;
  };
  const viaZXing = async () => {
    const ZX = await loadZXing();
    if (stopped) return null;
    const hints = new Map();
    hints.set(ZX.DecodeHintType.POSSIBLE_FORMATS, [ZX.BarcodeFormat.EAN_13, ZX.BarcodeFormat.EAN_8, ZX.BarcodeFormat.UPC_A]);
    hints.set(ZX.DecodeHintType.TRY_HARDER, true);
    const decoder = new ZX.MultiFormatReader();
    decoder.setHints(hints);
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    if (stopped) { stream.getTracks().forEach(t => t.stop()); return null; }
    videoEl.srcObject = stream;
    await videoEl.play();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    return new Promise((resolve, reject) => {
      cancel = resolve;
      const tick = () => {
        if (stopped) return;
        try {
          const w = videoEl.videoWidth, h = videoEl.videoHeight;
          if (w && h) {
            canvas.width = w; canvas.height = h;
            ctx.drawImage(videoEl, 0, 0, w, h);
            const rgba = ctx.getImageData(0, 0, w, h).data;
            const lum = new Uint8ClampedArray(w * h);
            for (let i = 0, j = 0; i < lum.length; i++, j += 4) lum[i] = (rgba[j] * 306 + rgba[j + 1] * 601 + rgba[j + 2] * 117) >> 10;
            try {
              const res = decoder.decode(new ZX.BinaryBitmap(new ZX.HybridBinarizer(new ZX.RGBLuminanceSource(lum, w, h))));
              const c = normalizeBarcode(res.getText());
              if (isValidBarcode(c)) { resolve(c); stop(); return; }
            } catch { /* no barcode in this frame */ }
          }
        } catch (e) { stop(); reject(e); return; }
        setTimeout(tick, 250);
      };
      tick();
    });
  };
  const promise = hasNativeDetector() ? viaDetector() : viaZXing();
  return { promise, stop };
}

// Info only (never saved automatically). Values can be missing; names can be wrong.
const num = v => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
export function offToInfo(code, product) {
  const n = product?.nutriments || {};
  const brand = String(product?.brands || '').split(',')[0].trim();
  return {
    code, name: product?.product_name || '', brand,
    carbs100g: num(n.carbohydrates_100g), kcal100g: num(n['energy-kcal_100g']),
    protein100g: num(n.proteins_100g), fat100g: num(n.fat_100g), fiber100g: num(n.fiber_100g)
  };
}
export async function lookupOpenFoodFacts(code, fetchFn = fetch) {
  const c = normalizeBarcode(code);
  if (!isValidBarcode(c)) return null;
  const url = `https://world.openfoodfacts.org/api/v2/product/${c}.json?fields=product_name,brands,nutriments`;
  const r = await fetchFn(url);
  if (!r.ok) return null;
  const j = await r.json();
  if (j.status !== 1 || !j.product) return null;
  return offToInfo(c, j.product);
}

const SOURCE_LABELS = { usda: 'USDA', import: 'Open Food Facts (استيراد)', label: 'ملصق العبوة / الشركة', manual: 'إدخال يدوي', recipe: 'وصفة', doctor: 'الطبيب', '': 'غير محدد' };
export const sourceLabel = s => SOURCE_LABELS[String(s ?? '')] ?? String(s);

// Library food item (Firestore data) -> flat info for the barcode card.
export function libraryToInfo(x) {
  const p = x?.per100 || {};
  return {
    code: normalizeBarcode(x?.barcode), name: x?.name || '', brand: x?.brand || '',
    carbs100g: num(p.carbs_g), kcal100g: num(p.cal_kcal), protein100g: num(p.protein_g), fat100g: num(p.fat_g), fiber100g: num(p.fiber_g),
    source: sourceLabel(x?.source), verified: x?.verified === true
  };
}
