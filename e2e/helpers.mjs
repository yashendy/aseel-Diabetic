// أدوات مشتركة لاختبارات المتصفح: خادم ملفات ثابتة + تعبئة بيانات وهمية في الـ emulator.
// كل شيء هنا على 127.0.0.1 والمشروع demo-aseel؛ لا اتصال بأي مشروع حقيقي.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join, normalize, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = 'demo-aseel';
const FS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

export function startServer(port = 5000) {
  const server = http.createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p === '/') p = '/index.html';
      const file = normalize(join(root, p));
      if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end('not found'); }
  });
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => ok(server)));
}

function toValue(v) {
  if (v === null) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toValue(x)])) } };
}

// كتابة بصلاحية owner (تتخطى القواعد) لتجهيز البيانات فقط.
export async function seedDoc(path, data) {
  const fields = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, toValue(v)]));
  const r = await fetch(`${FS}/${path}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
    body: JSON.stringify({ fields }),
  });
  if (!r.ok) throw new Error(`seed ${path}: ${r.status} ${await r.text()}`);
}

export async function createUser(email, password) {
  const r = await fetch(`${AUTH}/accounts:signUp?key=demo`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  if (!r.ok) throw new Error(`signUp: ${r.status} ${await r.text()}`);
  return (await r.json()).localId;
}

export const ymd = (offsetDays = 0) => {
  const d = new Date(); d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// ولي أمر + طفل بالحد الأدنى من الحقول الذي تحتاجه لوحة الطفل.
export async function seedParentWithChild({ email, password, childId = 'child1', child = {} }) {
  const uid = await createUser(email, password);
  await seedDoc(`users/${uid}`, { role: 'parent', email, isApproved: true });
  await seedDoc(`parents/${uid}`, { email });
  await seedDoc(`parents/${uid}/children/${childId}`, {
    identity: { name: 'طفل اختبار', gender: 'female', dob: '2010-01-01' },
    glucoseUnit: 'mmol/L',
    basalType: 'Tresiba', basalDose: 10, basalTime: '21:00',
    ...child,
  });
  return { uid, childId };
}

export async function openBrowser() {
  const browser = await chromium.launch();
  // bypassCSP: صفحات الموقع لا تسمح بـ http://127.0.0.1 في connect-src ولن نخفّف الـ CSP للإنتاج.
  const context = await browser.newContext({ bypassCSP: true, locale: 'ar' });
  // العلامة التي تفعّل بيئة الـ emulator (تعمل على localhost فقط).
  await context.addInitScript(() => { try { localStorage.setItem('aseelEmulator', '1'); } catch {} });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  return { browser, context, page, errors };
}

export async function login(page, base, email, password) {
  await page.goto(`${base}/index.html`);
  await page.fill('#email', email);
  await page.fill('#password', password);
  await Promise.all([page.waitForURL(/parent\.html/, { timeout: 30000 }), page.click('#formLogin button[type=submit]')]);
}
