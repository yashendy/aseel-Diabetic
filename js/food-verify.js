// js/food-verify.js — شروط جاهزية الصنف للتوثيق (دالة صرفة قابلة للاختبار).
// التوثيق يعني «روجعت القيم مع مصدر موثوق»؛ لا يصح على صنف ناقص الحقول.
// تُرجع قائمة أسباب بالعربية؛ فارغة = جاهز.
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export function verifyBlockers(food) {
  const f = food || {};
  const p = f.per100 || {};
  const out = [];
  if (!String(f.name || '').trim()) out.push('الاسم مفقود');
  if (!String(f.category || '').trim()) out.push('الفئة مفقودة');
  if (!String(f.kind || '').trim()) out.push('نوع الصنف (kind) مفقود');
  if (!String(f.source || '').trim()) out.push('المصدر مفقود');
  const missing = [['carbs_g', 'الكارب'], ['fiber_g', 'الألياف'], ['protein_g', 'البروتين'], ['fat_g', 'الدهون'], ['cal_kcal', 'السعرات']]
    .filter(([k]) => !isNum(p[k])).map(([, n]) => n);
  if (missing.length) out.push('قيم ناقصة: ' + missing.join('، '));
  if (!Array.isArray(f.units) || f.units.length === 0) out.push('لا توجد وحدة منزلية');
  if (!Array.isArray(f.allergens)) out.push('حقل مسببات الحساسية غير مسجّل');
  return out;
}
