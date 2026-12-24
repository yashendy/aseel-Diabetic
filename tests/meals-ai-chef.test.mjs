// المساعد الذكي نُقل حرفيًا من meals.js إلى meals-ai-chef.js: نتأكد من الربط وأن لا شيء تكرر أو ضاع.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const meals = read('../js/meals.js');
const chef = read('../js/meals-ai-chef.js');
const html = read('../meals.html');

const MOVED = ['detectAndSyncSlotFromText', 'getChildFavoritesAndPopularNames', 'getActiveMealSlotContext',
  'buildMealChefSystemPrompt', 'callMealGeminiCloud', 'parseMealAiResponse', 'handleMealAiUserPrompt',
  'applyAiOptionToMealTable', 'buildLocalMealChefFallback', 'mealGuardDose', 'initMealAiChef'];

test('دوال المساعد الذكي موجودة في الملف الجديد وغير مكررة في meals.js', () => {
  for (const fn of MOVED) {
    assert.match(chef, new RegExp(`function ${fn}\\(`), fn + ' في الملف الجديد');
    assert.doesNotMatch(meals, new RegExp(`function ${fn}\\(`), fn + ' لا تُعرّف في meals.js');
  }
  assert.match(chef, /export function initMealAiChef\(/);
  assert.match(chef, /export function setupMealAiChef\(/);
});

test('meals.js يمرر الحالة والدوال المطلوبة قبل تهيئة المساعد', () => {
  assert.match(meals, /import \{ setupMealAiChef, initMealAiChef \} from '\.\/meals-ai-chef\.js\?v=\d+'/);
  const i = meals.indexOf('setupMealAiChef({ state, els, $, getSlotLabel, renderMealTable, updateMealTotals });');
  const j = meals.indexOf('initMealAiChef();');
  assert.ok(i > 0 && j > i, 'setup قبل init');
  // الملف الجديد يستخدم هذه الستة فقط من meals.js
  assert.match(chef, /let state, els, \$, getSlotLabel, renderMealTable, updateMealTotals;/);
});

test('لا يستورد الملف الجديد من meals.js (لا دورة استيراد)', () => {
  assert.doesNotMatch(chef, /from ['"]\.\/meals\.js/);
});

test('مفتاح Gemini القديم ما زال يُنظَّف، والاستدعاء عبر الدالة الآمنة askGemini فقط', () => {
  assert.match(chef, /localStorage\.removeItem\('aseel_gemini_key'\)/);
  assert.match(chef, /httpsCallable\(getFunctions\(app, 'europe-west1'\), 'askGemini'/);
  assert.doesNotMatch(chef + meals, /generativelanguage\.googleapis\.com/);
});

test('meals.html يحمّل meals.js فقط، والملف الجديد يُحمَّل بالاستيراد', () => {
  assert.equal((html.match(/js\/meals\.js\?v=/g) || []).length, 1);
  assert.doesNotMatch(html, /meals-ai-chef/);
});

test('حساب الجرعة لم يُنقل: لا calcBolus ولا calcIOB داخل ملف المساعد', () => {
  assert.doesNotMatch(chef, /import[^;]*\b(calcBolus|calcIOB)\b/);
});

// ── شخصية المساعد (محادثة طبيعية): نغيّر الأسلوب بدون ما نلمس حدود السلامة ولا عقد الـJSON مع الواجهة ──
test('البروموت: أسلوب طبيعي ومبادر، وحدود السلامة كما هي', () => {
  const src = fs.readFileSync(new URL('../js/meals-ai-chef.js', import.meta.url), 'utf8');
  const a = src.indexOf('function buildMealChefSystemPrompt');
  const prompt = src.slice(a, src.indexOf('function mealGuardDose', a));
  assert.match(prompt, /العامية المصرية/);
  assert.match(prompt, /سؤال واحد بس/);
  assert.doesNotMatch(prompt, /ممنوع\*\* أن تعطيه وجبة|المرحلة الأولى|المرحلة الثانية/, 'لا مراحل إلزامية');
  assert.match(prompt, /ولا بتذكر جرعات أنسولين ولا وحدات أبدًا/);
  assert.match(prompt, /مكتبة الأصناف الموجودة تحت فقط/);
  assert.match(prompt, /مش بتقول إنك بتدوّر على الإنترنت/);
  assert.doesNotMatch(prompt, /قلل الكارب والجرعة/, 'لا ذكر جرعة في أزرار الردود');
});

test('البروموت: عقد الـJSON مع الواجهة لم يتغير (autoApply, replaceExisting, replies, options, qty/unitLabel/gramsPerUnit)', () => {
  const src = fs.readFileSync(new URL('../js/meals-ai-chef.js', import.meta.url), 'utf8');
  for (const k of ['"autoApply": false', '"replaceExisting": true', '"replies": [', '"options": []', '"qty"', '"unitLabel"', '"gramsPerUnit"']) {
    assert.ok(src.includes(k), k);
  }
});

test('سياق المحادثة: آخر 10 رسائل بحد 1500 حرف للسابقة، ضمن حدود الخادم (36000 إجمالًا)', () => {
  const src = fs.readFileSync(new URL('../js/meals-ai-chef.js', import.meta.url), 'utf8');
  assert.match(src, /_mealAiHistory\.slice\(-10\)/);
  assert.match(src, /String\(h\.text \|\| ''\)\.slice\(0, 1500\)/);
  const maxTotal = 10 * 1500 + 5500 + 10000;   // تاريخ + آخر رسالة + أقصى system
  assert.ok(maxTotal <= 36000, String(maxTotal));
});
