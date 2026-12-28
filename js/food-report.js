// بلاغ ولي الأمر عن صنف موجود في المكتبة (قيمة غلط، GI ناقص، مسببات، صورة).
// يُخزَّن في نفس مجموعة foodRequests بـ type = 'report'، ويراه الأدمن وأخصائي التغذية في لوحة الطلبات.
export const REPORT_REASONS = {
  'wrong-value': 'قيمة غذائية غلط',
  'no-gi': 'مؤشر GI ناقص أو غلط',
  'allergens': 'المسببات غلط أو ناقصة',
  'image': 'الصورة غلط',
  'other': 'شيء آخر'
};

export function buildReportPayload({ food, reason, note, user, childId, now }) {
  if (!food || !food.id || !food.name) throw new Error('الصنف غير معروف');
  if (!Object.prototype.hasOwnProperty.call(REPORT_REASONS, reason)) throw new Error('اختر سبب البلاغ');
  return {
    type: 'report',
    foodId: String(food.id),
    reason,
    name: String(food.name).slice(0, 120),
    notes: String(note || '').trim().slice(0, 500),
    status: 'pending',
    requestedByUid: user?.uid || 'parent',
    requestedByName: user?.displayName || user?.email || 'ولي أمر',
    childId: childId || null,
    createdAt: now
  };
}
