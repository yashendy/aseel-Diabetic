// USDA candidate staging: never verified, FDC id kept in notes. node tests/usda-lookup.test.mjs
import assert from 'node:assert/strict';
import { candidateToForm, candidateNote, candidateSummary } from '../js/usda-lookup.js';
const c = { fdcId: 170, description: 'Cheese, cheddar', dataType: 'SR Legacy', url: 'https://fdc.nal.usda.gov/food-details/170/nutrients', per100: { carbs_g: 1.3, fiber_g: 0, protein_g: 24.9, fat_g: 33.1, cal_kcal: null } };
let n = 0; const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error('✗', name, e.message); process.exitCode = 1; } };
t('never verified, source usda', () => { const f = candidateToForm(c); assert.equal(f.verified, false); assert.equal(f.source, 'usda'); });
t('FDC id and url in notes', () => { assert.ok(candidateNote(c).includes('#170') && candidateNote(c).includes('fdc.nal.usda.gov')); });
t('missing kcal stays null (not guessed)', () => { assert.equal(candidateToForm(c).per100.cal_kcal, null); });
t('summary marks unknown', () => { assert.ok(candidateSummary(c).includes('؟')); });
console.log(`${n} passed`);
