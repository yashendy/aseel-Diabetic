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

// عرض طلب/بلاغ ولي الأمر في شاشة «بلاغاتي» (دالة نقية قابلة للاختبار)
export const REQUEST_STATUS = {
  pending: 'قيد المراجعة',
  resolved: 'تمت المعالجة',
  approved: 'تمت الإضافة للمكتبة',
  rejected: 'لم يُقبل'
};

export function describeRequest(r) {
  const isReport = r && r.type === 'report';
  return {
    kind: isReport ? 'بلاغ' : 'طلب إضافة',
    title: String(r?.name || ''),
    reason: isReport ? (REPORT_REASONS[r.reason] || '') : '',
    status: REQUEST_STATUS[r?.status] || REQUEST_STATUS.pending,
    done: !!r && r.status !== 'pending' && !!r.status,
    note: String(r?.adminNote || ''),
    ms: r?.createdAt?.toMillis ? r.createdAt.toMillis() : 0
  };
}

// ترتيب «بلاغاتي»: ما هو قيد المراجعة أولاً (ولي الأمر ينتظر ردّه)، ثم الأحدث
export function orderRequests(rows) {
  return [...rows].sort((a, b) => (a.done === b.done ? b.ms - a.ms : (a.done ? 1 : -1)));
}

export const RECENT_LIMIT = 5;

// يعرض أحدث `limit` عنصراً، ولا يُخفي أبداً أي عنصر قيد المراجعة
export function splitVisible(ordered, limit = RECENT_LIMIT) {
  const pending = ordered.filter(r => !r.done).length;
  const n = Math.max(limit, pending);
  return { shown: ordered.slice(0, n), hidden: ordered.slice(n) };
}
