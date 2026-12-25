// js/child.js 

import { app, auth, db } from './firebase-config.js';
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import { clearSessionData } from './session-clear.js';
import {
  collection, getDocs, query, where, orderBy, limit, doc, getDoc, setDoc, updateDoc, deleteDoc, onSnapshot, serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-functions.js";
import { MGDL_PER_MMOL, glucoseMgdl, getProtocol, labelOf, classifyGlucose } from './child-protocol.js';
import { looksLikeFeatureRequest, openSuggestionBox, offerSuggestion } from './suggest.js?v=1';
import { growthCardHTML } from './who-growth.js';
import { isMealDoc } from './dose-engine.js';
import { setupChildSparkline, renderGlucoseSparkline } from './child-sparkline.js?v=1';
import { setupChildBasal, initBasalTracker } from './child-basal.js?v=1';
import { setupChildEmergency, initEmergencyCard } from './child-emergency.js?v=1';
import { setupChildLabs, getLastLabId, renderLabCard } from './child-labs.js?v=1';
import { setupChildAi, initAiAssistant } from './child-ai.js?v=1';

/* ---- childId ---- */
const params  = new URLSearchParams(location.search);
const parentIdParam = params.get('parentId');
let   childId = params.get('child') || localStorage.getItem('lastChildId');
if (!childId) { location.replace('parent.html?pickChild=1'); throw new Error('Missing child id'); }
localStorage.setItem('lastChildId', childId);

/* ---- DOM ---- */
const $ = id => document.getElementById(id);
const loaderEl        = $('loader');
const childNameEl     = $('childName');
const childMetaEl     = $('childMeta');
const chipRangeEl     = $('chipRange');
const chipCREl        = $('chipCR');
const chipCFEl        = $('chipCF');
const todayMeasuresEl = $('todayMeasures');
const todayMealsEl    = $('todayMeals');
const nextVisitEl     = $('nextVisit');
const goMeasurements  = $('goMeasurements');
const goMeals         = $('goMeals');
const goReports       = $('goReports');
const goVisits        = $('goVisits');
const goChildEdit     = $('goChildEdit');

// روشتة الطبيب
const doctorNoteAlert = $('doctorNoteAlert');
const doctorNoteText  = $('doctorNoteText');

// كارت التحاليل
const openLabsBtn     = $('openLabsBtn');
const openLastPdfBtn  = $('openLastPdfBtn');
const addLabBtn       = $('addLabBtn');

/* ---- أدوات ---- */
function pad(n){ return String(n).padStart(2,'0'); }
function todayStr(){ const d=new Date(); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; }
function calcAge(bd){
  if(!bd) return '-';
  const b=new Date(bd),t=new Date(); let a=t.getFullYear()-b.getFullYear();
  const m=t.getMonth()-b.getMonth();
  if(m<0||(m===0&&t.getDate()<b.getDate())) a--; return a;
}
function loader(show){ loaderEl?.classList.toggle('hidden',!show); }
function setText(el,v){ if(el) el.textContent=(v==null||v==='')?'—':v; }
function setHref(el,url){ if(el) el.href=url; }
function fmt(d){ return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${d.getDate().toString().padStart(2,'0')}`; }
function dayDiff(a,b){ return Math.ceil((a-b)/86400000); }
function addMonths(date,m=4){
  const d=new Date(date); const day=d.getDate();
  d.setMonth(d.getMonth()+m);
  if(d.getDate()<day) d.setDate(0); return d;
}
function monthsDaysBetween(from,to){
  let m=(to.getFullYear()-from.getFullYear())*12+(to.getMonth()-from.getMonth());
  let anchor=addMonths(from,m);
  if(to.getDate()<from.getDate()){m-=1;anchor=addMonths(from,m);}
  const d=Math.max(0,dayDiff(to,anchor)); return {months:Math.max(0,m),days:d};
}
function formatCountdown(baseDate,dueDate){
  const dLeft=dayDiff(dueDate,baseDate);
  if(dLeft<0) return `متأخر ${Math.abs(dLeft)} يوم`;
  if(dLeft===0) return 'اليوم';
  const md=monthsDaysBetween(baseDate,dueDate); const parts=[];
  if(md.months>0) parts.push(`${md.months} شهر`);
  if(md.days>0) parts.push(`${md.days} يوم`);
  return `باقي ${parts.join(' و ')}`;
}

function currentMeal(){
  const h = new Date().getHours();
  if(h >= 5  && h < 11) return { key: 'breakfast', label: 'الفطور' };
  if(h >= 11 && h < 16) return { key: 'lunch', label: 'الغداء' };
  if(h >= 16 && h < 22) return { key: 'dinner', label: 'العشاء' };
  return { key: 'snack', label: 'سناك' };
}




document.getElementById('logoutBtn')?.addEventListener('click',()=>(clearSessionData(), signOut(auth)).catch(()=>{}));

onAuthStateChanged(auth, async (user)=>{
  if(!user){ location.href='index.html'; return; }
  try{
    loader(true);
    let parentId = parentIdParam || localStorage.getItem('selectedParentId') || user.uid;
    let childRef = doc(db,`parents/${parentId}/children/${childId}`);
    let snap = await getDoc(childRef);

    if (!snap.exists() && parentId !== user.uid) {
      const fallbackRef = doc(db, `parents/${user.uid}/children/${childId}`);
      const fallbackSnap = await getDoc(fallbackRef);
      if (fallbackSnap.exists()) {
        parentId = user.uid;
        childRef = fallbackRef;
        snap = fallbackSnap;
      }
    }

    if (!snap.exists()) {
      try {
        const docPatientSnap = await getDoc(doc(db, `doctors/${user.uid}/patients/${childId}`));
        if (docPatientSnap.exists() && docPatientSnap.data()?.parentId) {
          const docParentId = docPatientSnap.data().parentId;
          const docChildRef = doc(db, `parents/${docParentId}/children/${childId}`);
          const docChildSnap = await getDoc(docChildRef);
          if (docChildSnap.exists()) {
            parentId = docParentId;
            childRef = docChildRef;
            snap = docChildSnap;
          }
        }
      } catch (e) {
        console.warn('Doctor patient fallback error:', e);
      }
    }

    if(!snap.exists()){
      alert('لم يتم العثور على ملف الطفل');
      if (parentIdParam && parentIdParam !== user.uid) { location.href = 'doctor-dashboard.html'; }
      else { localStorage.removeItem('lastChildId'); location.replace('parent.html?pickChild=1'); }
      return;
    }
    const c = snap.data();
    const proto = getProtocol(c);
    const isDoctor = parentId !== user.uid;

    /* ---- كارت مؤشرات النمو (عرض استرشادي، WHO 2007) ---- */
    const gcBody = $('growthBody');
    if (gcBody) gcBody.innerHTML = growthCardHTML(c);
    localStorage.setItem('selectedParentId', parentId);
    localStorage.setItem('lastChildId', childId);
    localStorage.setItem('selectedChildId', childId);

    /* ---- إظهار تعليمات الطبيب المباشرة ---- */
    if (c.doctor_note && c.doctor_note.trim() !== '') {
      if(doctorNoteText) doctorNoteText.textContent = c.doctor_note;
      if(doctorNoteAlert) doctorNoteAlert.classList.remove('hidden');
    } else {
      if(doctorNoteAlert) doctorNoteAlert.classList.add('hidden');
    }

    const name = c.identity?.name || c.name || 'طفل';
    const gender = c.identity?.gender || c.gender || '-';
    const dob = c.identity?.dob || c.birthDate || null;
    const ageStr = `${gender === 'female' ? 'أنثى' : (gender === 'male' ? 'ذكر' : gender)} • ${calcAge(dob)} سنة`;
    
    setText(childNameEl, name);
    setText(childMetaEl, ageStr);

    const topAvatar = $('topAvatar');
    if(topAvatar) topAvatar.textContent = name.charAt(0);
    
    const topChildName = $('topChildName');
    if(topChildName) topChildName.textContent = name;
    
    const topChildMeta = $('topChildMeta');
    if(topChildMeta) topChildMeta.textContent = ageStr;
    
    const breadChildName = $('breadChildName');
    if(breadChildName) breadChildName.textContent = name;
    
    // --- تحديث روابط وأزرار الشريط العلوي وفق دور المستخدم ---
    const safeChild = encodeURIComponent(childId);
    const safeParent = encodeURIComponent(parentId);
    const qDoc = `?child=${safeChild}&parentId=${safeParent}`;
    const qChild = `?child=${safeChild}`;
    const qDocParams = isDoctor ? qDoc : qChild;
    const workstationUrl = `doctor-child.html${qDoc}`;

    const parentNav = $('parentNav');
    const doctorNav = $('doctorNav');
    const backBtn = $('backBtn');
    const breadRoot = $('breadRootLink');

    if (isDoctor) {
      if (parentNav) { parentNav.classList.add('hidden'); parentNav.style.display = 'none'; }
      if (doctorNav) { doctorNav.classList.remove('hidden'); doctorNav.style.display = 'flex'; }

      $('navDocStation')?.setAttribute('href', workstationUrl);
      $('navDocReports')?.setAttribute('href', `reports.html${qDoc}`);
      $('navDocLabs')?.setAttribute('href', `labs.html${qDoc}`);
      $('navDocVisits')?.setAttribute('href', `visits.html${qDoc}`);
      $('navDocDoses')?.setAttribute('href', `${workstationUrl}#protocolSection`);

      if (backBtn) {
        backBtn.classList.remove('hidden');
        backBtn.textContent = '🏠 رجوع للوحة العيادة';
        backBtn.onclick = () => location.href = 'doctor-dashboard.html';
      }

      if (breadRoot) {
        breadRoot.textContent = 'عيادتي (قائمة المرضى) 👨‍⚕️';
        breadRoot.href = 'doctor-dashboard.html';
      }
      if (breadChildName) {
        breadChildName.href = workstationUrl;
      }
    } else {
      if (doctorNav) { doctorNav.classList.add('hidden'); doctorNav.style.display = 'none'; }
      if (parentNav) { parentNav.classList.remove('hidden'); parentNav.style.display = 'flex'; }

      $('navHome')?.setAttribute('href', `child.html${qChild}`);
      $('navMeas')?.setAttribute('href', `measurements.html${qChild}`);
      $('navMeals')?.setAttribute('href', `meals.html${qChild}`);
      $('navReports')?.setAttribute('href', `reports.html${qChild}`);
      $('navLabs')?.setAttribute('href', `labs.html${qChild}`);
      $('navVisits')?.setAttribute('href', `visits.html${qChild}`);

      if (backBtn) {
        backBtn.classList.add('hidden');
      }

      if (breadRoot) {
        breadRoot.textContent = 'أطفالي 👨‍👩‍👧‍👦';
        breadRoot.href = 'parent.html';
      }
      if (breadChildName) {
        breadChildName.href = `child.html${qChild}`;
      }
    }

    const unit = proto.unit;
    const min = proto.limits.low;
    const max = proto.limits.high;
    const cf = proto.CF;
    const meal = currentMeal();
    const crNow = proto.CR[meal.key] ?? '—';

    setText(chipRangeEl, `النطاق الطبيعي: ${min}–${max} ${unit}`);
    setText(chipCREl,    `CR (${meal.label}): ${crNow}`);
    setText(chipCFEl,    `التصحيحي: ${cf != null ? cf : '—'}`);
    { const rd = c && c.settingsReviewDate; const el = $('chipReview'); if (el) el.textContent = /^\d{4}-\d{2}-\d{2}$/.test(rd || '') ? rd : '—'; }

    setHref(goMeasurements,`measurements.html${qDocParams}`);
    setHref(goMeals,       `meals.html${qDocParams}`);
    setHref(goReports,     `reports.html${qDocParams}`);
    setHref(goVisits,      `visits.html${qDocParams}`);
    setHref(goChildEdit,   `child-edit.html?parentId=${encodeURIComponent(parentId)}&id=${encodeURIComponent(childId)}`);

    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const todayStrFormat = todayStr();

    const measRef  = collection(db,`parents/${parentId}/children/${childId}/measurements`);
    const visRef   = collection(db,`parents/${parentId}/children/${childId}/visits`);

    onSnapshot(query(measRef, where('when', '>=', startOfDay), where('when', '<', endOfDay)), (snap) => {
      setText(todayMeasuresEl, snap.docs.filter(d => !d.data().doseOnly).length);
    });

    // الوجبات تُخزَّن داخل measurements (وليس مجموعة meals)
    onSnapshot(query(measRef, where('date', '==', todayStrFormat)), (snap) => {
      setText(todayMealsEl, snap.docs.filter(d => isMealDoc(d.data())).length);
    });

    // موعد المتابعة القادمة = followUpDate (وليس تاريخ الزيارة المسجّلة)
    const snapVisit = await getDocs(query(visRef, where('followUpDate','>=',todayStrFormat), orderBy('followUpDate','asc'), limit(1)));
    let displayFollow = '—';
    if(!snapVisit.empty){
      const nf  = snapVisit.docs[0].data().followUpDate||'—';
      const due = new Date(nf);
      displayFollow = `${nf} — ${formatCountdown(new Date(), due)}`;
    }
    setText(nextVisitEl, displayFollow);

    await renderGlucoseSparkline(parentId, c);
    await renderLabCard(parentId);
    await initBasalTracker(parentId, c);
    initEmergencyCard(user, c, { parentId, childId });
    setHref($('radarAddMeasBtn'), `measurements.html${qDocParams}`);
    await initAiAssistant(parentId, c);

    addLabBtn?.addEventListener('click',e=>{ e.stopPropagation(); location.href=`labs.html${qDocParams}`; });
    openLabsBtn?.addEventListener('click',e=>{ e.stopPropagation(); location.href=`labs.html${qDocParams}`; });
    openLastPdfBtn?.addEventListener('click',async e=>{
      e.stopPropagation();
      const lastId=await getLastLabId(parentId);
      if(lastId) window.open(`labs.html${qDocParams}&lab=${encodeURIComponent(lastId)}`,'_blank');
      else location.href=`labs.html${qDocParams}`;
    });

  }catch(err){ console.error(err); alert('حدث خطأ غير متوقع'); }
  finally{ loader(false); }
});

// الأقسام المنقولة (رسم السكر، القاعدي، الطوارئ، التحاليل، المساعد الذكي) تأخذ ما تحتاجه من هنا (قراءة فقط)
const sharedDeps = {
  get childId() { return childId; },
  pad, todayStr, loader, setText, calcAge, fmt, dayDiff, addMonths, currentMeal
};
setupChildSparkline(sharedDeps);
setupChildBasal(sharedDeps);
setupChildEmergency(sharedDeps);
setupChildLabs(sharedDeps);
setupChildAi(sharedDeps);
