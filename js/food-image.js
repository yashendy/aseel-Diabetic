// js/food-image.js — اختيار صورة الصنف للعرض: المصغّرة أولاً في القوائم، والأصلية احتياطاً
import { safeUrl } from './food-utils.js';

// يرجع { src, fallback }: src هو ما يُعرض أولاً، وfallback ما يُجرَّب لو فشل التحميل.
// الصورة المصغّرة قد تكون رابط Storage أو data URL قديماً؛ كلاهما يمر عبر safeUrl.
export function pickFoodImages(f) {
  const full = safeUrl(f?.image?.url) || safeUrl(f?.imageUrl);
  const thumb = safeUrl(f?.image?.thumb);
  const src = thumb || full;
  const fallback = src === thumb ? full : thumb;
  return { src, fallback: fallback && fallback !== src ? fallback : '' };
}
