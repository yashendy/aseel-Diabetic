// js/child-ai.js
// مساعد أسيل الطبي الذكي (شات استرشادي)
// نُقل حرفيًا من js/child.js (القسم المقابل) بلا تغيير في المنطق.
// الفرق الوحيد: ما كان يعتمد على متغيرات child.js (childId, setText, ...) يصله الآن من setupChildAi
import { app, auth, db } from './firebase-config.js';
import { collection, getDocs, query, orderBy, limit } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-functions.js";
import { MGDL_PER_MMOL, getProtocol, labelOf } from './child-protocol.js';
import { looksLikeFeatureRequest, openSuggestionBox, offerSuggestion } from './suggest.js?v=1';

const $ = id => document.getElementById(id);
let deps;
export function setupChildAi(d) { deps = d; }

/* ============================================================================
   🤖 مساعد أسيل الطبي الذكي (Context-Aware AI Medical Chat Assistant)
   - يقرأ ملف الطفل عبر البروتوكول الموحد (child-protocol.js) بدون قيم افتراضية صامتة
============================================================================ */

const AI_DISCLAIMER_TEXT = '⚠️ تنبيه طبي هام: هذا الشات استرشادي وتعليمي فقط بناءً على المعطيات المسجلة لطفلك، ولا يُغني بأي حال عن استشارة الطبيب المعالج قبل اتخاذ أي قرار طبي أو تعديل في جرعات الأنسولين.';

let _aiChatHistory = [];
let _aiCurrentChild = null;
let _aiParentId = null;
let _aiMealBolusAvg = 0;
try { localStorage.removeItem('aseel_gemini_key'); } catch (e) {}
const askGemini = httpsCallable(getFunctions(app, 'europe-west1'), 'askGemini', { timeout: 25000 });

let _aiPresetMeals = [];
let _aiCommonFoodNames = [];
let _aiFavoriteFoodNames = [];

async function computeRecentBolusStats(uid) {
  try {
    const mealsRef = collection(db, `parents/${uid}/children/${deps.childId}/meals`);
    const snap = await getDocs(query(mealsRef, orderBy('date', 'desc'), limit(30)));
    if (snap.empty) {
      _aiMealBolusAvg = 0;
    } else {
      const byDate = {};
      const foodFreq = {};
      snap.docs.forEach(d => {
        const m = d.data();
        const dt = m.date || 'unknown';
        const dose = Number(m.totalDose ?? m.insulinUnits ?? m.recommendedDose ?? 0) || 0;
        byDate[dt] = (byDate[dt] || 0) + dose;

        const items = m.items || m.foodItems || [];
        if (Array.isArray(items)) {
          items.forEach(it => {
            const name = it.name || it.foodName || it.title;
            if (name) foodFreq[name] = (foodFreq[name] || 0) + 1;
          });
        }
      });
      const days = Object.keys(byDate);
      if (days.length) {
        const total = days.reduce((acc, k) => acc + byDate[k], 0);
        _aiMealBolusAvg = +(total / days.length).toFixed(1);
      }
      _aiCommonFoodNames = Object.entries(foodFreq)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(entry => entry[0]);
    }
  } catch (e) {
    _aiMealBolusAvg = 0;
  }

  try {
    const presetsSnap = await getDocs(collection(db, `parents/${uid}/children/${deps.childId}/presetMeals`));
    if (!presetsSnap.empty) {
      _aiPresetMeals = presetsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
    }
  } catch(e){}

  try {
    const favsRaw = localStorage.getItem(`fav_foods_${deps.childId}`);
    if (favsRaw) {
      const parsed = JSON.parse(favsRaw);
      if (Array.isArray(parsed)) _aiFavoriteFoodNames = parsed;
    }
  } catch(e){}
}

// يقرأ البروتوكول عبر getProtocol الموحد دون تخمين أي معامل علاجي ناقص
function getChildClinicalProfile(child) {
  const proto = getProtocol(child);
  const unit = proto.unit;
  const isMmol = unit === 'mmol/L';
  const name = child.identity?.name || child.name || 'الطفل';
  const dob = child.identity?.dob || child.birthDate || null;
  const age = deps.calcAge(dob);
  const genderRaw = child.identity?.gender || child.gender || '';
  const gender = genderRaw === 'female' ? 'أنثى' : (genderRaw === 'male' ? 'ذكر' : 'غير محدد');
  const weight = proto.weightKg;

  const { critical_low: critLow, low, high, critical_high: critHigh } = proto.limits;
  const target = proto.target; // null إذا كان غير محدد (لا نخمّن)

  const crBreakfast = proto.CR.breakfast;
  const crLunch = proto.CR.lunch;
  const crDinner = proto.CR.dinner;
  const crSnack = proto.CR.snack;
  const mealNow = deps.currentMeal();
  const activeCR = proto.CR[mealNow.key] ?? null; // null إذا لم يُحدد لهذه الوجبة

  const cf = proto.CF; // null إذا كان غير محدد

  const basalType = proto.insulin.basal || 'طويل المفعول (قاعدي)';
  const basalDose = proto.insulin.basalDose;
  const bolusType = proto.insulin.bolus || 'سريع المفعول';
  const hypoCarbs = proto.safety.hypoCarbs;
  const doctorNote = child.doctor_note || '';

  const tdd = basalDose ? +(basalDose + (_aiMealBolusAvg || basalDose)).toFixed(1) : null;
  const tddPerKg = (tdd && weight) ? +(tdd / weight).toFixed(2) : null;
  const basalPct = (tdd && basalDose) ? Math.round((basalDose / tdd) * 100) : null;

  return {
    name, age, gender, weight,
    unit, isMmol, unitMissing: proto.unitMissing,
    low, high, critLow, critHigh, target,
    crBreakfast, crLunch, crDinner, crSnack, activeCR, mealNowKey: mealNow.key, mealNowLabel: mealNow.label,
    cf, basalType, basalDose, bolusType, hypoCarbs, doctorNote,
    missingKeys: proto.missing,
    missingLabels: proto.missing.map(labelOf),
    bolusAvg: _aiMealBolusAvg, tdd, tddPerKg, basalPct,
    stats: window._aiGlucoseStats || { hasData: false },
    hba1c: window._aiLastHba1c || null,
    dietary: {
      presetMeals: _aiPresetMeals,
      commonFoods: _aiCommonFoodNames,
      favoriteFoods: _aiFavoriteFoodNames
    }
  };
}

function formatAiMarkdown(text) {
  if (!text) return '';
  let safe = String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  safe = safe.replace(/⚠️\s*تنبيه طبي هام:[\s\S]*$/g, '').trim();

  safe = safe.replace(/^###\s+(.+)$/gm, '<h5>$1</h5>');
  safe = safe.replace(/^##\s+(.+)$/gm, '<h5>$1</h5>');
  safe = safe.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

  const lines = safe.split('\n');
  let html = '';
  let inList = false;

  for (let rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (inList) { html += '</ul>'; inList = false; }
      continue;
    }
    if (line.startsWith('- ') || line.startsWith('• ') || line.startsWith('* ')) {
      if (!inList) { html += '<ul>'; inList = true; }
      html += `<li>${line.slice(2).trim()}</li>`;
    } else if (/^\d+[\.|\)]\s+/.test(line)) {
      if (!inList) { html += '<ul>'; inList = true; }
      html += `<li>${line.replace(/^\d+[\.|\)]\s+/, '')}</li>`;
    } else {
      if (inList) { html += '</ul>'; inList = false; }
      if (line.startsWith('<h5>')) html += line;
      else html += `<p>${line}</p>`;
    }
  }
  if (inList) html += '</ul>';
  return html;
}

function appendAiMessage(role, contentHtml, includeDisclaimer = true) {
  const container = $('aiChatMessages');
  if (!container) return;

  const msgEl = document.createElement('div');
  msgEl.className = `ai-msg ${role}`;

  if (role === 'user') {
    const body = document.createElement('div');
    body.className = 'ai-msg-body';
    body.textContent = contentHtml;
    msgEl.appendChild(body);
  } else {
    const body = document.createElement('div');
    body.className = 'ai-msg-body';
    body.innerHTML = contentHtml;
    msgEl.appendChild(body);

    if (includeDisclaimer) {
      const disc = document.createElement('div');
      disc.className = 'ai-medical-disclaimer';
      disc.textContent = AI_DISCLAIMER_TEXT;
      msgEl.appendChild(disc);
    }
  }

  container.appendChild(msgEl);
  container.scrollTop = container.scrollHeight;
}

function showAiTyping(show) {
  const container = $('aiChatMessages');
  if (!container) return;
  const existing = $('aiTypingIndicator');
  if (existing) existing.remove();

  if (show) {
    const typing = document.createElement('div');
    typing.id = 'aiTypingIndicator';
    typing.className = 'ai-typing';
    typing.innerHTML = `<span>جاري التفكير</span><span class="ai-dot"></span><span class="ai-dot"></span><span class="ai-dot"></span>`;
    container.appendChild(typing);
    container.scrollTop = container.scrollHeight;
  }
}

/* ---- بناء موجه النظام الطبي لـ Gemini Cloud AI ---- */
function buildGeminiSystemPrompt(p) {
  // لا يُرسل أي ملف طفل أو قراءات للخدمة السحابية: أسئلة عامة فقط (قرار المستخدم 30 نوفمبر)
  return `أنت "مساعد أسيل"، مساعد تعليمي عام لأولياء أمور أطفال السكري من النوع الأول داخل منصة أسيل.
أنت لا ترى أي بيانات عن الطفل (لا اسم ولا عمر ولا وزن ولا قراءات ولا معاملات ولا ملاحظات طبيب)، ولا تخمّنها. أجب بشكل عام وتعليمي فقط، ووجّه ولي الأمر لصفحات المنصة وللطبيب المعالج عند الحاجة لشيء يخص طفله.

[قاعدة السلامة الأولى]: لا تذكر ولا تحسب ولا تقترح أي رقم جرعة أنسولين (وجبة أو تصحيح أو قاعدي أو إجمالي) ولا عدد وحدات، ولا تعدّل أي جرعة، ولا تستنتج جرعة فائتة، حتى لو طُلب منك صراحة. الجرعات تُحسب في حاسبة المنصة بتعليمات الطبيب فقط.
- لا تعطِ أرقام جرامات لعلاج الهبوط من عندك؛ وجّه لبطاقة الطوارئ وخطة الطبيب، وفي الخطر (فقدان وعي أو تشنج أو عدم القدرة على البلع) اطلب الإسعاف 112.
- لا تشخّص ولا تفسّر قراءات طفل بعينه.

[قواعد الرد]:
- كلّم ولي الأمر بعربية مصرية مبسّطة، وابدأ بالإجابة المباشرة في سطر أو سطرين.
- إن كان السؤال يحتاج بيانات الطفل، قل بلطف إنك لا ترى بياناته ووجّهه للصفحة المناسبة أو للطبيب.
- الرقم المقترن بـ(جرام/جم/غ) بجوار اسم صنف أو عبوة هو وزن الصنف وليس كمية الكارب.
- لا تكتب نص التحذير الطبي في ردك لأن النظام يضيفه تلقائياً.`;
}

const AI_DOSE_SAFE_TEXT = 'لا أذكر ولا أحسب جرعات الأنسولين. جرعات الوجبة والتصحيح تُحسب في حاسبة المنصة بتعليمات الطبيب المعالج. اسألني عن الفهم والشرح العام وأنا معاك.';
function aiGuardDoseText(t) {
  const x = aiNormalizeDigits(t);
  if (/\d+(?:[.,]\d+)?\s*(?:وحدات|وحده|وحدة|units?|u\b|iu\b)/i.test(x) || /(?:وحدات|وحده|وحدة|units?)\s*[:=]?\s*\d/i.test(x)) return AI_DOSE_SAFE_TEXT;
  return t;
}

async function callGeminiCloudApi(userText, profile) {
  const sysInstruction = buildGeminiSystemPrompt(profile);
  const contents = [];

  const recentHistory = _aiChatHistory.slice(-6);
  for (const item of recentHistory) {
    contents.push({
      role: item.role === 'user' ? 'user' : 'model',
      parts: [{ text: String(item.text || '').slice(0, 5500) }]
    });
  }
  while (contents.length && contents[0].role === 'model') contents.shift();
  contents.push({
    role: 'user',
    parts: [{ text: String(userText || '').slice(0, 5500) }]
  });

  try {
    const out = await askGemini({
      feature: 'child_assistant',
      systemInstruction: sysInstruction,
      contents,
      temperature: 0.6,
      maxOutputTokens: 1200
    });
    const reply = out?.data?.text;
    if (reply && reply.trim()) return aiGuardDoseText(reply.trim());
  } catch (e) {
    console.warn('askGemini:', e?.code || e);
  }
  return null;
}

/* ---- المحرك السريري الذكي المدمج (Built-in Clinical Expert Engine) ---- */

function generateSmartMealSuggestions(qLower, p) {
  const u = p.unit;
  const bolusType = p.bolusType;
  let slotTitle = p.mealNowLabel;
  let activeRatio = p.activeCR;

  if (/فطور|فطار|صباح/.test(qLower)) {
    slotTitle = 'الفطور';
    activeRatio = p.crBreakfast;
  } else if (/غداء|غدا/.test(qLower)) {
    slotTitle = 'الغداء';
    activeRatio = p.crLunch;
  } else if (/عشاء|عشا|مساء/.test(qLower)) {
    slotTitle = 'العشاء';
    activeRatio = p.crDinner;
  } else if (/سناك|خفيف|تصبيرة|بين الوجبات/.test(qLower)) {
    slotTitle = 'السناك الخفيف';
    activeRatio = p.crSnack;
  }

  const doseLabel = () => '';

  let suggestionsBody = '';
  if (slotTitle === 'الفطور') {
    suggestionsBody = `
- **الخيار 1: الفطور الشعبي المتوازن (25g كارب${doseLabel(25)})**
  - نصف رغيف خبز بلدي أسمر (20g كارب) + 2 بيضة مسلوقة أو قطعة جبن قريش بزيت زيتون (0g) + طبق شرائح خيار وخس وطماطم (5g).
- **الخيار 2: فطور الفول المشبع بالألياف (35g كارب${doseLabel(35)})**
  - 4 ملاعق كبيرة فول مدمس بالكمون والليمون (15g) + نصف رغيف بلدي (20g) + بيضة مسلوقة (0g).
- **الخيار 3: وعاء الشوفان والحليب الدافئ (25g كارب${doseLabel(25)})**
  - 3 ملاعق شوفان حبة كاملة (15g) + نصف كوب حليب قليل الدسم (6g) + رشة قرفة ونصف تفاحة مقطعة (8g) ومكسرات نيئة.`;
  } else if (slotTitle === 'الغداء') {
    suggestionsBody = `
- **الخيار 1: الأرز مع الدجاج والملوخية (35g كارب${doseLabel(35)})**
  - 6 ملاعق أرز أبيض أو بسمتي مطبوخ (25g كارب) + طبق ملوخية بيتي بدون سكر (4g) + ربع دجاجة مشوية أو مسلوقة (0g) + طبق سلطة ملونة بزيت زيتون (6g).
- **الخيار 2: صينية السمك المشوي والخضار (30g كارب${doseLabel(30)})**
  - سمكة بلطي أو بوري مشوية بالردة (0g) + 5 ملاعق أرز صيادية (22g) + طبق سلطة خضراء وطحينة خفيفة (8g).
- **الخيار 3: مكرونة مع كفتة مشوية (45g كارب${doseLabel(45)})**
  - طبق مكرونة مسلوقة بصلصة الطماطم الخفيفة (35g) + 3 أصابع كفتة لحم مشوية بالفرن (2g) + سلطة جرجير وخيار وفجل (5g).`;
  } else if (slotTitle === 'العشاء') {
    suggestionsBody = `
- **الخيار 1: عشاء خفيف يحمي من هبوط الفجر (20g كارب${doseLabel(20)})**
  - كوب زبادي طبيعي أو لبن رايب (10g) + ملعقة بذور شيا أو شوفان (5g) + ربع رغيف بلدي مع بيضة مسلوقة أو قطعة جبن (10g).
- **الخيار 2: سندوتش توست الحبوب الكاملة (25g كارب${doseLabel(25)})**
  - 2 شريحة توست بني بحبوب كاملة (20g) + شرائح جبن شيدر أو بيض أومليت (0g) + شرائح خيار وجزر (5g).`;
  } else {
    suggestionsBody = `
- **سناك 1 (15g كارب${doseLabel(15)}):** كوب ونصف فشار منزلي بزيت خفيف (15g) + حفنة سوداني أو مكسرات نيئة.
- **سناك 2 (15g كارب${doseLabel(15)}):** ثمرة تفاح متوسطة أو برتقالة (15g) مع ملعقة صغيرة زبدة فول سوداني طبيعية.`;
  }

  return `### 🥗 مقترحات وجبات متوازنة لـ ${p.name} (${slotTitle})\n` +
    `_الجرعة تُحسب في حاسبة المنصة بتعليمات الطبيب فقط._\n\n` +
    suggestionsBody +
    `\n\n### 🩺 إرشادات ذهبية لحماية سكر ${p.name} بعد الوجبة:\n` +
    `1. **القياس قبل الأكل:** قِس السكر بوحدة **${u}**؛ إذا كان في النطاق (${p.low}–${p.high} ${u}) وقت الجرعة وقدرها حسب حاسبة المنصة وتعليمات الطبيب.\n` +
    `2. **ترتيب الأكل:** ابدأ بالخضار والسلطة والبروتين، ثم النشويات.`;
}

function aiNormalizeDigits(t) {
  return String(t || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
}
function aiNormAr(t) {
  return String(t || '').toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
}

const AI_FOOD_CARBS = [
  { keys: ['زبادي', 'روب'], name: 'زبادي سادة', c: 5, alt: { when: /(فواكه|فاكهه|نكهه|فراوله|محلي|عسل|بالسكر)/, name: 'زبادي بنكهة/محلى', c: 14 } },
  { keys: ['لبن', 'حليب'], name: 'لبن', c: 5 },
  { keys: ['ارز', 'رز'], name: 'أرز مطبوخ', c: 28 },
  { keys: ['مكرونه', 'معكرونه', 'باستا', 'اسباجيتي'], name: 'مكرونة مطبوخة', c: 27 },
  { keys: ['عيش بلدي', 'خبز بلدي'], name: 'عيش بلدي', c: 50 },
  { keys: ['فينو', 'عيش فينو'], name: 'عيش فينو', c: 50 },
  { keys: ['توست'], name: 'توست', c: 47 },
  { keys: ['عيش', 'خبز'], name: 'عيش/خبز', c: 50 },
  { keys: ['بطاطس مقليه', 'فرايز', 'بطاطس محمره'], name: 'بطاطس مقلية', c: 40 },
  { keys: ['شيبسي', 'شيبس'], name: 'شيبسي', c: 53 },
  { keys: ['بطاطس', 'بطاطا'], name: 'بطاطس مسلوقة', c: 20 },
  { keys: ['عدس'], name: 'عدس مطبوخ', c: 20 },
  { keys: ['فول'], name: 'فول مدمس', c: 12 },
  { keys: ['حمص'], name: 'حمص مطبوخ', c: 27 },
  { keys: ['تفاح'], name: 'تفاح', c: 14 },
  { keys: ['موز'], name: 'موز', c: 23 },
  { keys: ['برتقال'], name: 'برتقال', c: 12 },
  { keys: ['مانجو', 'مانجا'], name: 'مانجو', c: 15 },
  { keys: ['عنب'], name: 'عنب', c: 17 },
  { keys: ['بطيخ'], name: 'بطيخ', c: 8 },
  { keys: ['فراوله'], name: 'فراولة', c: 8 },
  { keys: ['تمر'], name: 'تمر', c: 75 },
  { keys: ['عصير'], name: 'عصير فواكه', c: 11 },
  { keys: ['كولا', 'بيبسي', 'مشروب غازي', 'سفن اب'], name: 'مشروب غازي', c: 11 },
  { keys: ['شوكولاته', 'شيكولاته'], name: 'شوكولاتة', c: 57 },
  { keys: ['بسكويت', 'بسكوت'], name: 'بسكويت', c: 68 },
  { keys: ['كيك', 'كعك'], name: 'كيك', c: 50 },
  { keys: ['ايس كريم', 'جيلاتي'], name: 'آيس كريم', c: 24 },
  { keys: ['عسل'], name: 'عسل', c: 82 },
  { keys: ['سكر ابيض', 'سكر مكعب', 'مكعبات سكر', 'ملعقه سكر', 'معلقه سكر'], name: 'سكر', c: 100 },
  { keys: ['بيتزا'], name: 'بيتزا', c: 33 },
  { keys: ['بيض', 'فراخ', 'دجاج', 'لحمه', 'لحم', 'سمك', 'جبنه', 'جبن'], name: 'بروتين (بدون كارب تقريباً)', c: 1 },
].map(f => ({ ...f, keys: f.keys.map(aiNormAr) }));

function aiExtractExplicitCarbs(q) {
  const t = aiNormalizeDigits(q).replace(/،/g, ' ');
  const word = '(?:كارب|جارب|كربوهيدرات|كربو|نشويات|carbs?)';
  let m = t.match(new RegExp('(\\d+(?:\\.\\d+)?)\\s*(?:جرام|جم|غرام|غ|g|gm)?\\s*(?:من\\s*ال)?\\s*' + word, 'i'));
  if (m) return +m[1];
  m = t.match(new RegExp(word + '\\s*(?:الوجبه|الوجبة|الاكل|الأكل)?\\s*(?:=|:|هو|هي|حوالي|تقريبا|تقريباً|يعني)?\\s*(\\d+(?:\\.\\d+)?)', 'i'));
  if (m) return +m[1];
  return null;
}

function aiExtractFoodWeight(q) {
  const t = aiNormalizeDigits(q);
  const m = t.match(/(\d+(?:\.\d+)?)\s*(?:جرامات|جرام|جم|غرام|غ|gm|gr|g)(?![\u0600-\u06FFA-Za-z])/i);
  if (!m) return null;
  const grams = +m[1];
  const nq = aiNormAr(t);
  const tokens = nq.split(/[^\u0600-\u06FFa-z0-9]+/).filter(Boolean);
  const stripPrefix = w => {
    let x = w.replace(/^(وال|بال|لل|فال|كال|ال)/, '');
    if (x === w && w.length > 3) x = w.replace(/^[وبلف]/, '');
    return x;
  };
  const variants = new Set();
  tokens.forEach(w => { variants.add(w); variants.add(stripPrefix(w)); });
  const joined = ' ' + tokens.join(' ') + ' ';
  let best = null, bestLen = 0;
  for (const f of AI_FOOD_CARBS) {
    for (const k of f.keys) {
      const hit = k.includes(' ') ? joined.includes(' ' + k + ' ') : variants.has(k);
      if (k && hit && k.length > bestLen) { best = f; bestLen = k.length; }
    }
  }
  if (!best) return { grams, food: null };
  const food = (best.alt && best.alt.when.test(nq)) ? best.alt : best;
  return { grams, food: { name: food.name, c: food.c } };
}

function generateSmartClinicalReply(userText, p) {
  const q = aiNormalizeDigits(userText.trim());
  const qLower = q.toLowerCase();
  const s = p.stats;
  const u = p.unit;
  const isMmol = p.isMmol;

  const numMatches = q.match(/(\d+(?:\.\d+)?)/g);
  const hasCarbWord = /(كارب|نشويات|جرام|غ|وجب|اكل|أكل|ياكل|يأكل)/.test(qLower);
  const hasBgWord = /(سكر|قراء|قياس|لقيته|وصل|دلوقتي|الان|الآن|تصحيح|جرع|هبوط|عالي|مرتفع|منخفض)/.test(qLower);

  if (numMatches && numMatches.length > 0 && (hasBgWord || hasCarbWord)) {
    const nums = numMatches.map(Number).filter(n => !isNaN(n) && n > 0);
    let bgVal = null;
    let carbVal = aiExtractExplicitCarbs(q);
    let convertedNote = '';
    const usedNums = new Set();
    let foodInfo = null;
    let weightOnly = null;
    if (carbVal !== null) usedNums.add(carbVal);

    if (carbVal === null) {
      const fw = aiExtractFoodWeight(q);
      if (fw) {
        usedNums.add(fw.grams);
        if (fw.food) {
          carbVal = +(fw.grams * fw.food.c / 100).toFixed(1);
          foodInfo = { grams: fw.grams, name: fw.food.name };
        } else {
          weightOnly = fw;
        }
      }
    }

    if (hasBgWord) {
      for (const n of nums) {
        if (!usedNums.has(n)) { bgVal = n; break; }
      }
    }

    if (weightOnly && carbVal === null && bgVal === null) {
      return `الرقم **${weightOnly.grams} جرام** ده وزن الصنف مش كمية الكارب. 🙂\nقل لي اسم الصنف وأقدّر الكارب، أو اكتب الكارب صراحةً (مثال: \`كارب 15\`) وأقدّر لك الكارب فقط. الجرعة تُحسب في حاسبة المنصة.`;
    }

    if (bgVal !== null) {
      if (isMmol && bgVal >= 35) {
        const converted = +(bgVal / MGDL_PER_MMOL).toFixed(1);
        convertedNote = `💡 *ملاحظة وحدة القياس:* الرقم المدخل (${bgVal}) يبدو بوحدة \`mg/dL\`، وبما أن ملف **${p.name}** مضبوط على وحدة **\`mmol/L\`** فقد قمت بتحويله تلقائياً إلى **${converted} mmol/L**.\n\n`;
        bgVal = converted;
      } else if (!isMmol && bgVal > 0 && bgVal <= 28 && !hasCarbWord) {
        const converted = Math.round(bgVal * MGDL_PER_MMOL);
        convertedNote = `💡 *ملاحظة وحدة القياس:* الرقم المدخل (${bgVal}) يبدو بوحدة \`mmol/L\`، وبما أن ملف **${p.name}** مضبوط على وحدة **\`mg/dL\`** فقد قمت بتحويله تلقائياً إلى **${converted} mg/dL**.\n\n`;
        bgVal = converted;
      }

      let resp = convertedNote + `### 🩺 تحليل القراءة الفورية لـ ${p.name} (${bgVal} ${u})\n`;
      if (bgVal < p.low) {
        const isCrit = bgVal < p.critLow;
        resp += `- **الحالة:** ${isCrit ? '🚨 **هبوط حرج في السكر!**' : '⚠️ **هبوط في السكر (أقل من ' + p.low + ' ' + u + ')**'}\n`;
        resp += `- لا تُعطِ أي أنسولين الآن.\n`;
        resp += `- اتبع خطة علاج الهبوط المسجلة من الطبيب في **بطاقة الطوارئ**، وأعد القياس بعد المدة التي حددها الطبيب.\n`;
        resp += `- لو الطفل مش واعي أو مش قادر يبلع أو بيتشنج: اطلب الإسعاف **112** فوراً.\n`;
        return resp;
      }

      if (bgVal > p.high) {
        resp += `- **الحالة:** ${bgVal >= p.critHigh ? '🚨 **ارتفاع شديد يحتاج متابعة الكيتون**' : '⬆️ **ارتفاع فوق النطاق المستهدف (' + p.low + '–' + p.high + ' ' + u + ')**'}\n`;
        resp += `- الجرعة (لو لزم تصحيح) تُحسب في **حاسبة المنصة** بتعليمات الطبيب، ولا أحسبها أنا.\n`;
        resp += `- راجع خطة الطبيب بخصوص الكيتون والسوائل لو الارتفاع مستمر.\n`;
        return resp;
      }

      resp += `- **الحالة:** ✅ **القراءة داخل النطاق المستهدف (${p.low}–${p.high} ${u}).**\n`;
      if (carbVal) resp += `- الكارب المذكور: **${carbVal} جم**. جرعة الوجبة تُحسب في **حاسبة المنصة** بتعليمات الطبيب.`;
      return resp;
    }

    if (carbVal !== null) {
      const head = foodInfo
        ? `**${foodInfo.grams} جم ${foodInfo.name} ≈ ${carbVal} جم كارب** _(تقدير، راجع الملصق الغذائي)_`
        : `**${carbVal} جم كارب**`;
      if (carbVal > 150) {
        return `⚠️ **${carbVal} جرام كارب** رقم كبير جداً لوجبة واحدة.\nتأكد أن الرقم **كارب فعلاً** وليس وزن الصنف.`;
      }
      return `${head}\nالجرعة تُحسب في **حاسبة المنصة** بتعليمات الطبيب، ولا أحسبها أنا.`;
    }
  }

  if (/(قاعدي|ترسيبا|لانتوس|توجيو|tdd|طويل المفعول)/.test(qLower)) {
    return `### ⚖️ الأنسولين القاعدي\nتقييم مناسبة جرعة القاعدي أو تعديلها قرار الطبيب المعالج فقط، ولا أقيّمها ولا أقترح رقماً. جهّز للطبيب قراءات ${p.name} الأخيرة ووزنه الحالي.`;
  }

  if (/(وجب|اقترح|فطور|غداء|عشاء|سناك|طعام|أكل|اكل|تغذية)/.test(qLower)) {
    return generateSmartMealSuggestions(qLower, p);
  }

  let reply = `### 💡 إجابة مباشرة لـ **${p.name}**:\n`;
  if (s.hasData && s.lastVal != null) {
    reply += `- آخر قراءة مسجلة: **${s.lastVal} ${u}** (${s.lastLabel} • ${s.lastTimeAgo}).\n`;
  }
  if (p.missingLabels.length) {
    reply += `- ⚠️ **إعدادات تحتاج استكمالاً في ملف الطفل:** (${p.missingLabels.join('، ')}).\n`;
  }
  reply += `- أقدر أشرح معلومة عامة أو أقدّر كارب صنف. الجرعات تُحسب في حاسبة المنصة بتعليمات الطبيب فقط.`;
  return reply;
}

function buildWelcomeMessage(p) {
  const s = p.stats;
  let statusLine = '';
  if (s.hasData) {
    statusLine = `📊 **ملخص سريع الآن:** آخر قراءة لـ **${p.name}** هي **${s.lastVal} ${p.unit}** (${s.lastLabel} • ${s.lastTimeAgo})، ونسبة البقاء في النطاق المستهدف (**${p.low}–${p.high} ${p.unit}**) هي **${s.tir}%** بمتوسط **${s.allMean} ${p.unit}**.`;
  } else {
    statusLine = `📊 النطاق المستهدف المضبوط لـ **${p.name}** هو **${p.low}–${p.high} ${p.unit}**${p.activeCR ? `` : ''}.`;
  }

  const missingNote = p.missingLabels.length
    ? `\n\n⚠️ *ملاحظة:* ينقص في إعدادات ${p.name} تحديد (**${p.missingLabels.join('، ')}**) لحاسبة الجرعات.`
    : '';

  return `أهلاً بك! أنا **مساعد أسيل الطبي الذكي** 🤖، متصل الآن بملف **${p.name}** الطبي وأتحدث معك بوحدة القياس المختارة لديكم (**\`${p.unit}\`**).\n\n` +
    `${statusLine}${missingNote}\n\n` +
    `يمكنك سؤالي عن أي استفسار عام، أو الضغط على أحد الأزرار بالأسفل، أو كتابة سؤالك. أنا للشرح والفهم فقط: الجرعات تُحسب في حاسبة المنصة بتعليمات الطبيب.`;
}

async function handleAiUserSubmit(rawText) {
  const text = (rawText || '').trim();
  if (!text || !_aiCurrentChild) return;

  const inputEl = $('aiChatInput');
  const sendBtn = $('aiChatSendBtn');
  if (inputEl) inputEl.value = '';
  if (sendBtn) sendBtn.disabled = true;

  appendAiMessage('user', text, false);
  _aiChatHistory.push({ role: 'user', text });

  showAiTyping(true);
  try {
    const profile = getChildClinicalProfile(_aiCurrentChild);
    let replyText = await callGeminiCloudApi(text, profile);
    if (!replyText) {
      await new Promise(r => setTimeout(r, 420));
      replyText = generateSmartClinicalReply(text, profile);
    }

    _aiChatHistory.push({ role: 'assistant', text: replyText });
    showAiTyping(false);
    appendAiMessage('bot', formatAiMarkdown(replyText), true);
    if (looksLikeFeatureRequest(text)) offerSuggestion($('aiChatMessages'), text, 'child');
  } catch (err) {
    console.error('AI Chat Error:', err);
    showAiTyping(false);
    const profile = getChildClinicalProfile(_aiCurrentChild);
    const fallback = generateSmartClinicalReply(text, profile);
    appendAiMessage('bot', formatAiMarkdown(fallback), true);
  } finally {
    if (sendBtn) sendBtn.disabled = false;
    inputEl?.focus();
  }
}

// مساعد صفحة الطفل: داخلي فقط إلى أن يحلّ بديل متوافق طبياً. الخادم يفرض نفس القائمة (INTERNAL_AI_UIDS في functions/gemini.js).
const INTERNAL_AI_UIDS = ['fFpTi0vN6dgv6POokdpzVojIpUt1', 'W12shbxzIEVTb6aUlNxm9QSYLYr1'];

export async function initAiAssistant(parentId, child) {
  if (!INTERNAL_AI_UIDS.includes(auth.currentUser?.uid)) {
    ['aiChatFab', 'btnOpenAiHeader', 'aiChatWidget'].forEach(id => { const el = $(id); if (el) el.remove(); });
    return;
  }
  _aiParentId = parentId;
  _aiCurrentChild = child;

  const fab = $('aiChatFab');
  const headerBtn = $('btnOpenAiHeader');
  const widget = $('aiChatWidget');
  const closeBtn = $('aiBtnClose');
  const resetBtn = $('aiBtnReset');
  const settingsBtn = $('aiBtnSettings');
  const settingsPanel = $('aiSettingsPanel');
  const unitBadge = $('aiUnitBadge');
  const subText = $('aiChildContextSub');
  const form = $('aiChatForm');
  const quickChips = $('aiQuickChips');

  if (!widget) return;

  function renderInitialWelcome() {
    const container = $('aiChatMessages');
    if (!container) return;
    container.innerHTML = '';
    _aiChatHistory = [];
    const freshProfile = getChildClinicalProfile(_aiCurrentChild || child);
    const welcomeMd = buildWelcomeMessage(freshProfile);
    appendAiMessage('bot', formatAiMarkdown(welcomeMd), true);
  }

  function openChat() {
    widget.classList.remove('hidden');
    const container = $('aiChatMessages');
    if (container && container.children.length === 0) {
      renderInitialWelcome();
    }
    setTimeout(() => $('aiChatInput')?.focus(), 100);
  }

  function closeChat() {
    widget.classList.add('hidden');
  }

  fab?.addEventListener('click', (e) => {
    e.preventDefault();
    if (widget.classList.contains('hidden')) openChat();
    else closeChat();
  });

  headerBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    openChat();
  });

  closeBtn?.addEventListener('click', () => closeChat());

  resetBtn?.addEventListener('click', () => {
    renderInitialWelcome();
  });

  settingsBtn?.addEventListener('click', () => {
    settingsPanel?.classList.toggle('hidden');
  });

  const initialProfile = getChildClinicalProfile(child);
  if (unitBadge) unitBadge.textContent = `📏 ${initialProfile.unit}`;
  if (subText) subText.textContent = `متصل بملف: ${initialProfile.name} • الوحدة: ${initialProfile.unit}`;

  Promise.all([
    computeRecentBolusStats(parentId)
  ]).then(() => {
    const fresh = getChildClinicalProfile(child);
    if (unitBadge) unitBadge.textContent = `📏 ${fresh.unit}`;
    if (subText) subText.textContent = `متصل بملف: ${fresh.name} • الوحدة: ${fresh.unit}`;
  }).catch(e => console.warn('Background init warning:', e));

  if (settingsBtn) settingsBtn.style.display = 'none';
  if (settingsPanel) settingsPanel.style.display = 'none';

  quickChips?.querySelectorAll('.ai-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      const promptText = btn.getAttribute('data-prompt');
      if (promptText) handleAiUserSubmit(promptText);
    });
  });

  quickChips?.querySelectorAll('.ai-chip[data-suggest]').forEach(btn => {
    btn.addEventListener('click', () => openSuggestionBox($('aiChatMessages'), '', 'child'));
  });

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = $('aiChatInput')?.value;
    if (val) handleAiUserSubmit(val);
  });
    }
