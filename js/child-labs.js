// js/child-labs.js
// بطاقة آخر التحاليل (HbA1c) وموعد التحليل القادم
// نُقل حرفيًا من js/child.js (القسم المقابل) بلا تغيير في المنطق.
// الفرق الوحيد: ما كان يعتمد على متغيرات child.js (childId, setText, ...) يصله الآن من setupChildLabs
import { db } from './firebase-config.js';
import { collection, getDocs, query, orderBy, limit } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";

const $ = id => document.getElementById(id);
const labCard         = $('labCard');
const labHba1cVal     = $('labHba1cVal');
const labHba1cDelta   = $('labHba1cDelta');
const labLastSince    = $('labLastSince');
const labLastDate     = $('labLastDate');
const labDueBadge     = $('labDueBadge');
const progressFill    = $('progressFill');
const progressLabel   = $('progressLabel');
let deps;
export function setupChildLabs(d) { deps = d; }

export async function getLastLabId(uid){
  const sn=await getDocs(query(collection(db,`parents/${uid}/children/${deps.childId}/labs`),orderBy('when','desc'),limit(1)));
  return sn.empty?null:sn.docs[0].id;
}

export async function renderLabCard(uid){
  if(!labCard) return;
  const sn=await getDocs(query(collection(db,`parents/${uid}/children/${deps.childId}/labs`),orderBy('when','desc'),limit(4)));
  const labs=sn.docs.map(d=>({id:d.id,...d.data()}));

  if(!labs.length){
    deps.setText(labHba1cVal,'—'); if(labHba1cVal) labHba1cVal.className='value tone';
    deps.setText(labHba1cDelta,'لا توجد بيانات');
    deps.setText(labLastSince,'—'); deps.setText(labLastDate,'—');
    deps.setText(labDueBadge,'لا توجد تقارير بعد'); if(labDueBadge) labDueBadge.className='pill tiny';
    if(progressFill) progressFill.style.width='0%'; deps.setText(progressLabel,'—');
    if(window._spark) window._spark.destroy(); return;
  }

  const last=labs[0], prev=labs[1]||null;
  const when=last.when?.toDate?last.when.toDate():(last.date?new Date(last.date):new Date());
  deps.setText(labLastDate,deps.fmt(when));
  deps.setText(labLastSince,`${deps.dayDiff(new Date(),when)} يوم`);
  const hba=last?.hba1c?.value;
  window._aiLastHba1c = (hba!=null && !Number.isNaN(Number(hba))) ? { value: Number(hba).toFixed(1), date: deps.fmt(when) } : null;

  if(hba==null||Number.isNaN(Number(hba))){
    deps.setText(labHba1cVal,'—'); if(labHba1cVal) labHba1cVal.className='value tone';
  } else {
    const v=Number(hba); deps.setText(labHba1cVal,`${v.toFixed(1)}%`);
    let tone='good'; if(v>=7.5&&v<=9) tone='mid'; if(v>9) tone='bad';
    if(labHba1cVal) labHba1cVal.className=`value tone ${tone}`;
  }
  if(prev?.hba1c?.value!=null&&hba!=null){
    const pv=Number(prev.hba1c.value);
    if(!Number.isNaN(pv)){
      const diff=Number(hba)-pv; const sign=diff>0?'+':(diff<0?'−':'±');
      deps.setText(labHba1cDelta,`مقارنة بالسابق: ${sign}${Math.abs(diff).toFixed(1)}%`);
      if(labHba1cVal) labHba1cVal.title=`السابق: ${pv.toFixed(1)}% • الفرق: ${sign}${Math.abs(diff).toFixed(1)}%`;
    }
  } else { deps.setText(labHba1cDelta,'—'); if(labHba1cVal) labHba1cVal.title='—'; }

  const nextDue=last.nextDue?.toDate?last.nextDue.toDate():deps.addMonths(when,4);
  const daysToDue=deps.dayDiff(nextDue,new Date());
  if(daysToDue<0){ deps.setText(labDueBadge,`متأخر — ${deps.fmt(nextDue)}`); if(labDueBadge) labDueBadge.className='pill tiny bad'; }
  else if(daysToDue<=14){ deps.setText(labDueBadge,`قرب الموعد — ${deps.fmt(nextDue)}`); if(labDueBadge) labDueBadge.className='pill tiny warn'; }
  else { deps.setText(labDueBadge,`التحليل القادم: ${deps.fmt(nextDue)}`); if(labDueBadge) labDueBadge.className='pill tiny ok'; }

  const sorted=[...labs].reverse();
  const chartLabels=sorted.map(l=>{const d=l.when?.toDate?l.when.toDate():(l.date?new Date(l.date):new Date());return deps.fmt(d);});
  const chartData=sorted.map(l=>{const v=l?.hba1c?.value;return(v==null||Number.isNaN(Number(v)))?null:Number(v);});
  if(window._spark) window._spark.destroy();
  const ctx=document.getElementById('hbaSpark')?.getContext('2d');
  if(!ctx) return;
  window._spark=new Chart(ctx,{
    type:'line',
    data:{ labels:chartLabels, datasets:[{data:chartData,borderColor:'#8E24AA',backgroundColor:'rgba(142,36,170,0.08)',pointRadius:1.5,tension:.25,fill:false,spanGaps:true}] },
    options:{ responsive:true, plugins:{legend:{display:false},tooltip:{enabled:true}}, elements:{point:{hitRadius:6}}, scales:{x:{display:false},y:{display:false,suggestedMin:5,suggestedMax:12}} }
  });
}
