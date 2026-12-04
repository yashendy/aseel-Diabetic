// js/csv-safe.js
// تعقيم خلايا CSV ضد حقن الصيغ (Excel/Sheets): أي نص يبدأ بـ = + - @ أو Tab/CR يُسبق بعلامة '
// الأرقام الصريحة (مثل -5 أو 12.5) تبقى كما هي.
export function csvSafe(v) {
  const s = v === null || v === undefined ? '' : String(v);
  if (/^-?\d+(\.\d+)?$/.test(s)) return s;
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

// خلية CSV مقتبسة دائماً ومعقّمة
export function csvCell(v) {
  return '"' + csvSafe(v).replace(/"/g, '""') + '"';
}
