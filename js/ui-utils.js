// js/ui-utils.js - small shared UI helpers (no Firebase, no DOM access at import time).
// Pages migrate to these one at a time; the page-local copies stay until each page is switched.

// Escape text before putting it into innerHTML. null/undefined become ''.
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
