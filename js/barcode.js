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

export const scannerSupported = () => typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;

// Starts the camera in videoEl and resolves with the first valid code. Call stop() to cancel.
export function scan(videoEl) {
  let stopped = false, stream = null;
  const stop = () => { stopped = true; try { stream?.getTracks().forEach(t => t.stop()); } catch { /* ignore */ } videoEl.srcObject = null; };
  const promise = (async () => {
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
  })();
  return { promise, stop };
}

// Info only (never saved automatically). Per-100g carbs may be missing; names can be wrong.
export async function lookupOpenFoodFacts(code, fetchFn = fetch) {
  const c = normalizeBarcode(code);
  if (!isValidBarcode(c)) return null;
  const url = `https://world.openfoodfacts.org/api/v2/product/${c}.json?fields=product_name,nutriments`;
  const r = await fetchFn(url);
  if (!r.ok) return null;
  const j = await r.json();
  if (j.status !== 1 || !j.product) return null;
  const carbs = Number(j.product.nutriments?.carbohydrates_100g);
  return { code: c, name: j.product.product_name || '', carbs100g: Number.isFinite(carbs) ? carbs : null };
}
