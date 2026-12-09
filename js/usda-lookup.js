// USDA FoodData Central candidates (staged for admin review). Pure helpers, no network and no Firestore here.
// The admin form calls the admin-only searchUsdaFood function, shows candidates, and only fills the form on click.
// Nothing is saved until the admin presses save; verified stays OFF.

export function candidateNote(c) {
  return `USDA FoodData Central #${Number(c.fdcId)} (${String(c.dataType || '')}). ${String(c.url || '')}`;
}

// Form values for a chosen candidate. Never sets verified.
export function candidateToForm(c) {
  const p = c.per100 || {};
  return {
    name: String(c.description || ''),
    per100: { carbs_g: p.carbs_g ?? null, fiber_g: p.fiber_g ?? null, protein_g: p.protein_g ?? null, fat_g: p.fat_g ?? null, cal_kcal: p.cal_kcal ?? null },
    source: 'usda',
    verified: false,
    notes: candidateNote(c),
  };
}

export function candidateSummary(c) {
  const p = c.per100 || {};
  const v = x => (x === null || x === undefined ? '؟' : x);
  const bits = [`كارب ${v(p.carbs_g)}`, `ألياف ${v(p.fiber_g)}`, `بروتين ${v(p.protein_g)}`, `دهون ${v(p.fat_g)}`, `${v(p.cal_kcal)} kcal`];
  return bits.join(' · ') + ' (لكل 100)';
}
