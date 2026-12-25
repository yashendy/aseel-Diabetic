// js/child-sparkline.js
// رسم السكر المصغّر في لوحة الطفل
// نُقل حرفيًا من js/child.js (القسم المقابل) بلا تغيير في المنطق.
// الفرق الوحيد: ما كان يعتمد على متغيرات child.js (childId, setText, ...) يصله الآن من setupChildSparkline
import { db } from './firebase-config.js';
import { collection, getDocs, query, orderBy, limit } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { MGDL_PER_MMOL, glucoseMgdl, getProtocol, classifyGlucose } from './child-protocol.js';

const $ = id => document.getElementById(id);
let deps;
export function setupChildSparkline(d) { deps = d; }

function timeAgo(date) {
  if (!date) return '';
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return 'الآن';
  if (diffMins < 60) return `منذ ${diffMins} دقيقة`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `منذ ${diffHours} ساعة`;
  const diffDays = Math.floor(diffHours / 24);
  return `منذ ${diffDays} يوم`;
}

function glucoseState(v, child){
  if(v == null) return null;
  const proto = getProtocol(child);
  switch (classifyGlucose(v, proto.limits)) {
    case 'critLow':  return { cls: 'crit-low',  label: 'حرج منخفض 🚨', color: '#dc2626' };
    case 'critHigh': return { cls: 'crit-high', label: 'حرج مرتفع 🚨', color: '#dc2626' };
    case 'low':      return { cls: 'low',       label: 'منخفض ↓',     color: '#3b82f6' };
    case 'high':     return { cls: 'high',      label: 'مرتفع ↑',     color: '#f59e0b' };
    default:         return { cls: 'ok',        label: 'في النطاق ✅', color: '#10b981' };
  }
}

function pointColors(readings, child){
  return readings.map(r => glucoseState(r, child)?.color ?? '#10b981');
}

export async function renderGlucoseSparkline(uid, child){
  const container = $('glucoseSparkContainer');
  if(!container) return;

  const ref  = collection(db,`parents/${uid}/children/${deps.childId}/measurements`);
  const snap = await getDocs(query(ref, orderBy('when','desc'), limit(50)));

  if(snap.empty){
    container.innerHTML = '<p class="u03824b53">لا توجد قراءات مسجلة بعد. ابدأ بتسجيل أول قراءة اليوم!</p>';
    return;
  }

  const proto = getProtocol(child);
  const unit = proto.unit;
  const isMmol = unit === 'mmol/L';

  const points = snap.docs.map(d=>{
    const data = d.data();
    let val = null;
    const mgv = glucoseMgdl(data, unit);
    if (mgv !== null) val = isMmol ? +(mgv / MGDL_PER_MMOL).toFixed(1) : Math.round(mgv);
    const when = data.when?.toDate ? data.when.toDate() : (data.when ? new Date(data.when) : null);
    return { val, when, slotKey: data.slotKey, state: data.state };
  }).filter(p=>p.val != null && !isNaN(p.val) && p.when).reverse();

  if(!points.length){
    container.innerHTML = '<p class="u58fd7644">لا توجد قراءات صالحة للعرض</p>';
    return;
  }

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayPoints = points.filter(p => p.when >= startOfToday);

  const last = points[points.length-1];
  const gs   = glucoseState(last.val, child);
  const timeAgoText = timeAgo(last.when);

  const vals   = points.map(p=>p.val);
  const minVal = isMmol ? Math.min(...vals).toFixed(1) : Math.min(...vals);
  const maxVal = isMmol ? Math.max(...vals).toFixed(1) : Math.max(...vals);
  
  const low  = proto.limits.low;
  const high = proto.limits.high;

  const todayVals = todayPoints.map(p => p.val);
  const todayAvg = todayVals.length
    ? (isMmol ? (todayVals.reduce((a,b)=>a+b,0)/todayVals.length).toFixed(1) : Math.round(todayVals.reduce((a,b)=>a+b,0)/todayVals.length))
    : (isMmol ? (vals.reduce((a,b)=>a+b,0)/vals.length).toFixed(1) : Math.round(vals.reduce((a,b)=>a+b,0)/vals.length));

  const relevantPoints = todayPoints.length ? todayPoints : points;
  const inRange = relevantPoints.filter(p=>p.val>=low && p.val<=high).length;
  const tir = Math.round(inRange / relevantPoints.length * 100);

  container.innerHTML = `
    <div class="u3047c195">
      <div class="u747a392f">
        <span class="ucd8c5177">📊 تحليل الجلوكوز الحي</span>
        <span style="background:${gs?.color??'#10b981'}22;color:${gs?.color??'#10b981'};border:1px solid ${gs?.color??'#10b981'}55;
              padding:3px 12px;border-radius:999px;font-size:13px;font-weight:700">
          آخر قراءة: ${last.val} ${unit} (${gs?.label??''}) • ${timeAgoText}
        </span>
      </div>
    </div>

    <div class="ud4f05964">
      <div class="uf9d00697">
        <div class="u69be9569">${todayAvg}</div>
        <div class="ub432e682">${todayVals.length ? 'متوسط اليوم' : 'المتوسط العام'} (${unit})</div>
      </div>
      <div class="u1cfa6479">
        <div class="u4d1200db">${tir}%</div>
        <div class="ub432e682">داخل النطاق (TIR)</div>
      </div>
      <div class="u6ea01e15">
        <div class="u820c5abb">${minVal}</div>
        <div class="ub432e682">الأدنى (${unit})</div>
      </div>
      <div class="u7df446a0">
        <div class="uea8c2f18">${maxVal}</div>
        <div class="ub432e682">الأعلى (${unit})</div>
      </div>
    </div>

    <div class="u8f817dcc">
      <canvas id="glucoseSparkCanvas"></canvas>
    </div>
  `;

  const colors = pointColors(vals, child);
  const ctx = $('glucoseSparkCanvas')?.getContext('2d');
  if(!ctx) return;

  const labels = points.map(p=>{
    const d=p.when;
    return `${deps.pad(d.getDate())}/${deps.pad(d.getMonth()+1)} ${deps.pad(d.getHours())}:${deps.pad(d.getMinutes())}`;
  });

  if (window._glucoseChart) {
    try { window._glucoseChart.destroy(); } catch(e){}
  }

  const minGraphVal = Math.max(0, Math.min(...vals, low) - (isMmol ? 0.5 : 10));
  const maxGraphVal = Math.max(...vals, high) + (isMmol ? 0.5 : 15);

  window._glucoseChart = new Chart(ctx,{
    type:'line',
    data:{
      labels,
      datasets:[
        {
          label: `الحد الأدنى (${low} ${unit})`,
          data: Array(vals.length).fill(low),
          borderColor: '#10b981',
          borderWidth: 1.5,
          borderDash: [5, 5],
          pointRadius: 0,
          pointHoverRadius: 0,
          fill: false,
          order: 3
        },
        {
          label: `الحد الأعلى (${high} ${unit})`,
          data: Array(vals.length).fill(high),
          borderColor: '#10b981',
          borderWidth: 1.5,
          borderDash: [5, 5],
          pointRadius: 0,
          pointHoverRadius: 0,
          fill: '-1',
          backgroundColor: 'rgba(16, 185, 129, 0.07)',
          order: 2
        },
        {
          label: 'رادار الجلوكوز',
          data: vals,
          borderColor: '#3b82f6',
          borderWidth: 2.2,
          pointBackgroundColor: colors,
          pointBorderColor: colors,
          pointRadius: vals.length>30 ? 2 : 4,
          pointHoverRadius: 6,
          tension: 0.3,
          fill: { target: 'origin', above: 'rgba(59,130,246,0.06)' },
          order: 1
        }
      ]
    },
    options:{
      responsive: true, maintainAspectRatio: false,
      plugins:{
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => {
              if (ctx.dataset.label && ctx.dataset.label.includes('الحد')) return ctx.dataset.label;
              return `${ctx.parsed.y} ${unit}`;
            },
            title: ctx => labels[ctx[0].dataIndex]
          }
        }
      },
      scales:{
        x:{ display: false },
        y:{
          min: minGraphVal,
          max: maxGraphVal,
          ticks:{ font: { size: 10 }, color: '#94a3b8' },
          grid:{ color: '#f1f5f9' },
          border:{ display: false }
        }
      }
    }
  });
}
