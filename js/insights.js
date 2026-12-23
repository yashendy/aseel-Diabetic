// js/insights.js - محرك الأنماط الاسترشادية (دالة نقية، بلا DOM ولا Firebase).
// نُقل حرفيًا من صفحة الدكتور (doctor-child.js) ليستخدمه التقرير والطباعة وصفحة الدكتور بنفس المنطق والنصوص.
// المخرجات ملاحظات استرشادية من قراءات متفرقة وليست حساسًا مستمرًا، والقرار العلاجي للطبيب المعالج.
//
// readings: [{ val, when: Date, slotKey, ins }]  (val بنفس وحدة limits وunit)
// limits:   { low, high }   unit: 'mg/dL' | 'mmol/L'   injectionMap: { zone: 'lump' | ... }

export const STABLE_PATTERN = {
  title: 'استقرار المؤشرات والأنماط السريرية ✅',
  badge: 'ممتاز ومستقر',
  cls: 'good',
  desc: 'لم يتم رصد أي أنماط لهبوط متكرر، ظاهرة الفجر، أو خلل في معاملات الوجبات خلال الفترة المحددة.',
  rec: '🎉 الخطة العلاجية الحالية تحقق نتائج متوازنة ومنضبطة وفق المعايير السريرية.'
};

export const PATTERNS_DISCLAIMER = 'ملاحظات استرشادية من قراءات متفرقة وليست من حساس مستمر. القرار العلاجي للطبيب المعالج.';

export function detectClinicalPatterns({ readings = [], limits = { low: 70, high: 180 }, unit = 'mg/dL', injectionMap = {} } = {}) {
  const sysUnit = unit;
  const sysLimits = limits;
  const valid = readings.filter(x => x && x.val !== null && x.val !== undefined && Number.isFinite(+x.val) && x.when instanceof Date && !isNaN(x.when));
  const patterns = [];
  if (!valid.length) return patterns;
  const chrono = [...valid].sort((a, b) => a.when - b.when);

  // 1. ظاهرة الفجر (Dawn Phenomenon)
  const isMmol = String(sysUnit).includes('mmol');
  const fastingHighThreshold = isMmol ? 7.2 : 130;
  const nocturnalLowThreshold = isMmol ? 4.0 : 72;
  const morningWakeSlots = ['FASTING', 'WAKE', 'PRE_BREAKFAST'];

  const morningReadings = chrono.filter(x => morningWakeSlots.includes(x.slotKey));
  const nightReadings = chrono.filter(x => x.slotKey === 'DURING_SLEEP' || x.slotKey === 'BEDTIME');

  if (morningReadings.length >= 3) {
    const highMornings = morningReadings.filter(x => x.val > fastingHighThreshold);
    const morningHighPct = highMornings.length / morningReadings.length;
    const hasNightHypos = nightReadings.some(x => x.val < nocturnalLowThreshold);

    if (morningHighPct >= 0.45 && !hasNightHypos) {
      patterns.push({
        title: 'ظاهرة الفجر السريرية (Dawn Phenomenon)',
        badge: 'ارتفاع فجر',
        cls: 'warn',
        desc: `تم رصد ارتفاع متكرر لسكر الصباح الباكر (${highMornings.length} مرات من أصل ${morningReadings.length}) مع خلو فترة الليل من أي هبوطات مسجلة.`,
        rec: '💡 التوصية السريرية: يُنصح بضبط توقيت جرعة الإنسولين القاعدي (تأخيرها أو تقديمها)، أو مراجعة جرعة القاعدي لتغطية إفراز الكورتيزول وهرمون النمو فجراً.'
      });
    }
  }

  // 2. تأثير سوموجي (Somogyi Rebound)
  let somogyiEvents = 0;
  for (let i = 0; i < chrono.length - 1; i++) {
    const curr = chrono[i];
    const next = chrono[i + 1];
    const diffHours = (next.when - curr.when) / (1000 * 60 * 60);

    const isNight = curr.slotKey === 'DURING_SLEEP' || (curr.when.getHours() >= 0 && curr.when.getHours() <= 5);
    const isMorning = morningWakeSlots.includes(next.slotKey) || (next.when.getHours() >= 6 && next.when.getHours() <= 10);

    if (isNight && curr.val < sysLimits.low && isMorning && next.val > sysLimits.high && diffHours <= 9) {
      somogyiEvents++;
    }
  }

  if (somogyiEvents >= 1) {
    patterns.push({
      title: 'تأثير سوموجي والارتداد السكري (Somogyi Rebound)',
      badge: 'هبوط ارتدادي حرج',
      cls: 'crit',
      desc: `رُصد ارتداد عكسي (${somogyiEvents} مرات) لهبوط غير معالج أثناء النوم تبعه قفزة سكر حادة في قراءة الصباح.`,
      rec: '⚠️ التوصية السريرية: تجنب رفع الجرعة القاعدية صباحاً، بل يجب تقليل جرعة الإنسولين المسائي أو توفير سناك بروتيني خفيف قبل النوم لمنع الهبوط الليلي.'
    });
  }

  // 3. خلل معاملات الكارب حسب الوجبات (Meal-by-Meal CR Mismatch)
  const mealPairs = [
    { name: 'الإفطار', pre: 'PRE_BREAKFAST', post: 'POST_BREAKFAST', crKey: 'breakfast' },
    { name: 'الغداء', pre: 'PRE_LUNCH', post: 'POST_LUNCH', crKey: 'lunch' },
    { name: 'العشاء', pre: 'PRE_DINNER', post: 'POST_DINNER', crKey: 'dinner' }
  ];

  mealPairs.forEach(meal => {
    const postVals = chrono.filter(x => x.slotKey === meal.post);
    if (postVals.length >= 3) {
      const highPosts = postVals.filter(x => x.val > sysLimits.high);
      const lowPosts = postVals.filter(x => x.val < sysLimits.low);

      if (highPosts.length / postVals.length >= 0.45) {
        patterns.push({
          title: `خلل معامل كارب وجبة ${meal.name} (CR Inadequacy)`,
          badge: 'ارتفاع بعد الأكل',
          cls: 'warn',
          desc: `السكر بعد ${meal.name} يرتفع فوق الهدف في ${Math.round((highPosts.length / postVals.length) * 100)}% من القراءات.`,
          rec: `💡 التوصية السريرية: معامل كارب ${meal.name} الحالي ضعيف. يُنصح بخفض رقم الـ CR (مثلاً من 15 إلى 12 غرام/وحدة) أو التأكد من إعطاء الجرعة قبل الأكل بـ 15 دقيقة.`
        });
      } else if (lowPosts.length / postVals.length >= 0.25) {
        patterns.push({
          title: `فرط جرعة وجبة ${meal.name} (Aggressive CR)`,
          badge: 'هبوط بعد الأكل',
          cls: 'crit',
          desc: `يتعرض الطفل لهبوط متكرر بعد وجبة ${meal.name} في ${Math.round((lowPosts.length / postVals.length) * 100)}% من الحالات.`,
          rec: `⚠️ التوصية السريرية: رفع رقم معامل الكارب (مثلاً من 12 إلى 15 غرام/وحدة) لتخفيف وحدات الإنسولين السريع للوجبة.`
        });
      }
    }
  });

  // 4. كفاءة معامل التصحيح (CF Effectiveness)
  let failedCorrections = 0;
  let totalCorrections = 0;
  for (let i = 0; i < chrono.length - 1; i++) {
    const curr = chrono[i];
    const next = chrono[i + 1];
    const diffHours = (next.when - curr.when) / (1000 * 60 * 60);

    if (curr.val > sysLimits.high && curr.ins > 0 && diffHours >= 2 && diffHours <= 4.5) {
      totalCorrections++;
      if (next.val > sysLimits.high) {
        failedCorrections++;
      }
    }
  }

  if (totalCorrections >= 2 && (failedCorrections / totalCorrections) >= 0.5) {
    patterns.push({
      title: 'ضعف فاعلية معامل التصحيح (Under-correction)',
      badge: 'تصحيح غير فعال',
      cls: 'warn',
      desc: `في ${Math.round((failedCorrections / totalCorrections) * 100)}% من جرعات التصحيح، استمر السكر مرتفعاً بعد ساعتين إلى 4 ساعات من الجرعة.`,
      rec: '💡 التوصية السريرية: معامل التصحيح الحالي مرتفع وضعيف. يُنصح بخفض قيمته (مثلاً من 50 إلى 40 mg/dL لكل وحدة) لزيادة قوة جرعة التصحيح.'
    });
  }

  // 5. معامل التذبذب الجلايسيمي المرتفع (CV% Instability)
  const vals = valid.map(x => x.val);
  const mean = vals.reduce((a, b) => a + b, 0) / valid.length;
  const variance = vals.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / valid.length;
  const cvVal = Math.round((Math.sqrt(variance) / mean) * 100);

  if (cvVal > 36) {
    patterns.push({
      title: `تذبذب جلايسيمي مرتفع (Glycemic Variability CV: ${cvVal}%)`,
      badge: 'تذبذب غير آمن',
      cls: 'crit',
      desc: `تجاوز معامل التباين حاجز الـ 36% المعياري، مما يشير إلى أرجحة خطيرة بين الارتفاع والانخفاض.`,
      rec: '⚠️ التوصية السريرية: تجنب التغيير العنيف في الجرعات. ركز أولاً على تثبيت مواعيد الوجبات وحساب الكارب قبل خفض المتوسط العام لتفادي نوبات الهبوط.'
    });
  }

  // 6. تكتلات دهنية في خريطة الحقن (Lipohypertrophy Conflict)
  const imap = injectionMap || {};
  const lumpZones = [];
  const ZONE_NAMES = {
    abd_top_right: 'البطن يمين علوي',
    abd_top_left: 'البطن يسار علوي',
    abd_bottom_right: 'البطن يمين سفلي',
    abd_bottom_left: 'البطن يسار سفلي',
    arm_right: 'الذراع الأيمن',
    arm_left: 'الذراع الأيسر',
    thigh_right: 'الفخذ الأيمن',
    thigh_left: 'الفخذ الأيسر'
  };

  for (const k in imap) {
    if (imap[k] === 'lump') {
      lumpZones.push(ZONE_NAMES[k] || k);
    }
  }

  if (lumpZones.length > 0) {
    patterns.push({
      title: 'تكتلات دهنية نشطة في مناطق الحقن (Lipohypertrophy)',
      badge: 'تكتل موضعي 🚨',
      cls: 'warn',
      desc: `تم توثيق وجود تكتلات دهنية في: (${lumpZones.join('، ')}). الحقن في هذه المناطق يؤدي إلى امتصاص بطيء أو عشوائي للإنسولين وارتفاعات غير مبررة.`,
      rec: '💡 التوصية السريرية: التأكيد على الأسرة بإراحة هذه المناطق تماماً لمدة 2-3 أشهر واستخدام المناطق السليمة حصراً.'
    });
  }

  return patterns;
}
