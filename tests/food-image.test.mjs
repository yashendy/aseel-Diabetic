import test from 'node:test';
import assert from 'node:assert/strict';
import { pickFoodImages } from '../js/food-image.js';

const FULL = 'https://firebasestorage.googleapis.com/v0/b/x/o/food-items%2Fa%2Fmain.jpg?alt=media&token=1';
const THUMB = 'https://firebasestorage.googleapis.com/v0/b/x/o/food-items%2Fa%2Fthumb.jpg?alt=media&token=2';
const DATA = 'data:image/jpeg;base64,AAAA';

test('المصغّرة أولاً والأصلية احتياطاً', () => {
  assert.deepEqual(pickFoodImages({ image: { url: FULL, thumb: THUMB } }), { src: THUMB, fallback: FULL });
});
test('بدون مصغّرة: الأصلية ولا احتياطي', () => {
  assert.deepEqual(pickFoodImages({ image: { url: FULL } }), { src: FULL, fallback: '' });
});
test('مصغّرة قديمة data URL تعمل كما هي', () => {
  assert.deepEqual(pickFoodImages({ image: { url: FULL, thumb: DATA } }), { src: DATA, fallback: FULL });
});
test('مصغّرة فقط بدون أصلية', () => {
  assert.deepEqual(pickFoodImages({ image: { thumb: THUMB } }), { src: THUMB, fallback: '' });
});
test('روابط غير آمنة تُتجاهل وimageUrl القديم مدعوم', () => {
  assert.deepEqual(pickFoodImages({ image: { url: 'javascript:alert(1)', thumb: 'http://x/y.jpg' } }), { src: '', fallback: '' });
  assert.deepEqual(pickFoodImages({ imageUrl: FULL }), { src: FULL, fallback: '' });
  assert.deepEqual(pickFoodImages({}), { src: '', fallback: '' });
  assert.deepEqual(pickFoodImages(null), { src: '', fallback: '' });
});
