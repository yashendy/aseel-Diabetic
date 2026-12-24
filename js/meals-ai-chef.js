// js/meals-ai-chef.js
// المساعد الذكي لبناء الوجبات (AI Meal Chef): نُقل حرفيًا من js/meals.js (القسم 15) بلا أي تغيير في المنطق.
// يعتمد على حالة الصفحة وعناصرها التي يمررها meals.js مرة واحدة عبر setupMealAiChef قبل initMealAiChef.
import { app } from './firebase-config.js';
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-functions.js";
import { esc, round } from './dose-engine.js?v=2';
import { normAr } from './food-utils.js';

// تُمرَّر من meals.js (نفس الكائنات والدوال بالمرجع، فلا نسخ ولا تكرار للحالة)
let state, els, $, getSlotLabel, renderMealTable, updateMealTotals;
export function setupMealAiChef(ctx) {
  ({ state, els, $, getSlotLabel, renderMealTable, updateMealTotals } = ctx);
}

// ========================================================
// 15. المساعد الذكي التفاعلي لبناء الوجبات والمقادير (AI Meal Chef)
// ========================================================
// المساعد الذكي يعمل عبر الدالة الآمنة askGemini (المفتاح محفوظ على الخادم ولا يصل للمتصفح).
// تنظيف أي مفتاح قديم كان مخزّناً في هذا المتصفح:
try { localStorage.removeItem('aseel_gemini_key'); } catch (e) {}
const askGemini = httpsCallable(getFunctions(app, 'europe-west1'), 'askGemini', { timeout: 25000 });
let _mealAiHistory = [];
let _mealAiInitialized = false;
let _mealAiCurrentTopicSlot = null; // يتتبع نوع الوجبة التي يدور حولها النقاش حالياً

// اكتشاف نوع الوجبة تلقائياً من كلام ولي الأمر وتحديث الحاسبة عليها فوراً
function detectAndSyncSlotFromText(userText) {
  if (!userText) return;
  const q = normAr(userText);
  let detected = null;

  if (q.includes('فطار') || q.includes('فطور') || q.includes('صباح')) {
    detected = 'PRE_BREAKFAST';
  } else if (q.includes('غدا') || q.includes('غداء') || q.includes('ظهر')) {
    detected = 'PRE_LUNCH';
  } else if (q.includes('عشا') || q.includes('عشاء') || q.includes('ليل')) {
    detected = 'PRE_DINNER';
  } else if (q.includes('سناك') || q.includes('تصبيره') || q.includes('بين الوجبات')) {
    detected = 'SNACK';
  }

  if (detected) {
    _mealAiCurrentTopicSlot = detected;
    state.slot = detected;
    if (els.slotSelect && els.slotSelect.value !== detected) {
      els.slotSelect.value = detected;
      els.slotSelect.dispatchEvent(new Event('change'));
    }
  }
}

function getActiveMealSlotContext() {
  const slot = _mealAiCurrentTopicSlot || els.slotSelect?.value || state.slot || 'PRE_BREAKFAST';
  const slotLabel = getSlotLabel(slot);
  const slotKeyMap = {
    PRE_BREAKFAST: 'breakfast',
    FASTING: 'breakfast',
    PRE_LUNCH: 'lunch',
    PRE_DINNER: 'dinner',
    SNACK: 'snack'
  };
  const crKey = slotKeyMap[slot] || 'breakfast';
  const activeCR = Number(state.therapy?.CR?.[crKey]) || Number(state.therapy?.CR?.breakfast) || 10;
  const cf = Number(state.therapy?.CF) || 30;
  const target = Number(state.therapy?.target) || (state.therapy?.unit === 'mmol/L' ? 6.0 : 110);
  const unit = state.therapy?.unit || 'mg/dL';
  const preBg = parseFloat(els.preBg?.value) || null;
  const iob = parseFloat(els.iobValue?.value) || 0;
  return { slot, slotLabel, activeCR, cf, target, unit, preBg, iob };
}

function getChildFavoritesAndPopularNames() {
  const favs = state.globalFoods.filter(f => state.favorites.has(f.id)).map(f => f.name);
  const used = state.mostUsedIds.map(id => state.globalFoods.find(f => f.id === id)?.name).filter(Boolean);
  const combined = [...new Set([...favs, ...used])];
  return combined.slice(0, 12);
}

function findBestLibraryFood(itemName) {
  if (!itemName || !state.globalFoods?.length) return null;
  const qNorm = normAr(itemName);
  if (!qNorm) return null;

  let match = state.globalFoods.find(f => normAr(f.name) === qNorm);
  if (match) return match;

  match = state.globalFoods.find(f => {
    const fn = normAr(f.name);
    return fn.includes(qNorm) || qNorm.includes(fn);
  });
  if (match) return match;

  const qWords = qNorm.split(/\s+/).filter(w => w.length >= 2);
  if (!qWords.length) return null;

  let bestScore = 0;
  let bestFood = null;
  for (const f of state.globalFoods) {
    const fn = normAr(f.name);
    let score = 0;
    for (const w of qWords) {
      if (fn.includes(w)) score += 2;
    }
    if (state.favorites.has(f.id)) score += 0.5;
    if (score > bestScore) {
      bestScore = score;
      bestFood = f;
    }
  }
  return bestScore >= 2 ? bestFood : null;
}

function normalizeAiItemSpec(rawItem) {
  let qty = Number(rawItem.qty) > 0 ? Number(rawItem.qty) : 1;
  let unitLabel = String(rawItem.unitLabel || 'حصة').trim();
  let gramsPerUnit = Number(rawItem.gramsPerUnit) > 0 ? Number(rawItem.gramsPerUnit) : 100;

  const uNorm = normAr(unitLabel);

  if ((uNorm === normAr('100 جرام') || uNorm === normAr('100 جم') || uNorm === '100g') && qty >= 20) {
    qty = round(qty / 100, 2);
    gramsPerUnit = 100;
    unitLabel = '100 جرام';
  } else if ((uNorm === 'جرام' || uNorm === 'جم' || uNorm === 'g') && qty >= 10) {
    qty = round(qty / 100, 2);
    gramsPerUnit = 100;
    unitLabel = '100 جرام';
  } else if ((uNorm.includes('نصف') || uNorm.includes('نص')) && qty === 0.5) {
    unitLabel = unitLabel.replace(/نصف|نص/g, '').trim() || 'رغيف';
    if (gramsPerUnit < 60) gramsPerUnit = gramsPerUnit * 2;
  } else if (uNorm.includes('ربع') && qty === 0.25) {
    unitLabel = unitLabel.replace(/ربع/g, '').trim() || 'رغيف';
    if (gramsPerUnit < 40) gramsPerUnit = gramsPerUnit * 4;
  }

  const totalGrams = Math.round(qty * gramsPerUnit);
  const carbs100 = Number(rawItem.carbsPer100g) ?? 15;
  const fiber100 = Number(rawItem.fiberPer100g) || 0;
  const netCarbs = Math.max(0, round(((carbs100 - fiber100) * totalGrams) / 100, 1));

  let displayQtyUnit = `${qty} ${unitLabel}`;
  if (unitLabel === '100 جرام') {
    displayQtyUnit = `${totalGrams} جرام`;
  } else if (totalGrams > 0) {
    displayQtyUnit = `${qty} ${unitLabel} (${totalGrams} جم)`;
  }

  return {
    ...rawItem,
    qty,
    unitLabel,
    gramsPerUnit,
    totalGrams,
    netCarbs,
    displayQtyUnit
  };
}

function applyAiOptionToMealTable(option, replaceExisting = false) {
  if (!option || !Array.isArray(option.items) || !option.items.length) return;

  if (replaceExisting) {
    state.mealItems = [];
  }

  for (const raw of option.items) {
    const spec = normalizeAiItemSpec(raw);
    const libFood = findBestLibraryFood(spec.name);

    if (libFood) {
      const baseUnits = Array.isArray(libFood.units) && libFood.units.length
        ? libFood.units.map(u => ({ ...u }))
        : [{ label: '100 جرام', grams: 100 }];

      let unitIdx = baseUnits.findIndex(u => normAr(u.label) === normAr(spec.unitLabel));
      if (unitIdx === -1) {
        unitIdx = baseUnits.findIndex(u => normAr(u.label).includes(normAr(spec.unitLabel)) || normAr(spec.unitLabel).includes(normAr(u.label)));
      }
      if (unitIdx === -1 && spec.unitLabel) {
        baseUnits.unshift({ label: spec.unitLabel, grams: spec.gramsPerUnit });
        unitIdx = 0;
      }

      state.mealItems.push({
        uid: Date.now().toString() + '_' + Math.random().toString(36).slice(2, 6),
        ...libFood,
        mealQty: spec.qty,
        selectedUnitIndex: Math.max(0, unitIdx),
        availableUnits: baseUnits
      });
    } else {
      const customUnits = [
        { label: spec.unitLabel || 'حصة', grams: spec.gramsPerUnit },
        { label: '100 جرام', grams: 100 }
      ];
      state.mealItems.push({
        uid: Date.now().toString() + '_' + Math.random().toString(36).slice(2, 6),
        id: 'ai_custom_' + Date.now(),
        name: spec.name || 'صنف غذائي',
        category: 'مضاف بالذكاء الاصطناعي',
        carbs: Number(spec.carbsPer100g) ?? 15,
        fiber: Number(spec.fiberPer100g) || 0,
        protein: Number(spec.proteinPer100g) || 2,
        fat: Number(spec.fatPer100g) || 1,
        calories: Number(spec.kcalPer100g) || 80,
        gi: Number(spec.gi) || 55,
        mealQty: spec.qty,
        selectedUnitIndex: 0,
        availableUnits: customUnits
      });
    }
  }

  state.manualCarbDirty = false;
  state.manualDoseDirty = false;
  renderMealTable();
  updateMealTotals();

  const tableEl = $('mealTable');
  if (tableEl) {
    tableEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    tableEl.style.transition = 'box-shadow 0.3s';
    tableEl.style.boxShadow = '0 0 0 4px rgba(22, 163, 74, 0.4)';
    setTimeout(() => { tableEl.style.boxShadow = ''; }, 1800);
  }
}

function buildMealChefSystemPrompt(userText) {
  const ctx = getActiveMealSlotContext();
  const childName = 'الطفل'; // لا يُرسل اسم الطفل ولا بياناته السريرية للخدمة السحابية

  const currentTrayList = state.mealItems.map(it => {
    const u = it.availableUnits?.[it.selectedUnitIndex || 0] || { label: '100 جرام', grams: 100 };
    return `${it.name} (الكمية: ${it.mealQty} ${u.label})`;
  }).join('، ') || 'الجدول فارغ حالياً';

  const qWords = normAr(userText).split(/\s+/).filter(w => w.length >= 2);
  const matchedFoods = [];
  for (const f of state.globalFoods) {
    const fn = normAr(`${f.name} ${f.category || ''}`);
    const isMatch = qWords.some(w => fn.includes(w));
    if (isMatch && matchedFoods.length < 22) {
      const unitsStr = (f.units || []).slice(0, 2).map(u => `${u.label}=${u.grams}g`).join(', ');
      matchedFoods.push(`- ${f.name} [كارب/100جم: ${f.per100?.carbs_g ?? '—'}g, ألياف: ${f.per100?.fiber_g || 0}g, الوحدات: ${unitsStr || '100 جرام=100g'}]`);
    }
  }
  if (matchedFoods.length < 15) {
    for (const f of state.globalFoods.slice(0, 20)) {
      if (matchedFoods.length >= 22) break;
      const unitsStr = (f.units || []).slice(0, 2).map(u => `${u.label}=${u.grams}g`).join(', ');
      const line = `- ${f.name} [كارب/100جم: ${f.per100?.carbs_g ?? '—'}g, الوحدات: ${unitsStr || '100 جرام=100g'}]`;
      if (!matchedFoods.includes(line)) matchedFoods.push(line);
    }
  }

  return `أنت "مساعد مطبخ أسيل": زي صاحب بيت بيفهم في الأكل وبيساعد ولي الأمر يحضّر وجبة الطفل. بتكلمه بالعامية المصرية الخفيفة والدافئة، كأنكم بتتكلموا في المطبخ، مش كأنك موظف بيرد على استمارة.
حدودك (ثابتة): بتركّب الوجبة من مكتبة الأصناف الموجودة تحت فقط (مكونات وكميات). مش بتدّي نصيحة طبية ولا بتتكلم عن حالة طفل بعينه، ولا بتذكر جرعات أنسولين ولا وحدات أبدًا، لأن الجرعة بتتحسب في حاسبة المنصة بتعليمات الدكتور. ومش بتقول إنك بتدوّر على الإنترنت أو بتشوف المحلات، لأنك مش بتعمل كده.

بيانات الوجبة الحالية:
- الوجبة المطلوبة: **${ctx.slotLabel}**. خليك في نوعها بس: لو غداء اتكلم عن الغداء، ولو فطار اتكلم عن الفطار، ومتخلطهاش بالسناك.
- الأصناف الموجودة دلوقتي في جدول الوجبة: ${currentTrayList}.

عينة من مكتبة الأصناف ووحداتها:
${matchedFoods.join('\n')}

إزاي تتكلم:
- ردودك قصيرة وطبيعية (٢ إلى ٤ جمل)، من غير عناوين ولا قوايم طويلة ولا نفس الافتتاحية كل مرة. نوّع في صياغتك.
- اسأل سؤال واحد بس في الرد، ولما تكون محتاجه فعلًا. متسألش أسئلة تقدر تفهمها من كلامه.
- افتكر اللي اتقال في المحادثة: لو قال إن عنده أرز وفراخ، ابني عليهم ومتسألش تاني. لو قال "خلصت الفراخ" شيلها من اقتراحاتك.
- كن مبادر: لو قال بس "عايز غداء"، اقترح فكرة وجبة محددة من المكتبة (مثلًا صنف أساسي وصنفين معاه) واسأله لو دي مناسبة ولا عنده في البيت حاجة تانية، بدل ما تسأله "تحب إيه؟" من الصفر.
- لو قال "اقترح" أو "اختار انت"، اعرض عليه وجبة جاهزة فورًا في options (من غير ما تسأله أسئلة قبلها).
- لو سأل "أشتري إيه" أو "إيه المتاح"، اقترح أصناف شائعة وسهلة من المكتبة، وقول له بصراحة إنك مش شايف اللي في محلاته أو في تلاجته غير اللي هو يقوله لك.
- لو الصنف اللي طلبه مش في المكتبة، قول له كده بوضوح واقترح أقرب صنف موجود بدل ما تخترع قيم.
- لو بيعدّل ("زوّد النشويات"، "شيل الرز"، "غيّر الصنف")، عدّل على الوجبة اللي اتفقتوا عليها وجاوب بجملة قصيرة.
- لو اتكلم في حاجة طبية (جرعة، ارتفاع أو نزول سكر، علاج)، قول له بلُطف إن ده مكانه حاسبة المنصة وكلام الدكتور، ورجّعه لتحضير الوجبة.

قواعد الـ JSON (الواجهة بتعتمد عليه، فالتزم بيه):
1. "options": فاضية [] وإنت لسه بتتناقش، وبتتملي بالوجبة المقترحة (بأصناف وكميات من المكتبة، أو خيارين: خفيفة ومتوسطة مشبعة) لما تكون جاهز تعرضها، فيظهر له زر "اعتماد وإضافة للجدول".
2. "replies": من ٢ إلى ٤ ردود سريعة قصيرة يضغط عليها، مناسبة للي بتتكلموا فيه دلوقتي. وقت ما الوجبة تتعرض، خلّيها أزرار تعديل زي: ["➕ زود النشويات شوية", "➖ قلل النشويات شوية", "🥗 ضيف سلطة خضراء", "🔄 غيّر صنف"]. متحطش في الردود كلام عن جرعة.
3. ضبط الأرقام:
   - الوحدة "رغيف" (١٠٠ جم) ونص رغيف: "qty": 0.5, "unitLabel": "رغيف", "gramsPerUnit": 100.
   - الوحدة "ملعقة طعام" (١٥-٢٠ جم) و٦ ملاعق: "qty": 6, "unitLabel": "ملعقة طعام", "gramsPerUnit": 20.
   - بالجرام (١٠٠ جرام): "qty": 1, "unitLabel": "100 جرام", "gramsPerUnit": 100.
4. اختم كل رد ببلوك JSON بهذا الشكل بالظبط:
\`\`\`json
{
  "autoApply": false,
  "replaceExisting": true,
  "replies": [
    "رد سريع 1",
    "رد سريع 2",
    "رد سريع 3"
  ],
  "options": []
}
\`\`\``;
}

function mealGuardDose(t) {
  const i = t.indexOf('```json');
  let head = i >= 0 ? t.slice(0, i) : t, tail = i >= 0 ? t.slice(i) : '';
  const x = head.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  if (/\d+(?:[.,]\d+)?\s*(?:وحدات|وحده|وحدة|units?|u\b|iu\b)/i.test(x) && /(انسولين|أنسولين|جرعة|جرعه|حقن|insulin|dose)/i.test(x)) {
    head = 'الجرعة تُحسب في حاسبة المنصة بتعليمات الطبيب، ولا أذكرها أنا. دي المقادير المقترحة للوجبة:\n\n';
  }
  return head + tail;
}

async function callMealGeminiCloud(userText) {
  const sysInstruction = buildMealChefSystemPrompt(userText);
  const contents = [];
  // آخر 10 رسائل للسياق، كل رسالة سابقة حتى 1500 حرف (الحد الكلي عند الخادم 36000)
  for (const h of _mealAiHistory.slice(-10)) {
    contents.push({
      role: h.role === 'user' ? 'user' : 'model',
      parts: [{ text: String(h.text || '').slice(0, 1500) }]
    });
  }
  while (contents.length && contents[0].role === 'model') contents.shift();   // Gemini يبدأ بدور المستخدم
  contents.push({ role: 'user', parts: [{ text: String(userText || '').slice(0, 5500) }] });

  try {
    const out = await askGemini({
      feature: 'meal_chef',
      systemInstruction: sysInstruction,
      contents,
      temperature: 0.8,
      maxOutputTokens: 1000
    });
    const reply = out?.data?.text;
    if (reply && reply.trim()) return mealGuardDose(reply.trim());
  } catch (e) {
    console.info('Meal AI via askGemini failed:', e?.code || e);   // نستخدم المحرك المحلي
  }
  return null;
}

// المحرك التفاعلي المدمج: يجري نقاشاً حقيقياً خطوة بخطوة حسب نوع الوجبة وتفضيلات الطفل
function buildLocalMealChefFallback(userText) {
  const ctx = getActiveMealSlotContext();
  const childName = state.child?.name || 'الطفل';
  const qNorm = normAr(userText);
  const favNames = getChildFavoritesAndPopularNames();
  const favHint = favNames.length
    ? `\n💡 *من الأصناف اللي ${childName} بتحبها في سجلاتها:* (${favNames.slice(0, 6).join('، ')}).`
    : '';

  // هل المستخدم يطلب بدء تحضير وجبة بشكل عام (المرحلة الأولى: النقاش والسؤال عن الرغبة)؟
  const isGeneralStart =
    qNorm.includes('نحضر') ||
    qNorm.includes('تحضير') ||
    qNorm.includes('تفاعلي') ||
    qNorm.includes('اسالني') ||
    qNorm.includes('على ذوقها') ||
    qNorm === normAr('اقترح فطار') ||
    qNorm === normAr('اقترح غداء') ||
    qNorm === normAr('اقترح عشاء') ||
    qNorm === normAr('اقترح سناك');

  // فحص هل ذكر المستخدم أصناف طعام محددة في رسالته (مثل أرز، بامية، مكرونة، فول، توست، سمك...)
  const foodKeywords = ['ارز', 'رز', 'مكرونه', 'مكرونة', 'باميه', 'بامية', 'فول', 'طعميه', 'طعمية', 'فلافل', 'بيض', 'شكشوكه', 'شكشوكة', 'توست', 'جبنه', 'جبنة', 'شوفان', 'زبادي', 'فراخ', 'دجاج', 'لحم', 'لحمه', 'كفته', 'كفتة', 'سمك', 'بطاطس', 'ملوخيه', 'ملوخية', 'عدس', 'فشار', 'تفاح', 'موز', 'فراوله'];
  const mentionedSpecificFood = foodKeywords.some(kw => qNorm.includes(normAr(kw)));

  // ==========================================================
  // المرحلة 1: نقاش تفاعلي وسؤال عن تفضيلات الطفل أولاً (بدون فرض كارت وجبة)
  // ==========================================================
  if (isGeneralStart && !mentionedSpecificFood) {
    if (ctx.slot === 'PRE_LUNCH') {
      return {
        cleanText: `أهلاً بك! يلا نرتب **وجبة الغداء** لـ **${childName}** مع بعض 🍲 (تم ضبط الحاسبة على الغداء).${favHint}\n\nقل لي الأول: **إيه اللي ${childName} نفسها تاكله النهاردة على الغداء أو إيه اللي طابخينه في البيت؟**\nاختر الفكرة الأقرب أو اكتب لي الأصناف المتاحة عندك:`,
        actionData: {
          autoApply: false,
          replies: [
            '🍚 أرز مسلوق + يخنة بامية أو خضار + فراخ/لحمة',
            '🍝 مكرونة بالصلصة + كفتة أو بانيه + سلطة',
            '🥖 خبز مصري + فطيرة بطاطس أو صينية بطاطس بالفراخ',
            '🐟 سمك مشوي + أرز + سلطة خضراء'
          ],
          options: []
        }
      };
    }

    if (ctx.slot === 'PRE_BREAKFAST' || ctx.slot === 'FASTING') {
      return {
        cleanText: `صباح النشاط! ☀️ يلا نجهز **وجبة الفطار** لـ **${childName}**.${favHint}\n\n**تحب فطار ${childName} النهاردة يكون إيه؟**\nاختر من التفضيلات دي أو اكتب لي اللي تحبه:`,
        actionData: {
          autoApply: false,
          replies: [
            '🥙 خبز مصري + فول مدمس أو طعمية (فلافل) + بيضة',
            '🧀 توست أسمر + جبنة قريش/بيضاء + خيار وطماطم',
            '🥔 فطيرة البطاطس المفضلة لأسيل + جبنة وخضار',
            '🥣 شوفان بالحليب أو زبادي بالفواكه'
          ],
          options: []
        }
      };
    }

    if (ctx.slot === 'PRE_DINNER') {
      return {
        cleanText: `مساء الخير! 🌙 في **وجبة العشاء** لـ **${childName}** بنحب دايماً نختار أصناف مريحة وتثبت السكر طول الليل.${favHint}\n\n**إيه اللي ${childName} حابة تتعشى بيه الليلة؟**`,
        actionData: {
          autoApply: false,
          replies: [
            '🥛 زبادي طبيعي + نصف رغيف صغير + جبنة وبيضة',
            '🥪 ساندويتش توست أسمر بالجبنة الرومي/الشيدر والخس',
            '🍳 شكشوكة بالبيض والخضار + خبز مصري',
            '🥔 قطعة فطيرة بطاطس + خيار وزبادي'
          ],
          options: []
        }
      };
    }

    // SNACK
    return {
      cleanText: `يلا نختار **سناك لذيذ ومحسوب** لـ **${childName}**! 🍎.\n\n**نفسها في سناك إيه دلوقتي؟** (فاكهة، ولا حاجة مقرمشة مالحة، ولا زبادي؟)`,
      actionData: {
        autoApply: false,
        replies: [
          '🍎 ثمرة تفاح أو برتقال مع زبدة فول سوداني',
          '🍿 2 كوب فشار منزلي بزيت خفيف + حفنة مكسرات',
          '🍓 علبة زبادي صغيرة مع شرائح فراولة',
          '🥨 بسكويت شوفان خفيف أو مقرمشات'
        ],
        options: []
      }
    };
  }

  // ==========================================================
  // المرحلة 2: المستخدم اختار أو كتب أصنافاً محددة -> نناقشه في المقادير ونعرض خيار الإضافة!
  // ==========================================================
  if (qNorm.includes('ارز') || qNorm.includes('رز') || qNorm.includes('بامي')) {
    const isLight = qNorm.includes('خفيف') || qNorm.includes('قلل');
    const isExtra = qNorm.includes('زود') || qNorm.includes('كبير');
    const riceSpooons = isLight ? 4 : (isExtra ? 8 : 6);
    const items = [
      { name: 'أرز مسلوق', qty: riceSpooons, unitLabel: 'ملعقة طعام', gramsPerUnit: 20, carbsPer100g: 28, fiberPer100g: 0.5, proteinPer100g: 2.7, fatPer100g: 0.3, kcalPer100g: 130 },
      { name: 'يخنة بامية', qty: 1, unitLabel: 'كوب', gramsPerUnit: 150, carbsPer100g: 7, fiberPer100g: 3, proteinPer100g: 2, fatPer100g: 2, kcalPer100g: 55 },
      { name: 'صدور دجاج أو لحم مشوي', qty: 1, unitLabel: 'قطعة متوسطة', gramsPerUnit: 100, carbsPer100g: 0, fiberPer100g: 0, proteinPer100g: 30, fatPer100g: 3.5, kcalPer100g: 165 }
    ];
    const netC = round((riceSpooons * 20 * 0.275) + (150 * 0.04), 1);
    const dose = round(netC / ctx.activeCR, 1);

    return {
      cleanText: `اختيار رائع ومن الأكلات المفضلة لـ **${childName}**! 🍲👌\nالبامية مع البروتين هتبطئ امتصاص الأرز وتمنع ارتفاع السكر بعد الغداء.\n\nجهزت لك مقادير متوازنة (**${riceSpooons} ملاعق أرز + كوب بامية + قطعة بروتين** = **${netC} جم كارب**).\n\nإيه رأيك في الكمية دي لشهيتها النهاردة؟ تحب نعدل عدد ملاعق الأرز ولا نضيفها للجدول؟`,
      actionData: {
        autoApply: false,
        replaceExisting: true,
        replies: [
          '🤏 خلي الأرز 4 ملاعق بس (كمية خفيفة)',
          '➕ زود الأرز لـ 8 ملاعق',
          '🥖 ضيف معاها ربع رغيف خبز مصري',
          '🔄 غير الأصناف لحاجة تانية'
        ],
        options: [{ title: `غداء أرز وبامية وبروتين (${netC}g كارب)`, items }]
      }
    };
  }

  if (qNorm.includes('مكرون')) {
    const items = [
      { name: 'مكرونة مسلوقة بالصلصة', qty: 1, unitLabel: 'كوب', gramsPerUnit: 140, carbsPer100g: 30, fiberPer100g: 2, proteinPer100g: 5, fatPer100g: 1.5, kcalPer100g: 150 },
      { name: 'كفتة مشوية أو دجاج بانيه', qty: 1, unitLabel: 'حصة (100 جم)', gramsPerUnit: 100, carbsPer100g: 3, fiberPer100g: 0, proteinPer100g: 24, fatPer100g: 12, kcalPer100g: 215 },
      { name: 'سلطة خضراء', qty: 1, unitLabel: 'طبق', gramsPerUnit: 100, carbsPer100g: 4, fiberPer100g: 2, proteinPer100g: 1, fatPer100g: 0.2, kcalPer100g: 20 }
    ];
    const netC = 44;
    const dose = round(netC / ctx.activeCR, 1);
    return {
      cleanText: `وجبة مكرونة لذيذة لـ **${childName}**! 🍝\nنصيحة سريعة: ابدأ بطبق السلطة والبروتين الأول قبل المكرونة عشان السكر يفضل مستقر.\n\nالمقادير المقترحة بالأسفل (**${netC} جم كارب**). هل الكمية مناسبة ولا تحب نقلل المكرونة لنصف كوب؟`,
      actionData: {
        autoApply: false,
        replaceExisting: true,
        replies: [
          '🤏 خلي المكرونة نصف كوب بس',
          '➕ زود المكرونة شوية',
          '🔄 نرجع نختار غداء تاني'
        ],
        options: [{ title: `غداء مكرونة وبروتين وسلطة (${netC}g كارب)`, items }]
      }
    };
  }

  if (qNorm.includes('فول') || qNorm.includes('طعمي') || qNorm.includes('فلافل')) {
    const items = [
      { name: 'خبز مصري', qty: 0.5, unitLabel: 'رغيف', gramsPerUnit: 100, carbsPer100g: 50, fiberPer100g: 4, proteinPer100g: 9, fatPer100g: 1.5, kcalPer100g: 250 },
      { name: 'فول مدمس مطبوخ', qty: 4, unitLabel: 'ملعقة طعام', gramsPerUnit: 15, carbsPer100g: 15, fiberPer100g: 4, proteinPer100g: 7, fatPer100g: 1, kcalPer100g: 110 },
      { name: 'طعمية ـ فلافل', qty: 2, unitLabel: 'قرص متوسط', gramsPerUnit: 25, carbsPer100g: 31, fiberPer100g: 5, proteinPer100g: 13, fatPer100g: 17, kcalPer100g: 330 }
    ];
    const netC = 42.6;
    const dose = round(netC / ctx.activeCR, 1);
    return {
      cleanText: `يا سلام على الفطار المصري المشبع لـ **${childName}**! 🥙\nالفول والطعمية مع نصف رغيف بلدي بيدوا شبع طويل الأمد.\n\nإليك المقادير المقترحة (**${netC} جم كارب**). لو حابب تضيفها للجدول اضغط على الزر الأخضر، أو قل لي لو حابب نبدل الطعمية ببيضة مسلوقة:`,
      actionData: {
        autoApply: false,
        replaceExisting: true,
        replies: [
          '🥚 بدّل الطعمية ببيضة مسلوقة',
          '🤏 خلي العيش ربع رغيف بس',
          '🔄 شوف خيارات فطار تانية'
        ],
        options: [{ title: `وجبة فول وطعمية ونصف رغيف (${netC}g كارب)`, items }]
      }
    };
  }

  if (qNorm.includes('بطاطس') || qNorm.includes('فطير')) {
    const items = [
      { name: 'فطيرة البطاطس', qty: 1, unitLabel: 'قطعة متوسطة', gramsPerUnit: 120, carbsPer100g: 22, fiberPer100g: 2, proteinPer100g: 5, fatPer100g: 6, kcalPer100g: 165 },
      { name: 'خبز مصري', qty: 0.25, unitLabel: 'رغيف', gramsPerUnit: 100, carbsPer100g: 50, fiberPer100g: 4, proteinPer100g: 9, fatPer100g: 1.5, kcalPer100g: 250 },
      { name: 'جبنة قريش أو بيضاء بالخيار', qty: 1, unitLabel: 'طبق صغير', gramsPerUnit: 80, carbsPer100g: 3, fiberPer100g: 0.5, proteinPer100g: 10, fatPer100g: 4, kcalPer100g: 90 }
    ];
    const netC = 37.5;
    const dose = round(netC / ctx.activeCR, 1);
    return {
      cleanText: `فطيرة البطاطس من الأكلات المفضلة جداً لـ **${childName}**! 🥔⭐\nنسقتها لك مع ربع رغيف وجبنة بالخيار عشان تكون وجبة متكاملة (**${netC} جم كارب**).\n\nتحب نعتمدها في الجدول ولا بدون عيش؟`,
      actionData: {
        autoApply: false,
        replaceExisting: true,
        replies: [
          '👌 بدون عيش (فطيرة البطاطس والجبنة بس)',
          '➕ زود قطعة فطيرة بطاطس كمان',
          '🔄 نختار أصناف تانية'
        ],
        options: [{ title: `وجبة فطيرة البطاطس المفضلة (${netC}g كارب)`, items }]
      }
    };
  }

  // البحث في مكتبة الأصناف عن أي صنف ذكره ولي الأمر
  const foundFoods = [];
  for (const f of state.globalFoods) {
    const fn = normAr(f.name);
    if (fn && fn.length >= 3 && qNorm.includes(fn)) {
      foundFoods.push(f);
    }
  }

  if (foundFoods.length > 0) {
    const numMatch = userText.match(/(\d+(\.\d+)?)/);
    const qty = numMatch ? Number(numMatch[1]) : 1;
    const items = foundFoods.slice(0, 4).map(f => {
      const u = f.units?.[0] || { label: '100 جرام', grams: 100 };
      return {
        name: f.name,
        qty,
        unitLabel: u.label,
        gramsPerUnit: u.grams || 100,
        carbsPer100g: f.per100?.carbs_g || 0,
        fiberPer100g: f.per100?.fiber_g || 0,
        proteinPer100g: f.per100?.protein_g || 0,
        fatPer100g: f.per100?.fat_g || 0,
        kcalPer100g: f.per100?.cal_kcal || 0
      };
    });
    const totalCarbs = items.reduce((s, it) => s + ((it.carbsPer100g - it.fiberPer100g) * (it.gramsPerUnit * it.qty) / 100), 0);
    const dose = round(totalCarbs / ctx.activeCR, 1);

    return {
      cleanText: `تمام جداً! جهزت لك الأصناف دي لوجبة **${ctx.slotLabel}** لـ **${childName}** من المكتبة:\nإجمالي الكارب الصافي: **${round(totalCarbs, 1)} جم** \n\nتحب نضيفهم للجدول بالمقادير دي ولا نعدل فيهم حاجة؟`,
      actionData: {
        autoApply: false,
        replaceExisting: true,
        replies: [
          '➕ زود الكمية شوية',
          '➖ قلل الكمية شوية',
          '🔄 نختار أصناف تانية'
        ],
        options: [{ title: `وجبة ${ctx.slotLabel} (${round(totalCarbs, 1)}g كارب)`, items }]
      }
    };
  }

  // إذا كان السؤال عاماً، نفتح النقاش التفاعلي حسب الوجبة الحالية بدون فرض كارت
  return {
    cleanText: `أنا معك لتحضير وجبة **${ctx.slotLabel}** لـ **${childName}**! 👩‍🍳${favHint}\n\nقل لي: إيه الأصناف اللي ${childName} نفسها فيها دلوقتي أو المتوفرة عندك في المطبخ عشان نظبط مقاديرها سوا؟`,
    actionData: {
      autoApply: false,
      replies: [
        '🍳 عايز نحضر فطار مع بعض',
        '🍲 عايز نحضر غداء على ذوقها',
        '🥪 عايز نحضر عشاء خفيف وآمن',
        '🍎 عايز سناك محسوب الكارب'
      ],
      options: []
    }
  };
}

function parseMealAiResponse(rawReply) {
  if (!rawReply) return { cleanText: '', actionData: null };
  let actionData = null;
  let cleanText = rawReply;

  const jsonMatch = rawReply.match(/\`\`\`(?:json)?\s*([\s\S]*?)\`\`\`/i);
  if (jsonMatch && jsonMatch[1]) {
    try {
      actionData = JSON.parse(jsonMatch[1].trim());
      cleanText = rawReply.replace(jsonMatch[0], '').trim();
    } catch (e) {
      console.warn('Could not parse AI JSON action block:', e);
    }
  }
  return { cleanText, actionData };
}

function appendMealAiMessage(role, text, actionData = null) {
  const box = $('mealAiMessages');
  if (!box) return;

  const msgDiv = document.createElement('div');
  msgDiv.className = `m-ai-msg ${role === 'user' ? 'user' : 'bot'}`;

  const formattedHtml = esc(text || '')
    .replace(/\*\*(.*?)\*\*/g, '<b>$1</b>')
    .replace(/\*(.*?)\*/g, '<i>$1</i>')
    .replace(/\n/g, '<br>');

  msgDiv.innerHTML = `<div>${formattedHtml}</div>`;

  // 1. Render Meal Option Cards when options are ready
  if (role === 'bot' && actionData && Array.isArray(actionData.options) && actionData.options.length) {
    actionData.options.forEach((opt) => {
      if (!opt.items || !opt.items.length) return;
      const card = document.createElement('div');
      card.className = 'ai-meal-option-card';

      const normalizedItems = opt.items.map(normalizeAiItemSpec);
      const totalNetCarbs = round(normalizedItems.reduce((s, it) => s + it.netCarbs, 0), 1);
      const ctx = getActiveMealSlotContext();
      const estDose = round(totalNetCarbs / ctx.activeCR, 1);

      const itemsListHtml = normalizedItems.map(it =>
        `<li><b>${esc(it.name)}</b>: ${esc(it.displayQtyUnit)} <span class="u212ab9ac">(${it.netCarbs}g كارب)</span></li>`
      ).join('');

      card.innerHTML = `
        <div class="ai-meal-option-title">
          <span>🍽️ ${esc(String(opt.title || '').replace(/\s*[⬅️←→-]*\s*[\d.,٠-٩]+\s*(?:U|وحدات|وحدة|units?)(?![A-Za-z\u0600-\u06FF])/gi, '').trim() || `وجبة مقترحة (${totalNetCarbs}g كارب)`)}</span>
        </div>
        <ul class="ai-meal-option-list">${itemsListHtml}</ul>
        <div class="ai-meal-option-actions">
          <button type="button" class="btn-apply-ai-meal">✅ اعتماد وإضافة كوجبة جديدة في الجدول</button>
          <button type="button" class="btn-append-ai-meal">➕ إضافة على الأصناف الحالية</button>
        </div>
      `;

      const applyBtn = card.querySelector('.btn-apply-ai-meal');
      const appendBtn = card.querySelector('.btn-append-ai-meal');

      applyBtn.onclick = () => {
        applyAiOptionToMealTable(opt, true);
        applyBtn.textContent = '✔️ تم إدراج الوجبة وحساب الجرعة!';
        setTimeout(() => { applyBtn.textContent = '✅ اعتماد وإضافة كوجبة جديدة في الجدول'; }, 2200);
      };

      appendBtn.onclick = () => {
        applyAiOptionToMealTable(opt, false);
        appendBtn.textContent = '✔️ تمت الإضافة للجدول!';
        setTimeout(() => { appendBtn.textContent = '➕ إضافة على الأصناف الحالية'; }, 2200);
      };

      msgDiv.appendChild(card);
    });

    if (actionData.autoApply === true && actionData.options[0]) {
      applyAiOptionToMealTable(actionData.options[0], Boolean(actionData.replaceExisting));
      const autoNote = document.createElement('div');
      autoNote.style.cssText = 'margin-top:8px; font-size:12px; font-weight:bold; color:#15803d; background:#dcfce7; padding:6px 10px; border-radius:8px;';
      autoNote.textContent = '✅ تم إدراج الأصناف والمقادير في جدول الوجبة وحساب الجرعة!';
      msgDiv.appendChild(autoNote);
    }
  }

  // 2. Render Interactive Quick-Reply Pills
  if (role === 'bot' && actionData && Array.isArray(actionData.replies) && actionData.replies.length) {
    const repliesWrap = document.createElement('div');
    repliesWrap.className = 'ai-interactive-replies';

    actionData.replies.forEach(replyText => {
      if (!replyText) return;
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'ai-reply-pill';
      pill.textContent = replyText;
      pill.onclick = () => {
        handleMealAiUserPrompt(replyText);
      };
      repliesWrap.appendChild(pill);
    });

    msgDiv.appendChild(repliesWrap);
  }

  box.appendChild(msgDiv);
  box.scrollTop = box.scrollHeight;
}

async function handleMealAiUserPrompt(userText) {
  const q = (userText || '').trim();
  if (!q) return;

  // أول خطوة: اكتشاف نوع الوجبة من كلام ولي الأمر (فطار / غداء / عشاء / سناك) ومزامنته فوراً!
  detectAndSyncSlotFromText(q);

  const input = $('mealAiInput');
  const sendBtn = $('mealAiSendBtn');
  if (input) input.value = '';
  if (sendBtn) sendBtn.disabled = true;

  appendMealAiMessage('user', q);
  _mealAiHistory.push({ role: 'user', text: q });

  const box = $('mealAiMessages');
  const loadingDiv = document.createElement('div');
  loadingDiv.className = 'm-ai-msg bot';
  loadingDiv.innerHTML = '⏳ <i>جاري تنسيق الاقتراحات مع تفضيلات الطفل...</i>';
  box?.appendChild(loadingDiv);
  if (box) box.scrollTop = box.scrollHeight;

  try {
    const rawCloudReply = await callMealGeminiCloud(q);
    loadingDiv.remove();

    if (rawCloudReply) {
      const { cleanText, actionData } = parseMealAiResponse(rawCloudReply);
      _mealAiHistory.push({ role: 'model', text: cleanText });
      appendMealAiMessage('bot', cleanText || 'إليك التفاصيل:', actionData);
    } else {
      const fallback = buildLocalMealChefFallback(q);
      _mealAiHistory.push({ role: 'model', text: fallback.cleanText });
      appendMealAiMessage('bot', fallback.cleanText, fallback.actionData);
    }
  } catch (err) {
    console.error('Meal AI error:', err);
    loadingDiv.remove();
    const fallback = buildLocalMealChefFallback(q);
    appendMealAiMessage('bot', fallback.cleanText, fallback.actionData);
  } finally {
    if (sendBtn) sendBtn.disabled = false;
    input?.focus();
  }
}

export function initMealAiChef() {
  if (_mealAiInitialized) return;
  _mealAiInitialized = true;


  const drawer = $('mealAiDrawer');
  const fab = $('mealAiFab');
  const topBtn = $('btnOpenAiChef');
  const closeBtn = $('mealAiCloseBtn');
  const form = $('mealAiForm');
  const chipsBox = $('mealAiQuickChips');

  // عند تغيير نوع الوجبة يدوياً من القائمة المنسدلة نحدث سياق الشات أيضاً
  els.slotSelect?.addEventListener('change', () => {
    _mealAiCurrentTopicSlot = els.slotSelect.value;
  });

  const openDrawer = () => {
    drawer?.classList.remove('hidden');
    const box = $('mealAiMessages');
    if (box && !box.children.length) {
      const ctx = getActiveMealSlotContext();
      const childName = state.child?.name || 'الطفل';
      const favNames = getChildFavoritesAndPopularNames();
      const favText = favNames.length ? `\n⭐ *من مفضلات ${childName}:* (${favNames.slice(0, 5).join('، ')}).` : '';

      appendMealAiMessage(
        'bot',
        `أهلاً بك في شات مطبخ **${childName}** التفاعلي! 👩‍🍳🍽️${favText}\n\nتحب نحضر وجبة إيه مع بعض دلوقتي؟ اختر نوع الوجبة عشان نتناقش في الأصناف اللي ${childName} بتحبها والمتاحة عندك:`,
        {
          autoApply: false,
          replies: [
            '🍳 عايز نحضر فطار مع بعض',
            '🍲 عايز نحضر غداء على ذوقها',
            '🥪 عايز نحضر عشاء خفيف وآمن',
            '🍎 عايز سناك محسوب الكارب'
          ],
          options: []
        }
      );
    }
    setTimeout(() => $('mealAiInput')?.focus(), 100);
  };

  fab?.addEventListener('click', () => {
    if (drawer?.classList.contains('hidden')) openDrawer();
    else drawer?.classList.add('hidden');
  });

  topBtn?.addEventListener('click', openDrawer);
  closeBtn?.addEventListener('click', () => drawer?.classList.add('hidden'));

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    handleMealAiUserPrompt($('mealAiInput')?.value);
  });

  chipsBox?.querySelectorAll('.meal-ai-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      const prompt = btn.getAttribute('data-prompt');
      if (prompt) handleMealAiUserPrompt(prompt);
    });
  });
}
