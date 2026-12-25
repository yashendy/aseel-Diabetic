// js/reports-export.js
// تصدير التقرير: CSV وExcel وPDF
// نُقل حرفيًا من js/reports.js (القسم المقابل) بلا تغيير في المنطق.
// الفرق الوحيد: ما كان يعتمد على متغيرات reports.js (unitSel, child, toast, ...) يصله الآن من setupReportsExport
import { csvCell } from './csv-safe.js';

const $ = id => document.getElementById(id);
let deps;
export function setupReportsExport(d) { deps = d; }

export async function exportCSV() {
  deps.showLoader(true);
  try {
    const data = await deps.fetchRange(deps.fromDate.value, deps.toDate.value);
    let csv = '\uFEFFالتاريخ,الوقت,الفترة,القراءة,الوحدة,كارب (جرام),إنسولين (وحدة),ملاحظات\n';
    data.forEach(d => {
      const time = d.when.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
      const period = deps.SLOT_LABEL[d.slot] || d.slot;
      const val = d.val !== null ? d.val : '';
      csv += `${d.date},${time},${period},${val},${deps.unitSel.value},${d.carbs || 0},${d.ins || 0},${csvCell(d.notes || '')}\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `Logbook_${deps.fromDate.value}_to_${deps.toDate.value}.csv`;
    link.click();
    deps.toast("✅ تم تصدير ملف CSV بنجاح");
  } catch (e) { console.error(e); alert('خطأ في تصدير CSV'); }
  deps.showLoader(false);
}

export async function exportXLSX() {
  deps.showLoader(true);
  try {
    const data = await deps.fetchRange(deps.fromDate.value, deps.toDate.value);
    const exportData = data.map(d => ({
      "التاريخ": d.date,
      "الوقت": d.when.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }),
      "الفترة": deps.SLOT_LABEL[d.slot] || d.slot,
      "القراءة": d.val !== null ? d.val : '—',
      "الوحدة": deps.unitSel.value,
      "كارب (g)": d.carbs || 0,
      "إنسولين (U)": d.ins || 0,
      "ملاحظات": d.notes || ''
    }));
    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "اللوجبوك");
    XLSX.writeFile(wb, `Logbook_${deps.fromDate.value}_to_${deps.toDate.value}.xlsx`);
    deps.toast("✅ تم تصدير ملف Excel بنجاح");
  } catch (e) { console.error(e); alert('حدث خطأ.'); }
  deps.showLoader(false);
}

export function exportPdf() {
  // نفس تقرير الطباعة المنظم: غلاف الطفل، أسبوع في كل صفحة، ثم صفحة الملخص والتحليلات. اختر «حفظ كـ PDF» من نافذة الطباعة.
  window.open(`reports-print.html?deps.child=${encodeURIComponent(deps.childId)}&parentId=${encodeURIComponent(deps.parentIdForQuery)}&from=${deps.fromDate.value}&to=${deps.toDate.value}&unit=${encodeURIComponent(deps.unitSel.value)}${($('withCover') && $('withCover').checked) ? '&cover=1' + (($('withCoverDoc') && $('withCoverDoc').checked) ? '&coverDoc=1' : '') : ''}`, '_blank');
}

