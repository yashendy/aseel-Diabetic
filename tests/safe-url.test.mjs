import test from 'node:test';
import assert from 'node:assert/strict';
import { safeUrl } from '../js/food-utils.js';
test('safeUrl accepts https and raster data urls', () => {
  assert.equal(safeUrl('https://a.com/x.png'), 'https://a.com/x.png');
  assert.ok(safeUrl('data:image/png;base64,AAA'));
  assert.ok(safeUrl('data:image/jpeg;base64,AAA'));
  assert.ok(safeUrl('data:image/webp;base64,AAA'));
  assert.ok(safeUrl('data:image/gif;base64,AAA'));
  assert.equal(safeUrl('./img/a.png'), './img/a.png');
});
test('safeUrl rejects http, svg, javascript, protocol-relative', () => {
  for (const u of ['http://a.com/x.png', 'data:image/svg+xml,<svg/>', 'javascript:alert(1)', '//evil.com/x.png', 'data:text/html,x', '', null]) assert.equal(safeUrl(u), '');
});
