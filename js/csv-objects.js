// Quote-aware CSV to array of objects keyed by the header row.
// Handles "Milk, whole", doubled quotes (""), CRLF/LF, and quoted newlines.
export function parseCSVObjects(text) {
  if (!text) return [];
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell.trim()); cell = ''; }
    else if (c === '\r') { /* skip */ }
    else if (c === '\n') { row.push(cell.trim()); if (row.some(x => x.length)) rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  row.push(cell.trim());
  if (row.some(x => x.length)) rows.push(row);
  if (!rows.length) return [];
  const headers = rows.shift();
  return rows.map(r => { const o = {}; headers.forEach((h, i) => { o[h] = r[i] ?? ''; }); return o; });
}
