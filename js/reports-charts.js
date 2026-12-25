// js/reports-charts.js
// رسوم التقرير: دائرة النسب ومنحنى اليوم + حساب النسب
// نُقل حرفيًا من js/reports.js (القسم المقابل) بلا تغيير في المنطق.
// الفرق الوحيد: ما كان يعتمد على متغيرات reports.js (unitSel, child, toast, ...) يصله الآن من setupReportsCharts

const $ = id => document.getElementById(id);
const round1 = n => Math.round((+n || 0) * 10) / 10;
let deps;
export function setupReportsCharts(d) { deps = d; }

let pie, modalDayChart;

export function calcParts(list, unit) {
  const validList = list.filter(x => x.val !== null && Number.isFinite(+x.val));
  const L = deps.limitsInUnit(unit), n = validList.length || 1;
  const tbr = (validList.filter(x => x.val < L.low).length / n) * 100;
  const tir = (validList.filter(x => x.val >= L.low && x.val <= L.high).length / n) * 100;
  const tar = (validList.filter(x => x.val > L.high).length / n) * 100;
  return { TIR: Math.round(tir), TBR: Math.round(tbr), TAR: Math.round(tar) };
}

export function drawPie({ TIR, TBR, TAR }) {
  const canvas = $('pieTIR');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (pie) pie.destroy();
  pie = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: ['قراءات داخل النطاق', 'قراءات منخفضة', 'قراءات مرتفعة'],
      datasets: [{
        data: [TIR, TBR, TAR],
        backgroundColor: ['#16a34a', '#ef4444', '#f59e0b'],
        borderWidth: 2,
        borderColor: '#ffffff'
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } }
      },
      cutout: '70%'
    }
  });
}

export function drawModalDayProfile(list, unit) {
  const canvas = $('modalDayCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (modalDayChart) {
    modalDayChart.destroy();
    modalDayChart = null;
  }
  const validList = list.filter(x => x.val !== null && Number.isFinite(+x.val) && x.when);
  const L = deps.limitsInUnit(unit);
  if (!validList.length) {
    modalDayChart = new Chart(ctx, {
      type: 'scatter',
      data: { datasets: [] },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          title: { display: true, text: 'لا توجد بيانات مسجلة لعرض منحنى اليوم النمطي' }
        }
      }
    });
    return;
  }

  const colors = validList.map(item => {
    const v = item.val;
    if (v < L.critLow || v > L.critHigh) return '#dc2626';
    if (v < L.low) return '#3b82f6';
    if (v > L.high) return '#f59e0b';
    return '#10b981';
  });

  const scatterPoints = validList.map(item => {
    const d = item.when instanceof Date ? item.when : new Date(item.when);
    const decHour = d.getHours() + (d.getMinutes() / 60);
    return {
      x: round1(decHour),
      y: item.val,
      when: d,
      slot: item.slot,
      carbs: item.carbs,
      ins: item.ins
    };
  });

  const trendPoints = [];
  const step = 0.5;
  for (let h = 0; h <= 24; h += step) {
    const nearby = scatterPoints.filter(p => Math.abs(p.x - h) <= 1.5);
    if (nearby.length > 0) {
      const avgY = nearby.reduce((acc, p) => acc + p.y, 0) / nearby.length;
      trendPoints.push({ x: round1(h), y: round1(avgY) });
    }
  }

  const chartDatasets = [
    {
      label: `الحد الأدنى (${L.low} ${unit})`,
      data: [{ x: 0, y: L.low }, { x: 24, y: L.low }],
      type: 'line',
      borderColor: '#10b981',
      borderWidth: 1.5,
      borderDash: [5, 5],
      pointRadius: 0,
      fill: false,
      order: 3
    },
    {
      label: `الحد الأعلى (${L.high} ${unit})`,
      data: [{ x: 0, y: L.high }, { x: 24, y: L.high }],
      type: 'line',
      borderColor: '#10b981',
      borderWidth: 1.5,
      borderDash: [5, 5],
      pointRadius: 0,
      fill: '-1',
      backgroundColor: 'rgba(16, 185, 129, 0.08)',
      order: 2
    }
  ];

  if (trendPoints.length >= 2) {
    chartDatasets.push({
      label: 'منحنى رادار الجلوكوز (24h Trend)',
      data: trendPoints,
      type: 'line',
      borderColor: '#2563eb',
      borderWidth: 2.5,
      pointRadius: 0,
      pointHoverRadius: 0,
      tension: 0.35,
      spanGaps: true,
      fill: false,
      order: 1
    });
  }

  chartDatasets.push({
    label: 'قراءات السكر',
    data: scatterPoints,
    pointBackgroundColor: colors,
    pointBorderColor: '#ffffff',
    pointBorderWidth: 1,
    pointRadius: 4.5,
    pointHoverRadius: 7,
    order: 0
  });

  modalDayChart = new Chart(ctx, {
    type: 'scatter',
    data: { datasets: chartDatasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: {
          type: 'linear',
          min: 0,
          max: 24,
          title: { display: true, text: 'ساعات اليوم (24h)', font: { family: 'inherit', size: 11, weight: 'bold' } },
          ticks: {
            stepSize: 3,
            callback: (val) => `${String(Math.floor(val)).padStart(2, '0')}:00`
          },
          grid: { color: '#f1f5f9' }
        },
        y: {
          min: 0,
          suggestedMax: unit === 'mmol/L' ? 18 : 300,
          title: { display: true, text: `مستوى السكر (${unit})`, font: { family: 'inherit', size: 11, weight: 'bold' } },
          grid: { color: '#f1f5f9' }
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          rtl: true,
          callbacks: {
            label: (context) => {
              const raw = context.raw;
              if (context.dataset.label && context.dataset.label.includes('الحد')) return context.dataset.label;
              if (context.dataset.label && context.dataset.label.includes('منحنى رادار')) {
                return 'منحنى رادار الجلوكوز: ' + raw.y + ' ' + unit + ' (الساعة ' + deps.formatDecHour(raw.x) + ')';
              }
              if (!raw || !raw.when) return '';
              const timeStr = raw.when.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
              const dateStr = raw.when.toLocaleDateString('ar-EG', { month: 'numeric', day: 'numeric' });
              let res = `${dateStr} (${timeStr}): ${raw.y} ${unit}`;
              if (raw.carbs > 0) res += ` • كارب: ${round1(raw.carbs)}g`;
              if (raw.ins > 0) res += ` • إنسولين: ${round1(raw.ins)}U`;
              return res;
            }
          }
        }
      }
    }
  });
}

