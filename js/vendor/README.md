# Vendored libraries

## zxing-library.min.js
- Package: @zxing/library 0.21.3 (ZXing TypeScript port), file `umd/index.min.js` from the npm tarball, unmodified.
- License: Apache-2.0 (see zxing-library.LICENSE.txt; the npm package.json lists MIT). Both are permissive.
- Used only by js/barcode.js as a fallback to read EAN/UPC barcodes from the camera when the browser has no
  `BarcodeDetector` (iPhone Safari / Chrome on iOS). It is loaded from this site only, on demand.
- It runs fully in the browser. It makes no network requests and sends no data anywhere.
