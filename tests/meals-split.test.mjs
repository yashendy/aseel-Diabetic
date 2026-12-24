// تقسيم meals.js (الخطوة 3): الجرعة والمكتبة والسجلات والحفظ نُقلت حرفيًا إلى meals-dose/library/logs/save.
// هذه الاختبارات تثبّت أن الأربعة موجودة في أماكنها، وأن الربط بلا دوائر استيراد، وأن الصفحة الأم لا تحمل نسخة مكررة.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rd = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const main = rd('../js/meals.js');
const mods = {
  dose: rd('../js/meals-dose.js'),
  lib: rd('../js/meals-library.js'),
  logs: rd('../js/meals-logs.js'),
  save: rd('../js/meals-save.js'),
};
const html = rd('../meals.html');

const MOVED = {
  dose: ['calculateBolus', 'resetManualDose', 'updateSplitBolusCalculations'],
  lib: ['fetchFoodLibrary', 'renderLibrary', 'toggleFavorite', 'addItemToMeal', 'itemMacros', 'renderMealTable', 'updateMealTotals', 'libCardHtml', 'takeLibSel', 'libRefreshCard'],
  logs: ['latestByWhen', 'autoFetchPreMeasurement', 'loadTodayMeals', 'deleteMeal'],
  save: ['showPostMealReminder', 'initMealSave'],
};

test('كل دالة منقولة معرّفة في ملفها الجديد وغير معرّفة في meals.js', () => {
  for (const [k, names] of Object.entries(MOVED)) {
    for (const n of names) {
      const def = new RegExp(`^(export )?((async )?function|const|let) ${n}\\b`, 'm');
      assert.match(mods[k], def, `${n} في ملف ${k}`);
      assert.doesNotMatch(main, new RegExp(`^(export )?((async )?function|const|let) ${n}\\b`, 'm'), `${n} لا يتكرر في meals.js`);
    }
  }
});

test('meals.js يستدعي setup لكل ملف قبل initMealSave، ولا يوجد onclick الحفظ مباشرة فيه', () => {
  const order = ['setupMealsDose(', 'setupMealsLibrary(', 'setupMealsLogs(', 'setupMealsSave(', 'initMealSave();'];
  let last = -1;
  for (const call of order) {
    const i = main.indexOf(call, main.indexOf('// 6-9.'));
    assert.ok(i > last, `${call} بالترتيب`);
    last = i;
  }
  assert.doesNotMatch(main, /els\.btnSaveMeal\.onclick\s*=/);
  assert.match(mods.save, /els\.btnSaveMeal\.onclick = async \(\) => \{/);
});

test('لا دوائر استيراد: لا ملف منقول يستورد من meals.js ولا ترتيب الاعتماد معكوس', () => {
  for (const [k, t] of Object.entries(mods)) assert.doesNotMatch(t, /from '\.\/meals\.js/, k);
  assert.doesNotMatch(mods.dose, /meals-(library|logs|save)\.js/);
  assert.doesNotMatch(mods.lib, /meals-(logs|save)\.js/);
  assert.doesNotMatch(mods.logs, /meals-(library|save)\.js/);
  assert.doesNotMatch(mods.save, /meals-(dose)\.js/);
});

test('كل اسم تحتاجه الملفات الجديدة من meals.js يصلها عبر ctx ومعرّف في meals.js', () => {
  for (const [k, setup] of [['dose', 'setupMealsDose'], ['lib', 'setupMealsLibrary'], ['logs', 'setupMealsLogs'], ['save', 'setupMealsSave']]) {
    const m = mods[k].match(new RegExp(`export function ${setup}\\(ctx\\) \\{ \\(\\{ ([^}]*) \\} = ctx\\); \\}`));
    assert.ok(m, `${setup} موجودة`);
    const names = m[1].split(',').map((s) => s.trim());
    const call = main.match(new RegExp(`${setup}\\(\\{ ([^}]*) \\}\\);`));
    assert.ok(call, `${setup} تُستدعى في meals.js`);
    assert.deepEqual(call[1].split(',').map((s) => s.trim()), names, `ctx ${k}`);
    for (const n of names) {
      assert.match(main, new RegExp(`^(export )?(const|let|var|function|async function) ${n.replace('$', '\\$')}(?![\\w$])`, 'm'), `${n} معرّف في meals.js`);
    }
  }
});

test('الحفظ يظل يمر عبر itemMacros وloadTodayMeals وlatestByWhen كما كان، ولا يستورد calcBolus جديدًا', () => {
  assert.match(mods.save, /import \{ itemMacros \} from '\.\/meals-library\.js/);
  assert.match(mods.save, /import \{ latestByWhen, loadTodayMeals \} from '\.\/meals-logs\.js/);
  assert.doesNotMatch(mods.save, /calcBolus\b/);
});

test('meals.html يحمّل meals.js فقط، والمساعد الذكي لا يزال منفصلًا', () => {
  assert.equal((html.match(/js\/meals\.js\?v=/g) || []).length, 1);
  assert.doesNotMatch(html, /meals-(dose|library|logs|save)/);
  assert.match(main, /from '\.\/meals-ai-chef\.js/);
});
