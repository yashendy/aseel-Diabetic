// ✅ مهم: تأكد أن هذا المسار صحيح ويُصدّر { db, auth }
import { db, auth } from "./firebase-config.js";
import { parseCSVObjects } from "./csv-objects.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import { collection, query, where, getDocs, doc, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";

// عناصر
const $file = document.getElementById('file');
const $run  = document.getElementById('run');
const $dry  = document.getElementById('dry');
const $saveFlags = document.getElementById('save');
const $log  = document.getElementById('log');
const $bar  = document.getElementById('bar');
const $pct  = document.getElementById('pct');
const $authState = document.getElementById('authState');

// لوج + بروجرِس
function log(line){ $log.textContent += "\n" + line; $log.scrollTop = $log.scrollHeight; }
function setProgress(i, n){
  const p = n ? Math.round((i/n)*100) : 0;
  $bar.style.width = p + '%'; $pct.textContent = p + '%';
}

// CSV
// parseCSV: quote-aware parser from js/csv-objects.js
const parseCSV = parseCSVObjects;

// تحويل صف USDA → nutrMapUSDA
function toNutrMapUSDA(row){
  const ids = ["203","204","205","269","291","307","601","606","301","303","306","320","401","328","323"];
  const labels = {
    "203":"بروتين","204":"دهون","205":"كربوهيدرات","269":"سكر","291":"ألياف",
    "307":"صوديوم","601":"كوليسترول","606":"دهون مشبعة","301":"كالسيوم",
    "303":"حديد","306":"بوتاسيوم","320":"Vit A","401":"Vit C","328":"Vit D","323":"Vit E"
  };
  const units = { "203":"g","204":"g","205":"g","269":"g","291":"g","307":"mg","601":"mg","606":"g","301":"mg","303":"mg","306":"mg","320":"µg","401":"mg","328":"µg","323":"mg" };
  const map = {};
  for(const id of ids){
    const val = Number(row[id] ?? '');
    if(Number.isFinite(val)) map[id] = { label_ar: labels[id]||id, unit: units[id]||'', per100: val };
  }
  return map;
}

// استنتاج أعلام الأنظمة من القيم
function computeDietFlagsFromUSDA(n){
  const get=(id,d=0)=> Number(n?.[id]?.per100 ?? d);
  const sugar=get("269"), carbs=get("205"), fat=get("204"), sat=get("606"), na=get("307"), chol=get("601");
  return {
    low_sugar:  sugar <= 5,
    low_carb:   carbs <= 10,
    low_fat:    fat   <= 3,
    low_satfat: sat   <= 1.5,
    low_sodium: na    <= 120,
    low_chol:   chol  <= 20
  };
}

// البحث عن الصنف
async function findByName(name_ar, name_en){
  const name = (name_ar || name_en || '').trim();
  if(!name) return null;
  const col = collection(db, "admin/global/foodItems");
  const qs = await getDocs(query(col, where("name","==", name)));
  return qs.docs[0] ?? null;
}
async function findByExternalId(extId){
  const col = collection(db, "admin/global/foodItems");
  const qs = await getDocs(query(col, where("external_id","==", String(extId))));
  return qs.docs[0] ?? null;
}

// Gate: لازم المستخدم يكون مسجّل دخول
let currentUser = null;
onAuthStateChanged(auth, (u)=>{
  currentUser = u || null;
  $authState.textContent = currentUser ? `تم تسجيل الدخول: ${currentUser.email || currentUser.uid}` : "غير مسجّل دخول";
});

async function ensureAuth(){
  if(!currentUser){
    alert("سجّل دخولك كأدمن أولًا من admin.html (نفس الدومين) ثم ارجع هنا.");
    throw new Error("AUTH_REQUIRED");
  }
}

// الاستيراد
async function runImport({dryRun=false, flagsOnly=false}){
  await ensureAuth();

  const f = $file.files?.[0];
  if(!f){ alert("اختر ملف أولاً"); return; }

  const text = await f.text();
  const rows = f.name.endsWith('.json') ? JSON.parse(text) : parseCSV(text);
  $log.textContent = 'بدء المعالجة…'; setProgress(0, rows.length);

  let ok=0, fail=0, i=0;
  const byId = document.querySelector('input[name="lookup"]:checked').value === 'id';

  for(const r of rows){
    i++; setProgress(i, rows.length);
    try{
      const nutrMapUSDA = toNutrMapUSDA(r);
      const dietFlags   = computeDietFlagsFromUSDA(nutrMapUSDA);

      const refDoc = byId ? await findByExternalId(r.external_id || r.fdc_id || r.id)
                          : await findByName(r.name_ar, r.name_en);

      if(!refDoc){ fail++; log(`❌ غير موجود: ${r.name_ar||r.name_en||r.external_id||'??'}`); continue; }

      if(dryRun){ log(`🛈 فحص: ${refDoc.id} — nutrMapUSDA + dietFlags`); continue; }

      const payload = flagsOnly
        ? { dietFlags, updatedAt: serverTimestamp() }
        : { nutrMapUSDA, dietFlags, updatedAt: serverTimestamp() };

      await updateDoc(doc(db, "admin/global/foodItems", refDoc.id), payload);
      ok++; log(`✅ تم: ${r.name_ar||r.name_en||refDoc.id}`);
    }catch(e){
      fail++; log(`⚠️ خطأ: ${(r.name_ar||r.name_en)||'??'} — ${e.message||e}`);
    }
  }
  log('\\n— اكتمل —');
  log(`✔️ نجاح: ${ok} — ❌ فشل: ${fail}`);
}

// ربط الأزرار
document.getElementById('run').addEventListener('click', ()=> runImport({dryRun:false, flagsOnly:false}));
document.getElementById('dry').addEventListener('click', ()=> runImport({dryRun:true,  flagsOnly:false}));
document.getElementById('save').addEventListener('click', ()=> runImport({dryRun:false, flagsOnly:true}));

// ملاحظة: رسائل "A listener indicated an asynchronous response..." جاية من إضافات المتصفح.
// لو ظهرت، جرّب Incognito أو عطّل الإضافات—مش خطأ من الصفحة.
