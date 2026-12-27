// منطق صرف لخطة ترحيل kind: لا يلمس غير الأصناف التي لا تحمل kind أصلاً.
// الافتراضي في الكود هو food (food.kind || 'food')، فالكتابة لا تغيّر أي سلوك.
export function planKinds(foods) {
  const plan = [];
  for (const f of foods) {
    if (f.kind) continue; // لا نكتب فوق قيمة موجودة أبداً
    plan.push({ id: f.id, name: f.name || '', kind: f.recipe && typeof f.recipe === 'object' ? 'recipe' : 'food' });
  }
  return plan;
}
