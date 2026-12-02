import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { hasBarcode, isValidBarcode, normalizeBarcode, offToInfo, libraryToInfo, sourceLabel, lookupOpenFoodFacts } from '../js/barcode.js';

const require = createRequire(import.meta.url);

test('isValidBarcode accepts real EAN-13 and rejects bad check digit', () => {
  assert.equal(isValidBarcode('6281007032261'), true);
  assert.equal(isValidBarcode('6271002103011'), true);
  assert.equal(isValidBarcode('6281007032262'), false);
  assert.equal(isValidBarcode('123'), false);
  assert.equal(normalizeBarcode(' 628-100 7032261 '), '6281007032261');
});

test('offToInfo widens the OFF result and keeps missing values null', () => {
  const i = offToInfo('6281007032261', { product_name: 'Almarai milk', brands: 'Almarai,Other', nutriments: { carbohydrates_100g: 5.12, 'energy-kcal_100g': 62, proteins_100g: '3.04', fat_100g: 3.28 } });
  assert.deepEqual(i, { code: '6281007032261', name: 'Almarai milk', brand: 'Almarai', carbs100g: 5.12, kcal100g: 62, protein100g: 3.04, fat100g: 3.28, fiber100g: null });
  const e = offToInfo('1', {});
  assert.equal(e.name, ''); assert.equal(e.carbs100g, null); assert.equal(e.kcal100g, null);
});

test('libraryToInfo maps a library item including source and verified', () => {
  const i = libraryToInfo({ name: 'x', brand: 'KDD', barcode: '6271002103011', source: 'import', verified: false, per100: { carbs_g: 5, cal_kcal: 60, protein_g: 3, fat_g: 3, fiber_g: 0 } });
  assert.equal(i.code, '6271002103011'); assert.equal(i.brand, 'KDD'); assert.equal(i.kcal100g, 60); assert.equal(i.verified, false);
  assert.match(i.source, /Open Food Facts/);
  assert.equal(libraryToInfo({ verified: true, per100: {} }).verified, true);
  assert.equal(sourceLabel('usda'), 'USDA');
});

test('lookupOpenFoodFacts sends only the barcode and returns widened info', async () => {
  let called = null;
  const f = async url => { called = url; return { ok: true, json: async () => ({ status: 1, product: { product_name: 'P', brands: 'B', nutriments: { carbohydrates_100g: 10 } } }) }; };
  const r = await lookupOpenFoodFacts('6281007032261', f);
  assert.equal(called, 'https://world.openfoodfacts.org/api/v2/product/6281007032261.json?fields=product_name,brands,nutriments');
  assert.equal(r.brand, 'B'); assert.equal(r.carbs100g, 10);
  assert.equal(await lookupOpenFoodFacts('123', f), null);
});

// ---- bundled ZXing can read an EAN-13 (the iPhone fallback) ----
const L = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
const G = ['0100111','0110011','0011011','0100001','0011101','0111001','0000101','0010001','0001001','0010111'];
const R = ['1110010','1100110','1101100','1000010','1011100','1001110','1010000','1000100','1001000','1110100'];
const PAR = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
function ean13Modules(code) {
  const d = code.split('').map(Number); const p = PAR[d[0]];
  let m = '101';
  for (let i = 0; i < 6; i++) m += (p[i] === 'L' ? L : G)[d[i + 1]];
  m += '01010';
  for (let i = 0; i < 6; i++) m += R[d[i + 7]];
  return m + '101';
}
test('bundled ZXing decodes an EAN-13 image', () => {
  const fs = require('node:fs'), vm = require('node:vm');
  const src0 = ['part1', 'part2'].map(n => fs.readFileSync(new URL('../js/vendor/zxing-library.' + n + '.js', import.meta.url), 'utf8')).join('');
  const sb = { self: {}, window: {} }; sb.globalThis = sb; vm.createContext(sb); vm.runInContext(src0, sb);
  const ZX = sb.ZXing || sb.window.ZXing || sb.self.ZXing;
  const code = '6281007032261', scale = 3, quiet = 12, h = 120;
  const mods = '0'.repeat(quiet) + ean13Modules(code) + '0'.repeat(quiet);
  const w = mods.length * scale;
  const px = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[y * w + x] = mods[Math.floor(x / scale)] === '1' ? 0 : 255;
  const src = new ZX.RGBLuminanceSource(px, w, h);
  const bmp = new ZX.BinaryBitmap(new ZX.HybridBinarizer(src));
  const hints = new Map(); hints.set(ZX.DecodeHintType.POSSIBLE_FORMATS, [ZX.BarcodeFormat.EAN_13, ZX.BarcodeFormat.EAN_8, ZX.BarcodeFormat.UPC_A]);
  const res = new ZX.MultiFormatReader(); res.setHints(hints);
  assert.equal(res.decode(bmp).getText(), code);
});

test('scan flow switches the library to the all tab before filtering', () => {
  const src = require('node:fs').readFileSync(new URL('../js/meals-scan.js', import.meta.url), 'utf8');
  assert.match(src, /#libTabs \.lib-tab\[data-tab="all"\]/);
  assert.ok(src.indexOf('allTab.click()') < src.indexOf("box.value = code"));
});

test('hasBarcode matches the main barcode and the extra barcodes array', () => {
  const item = { barcode: '6291003085871', barcodes: ['6291003085864'] };
  assert.equal(hasBarcode(item, '6291003085871'), true);
  assert.equal(hasBarcode(item, '6291003085864'), true);
  assert.equal(hasBarcode(item, '6291003085000'), false);
  assert.equal(hasBarcode({ barcode: '6291003085871' }, '6291003085864'), false);
  assert.equal(hasBarcode(null, '1'), false);
});
test('meals-scan looks up barcodes with array-contains', () => {
  const src = require('node:fs').readFileSync(new URL('../js/meals-scan.js', import.meta.url), 'utf8');
  assert.match(src, /where\('barcodes', 'array-contains', code\)/);
});
