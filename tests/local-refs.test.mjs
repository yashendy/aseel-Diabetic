// يتأكد أن كل مرجع محلي في صفحات HTML وكل import محلي في js/*.js يشير لملف موجود.
// يمسك أخطاء مثل ملف محذوف أو مسار خاطئ قبل أن يصل للمستخدم.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const isExternal = (u) => /^(https?:|\/\/|data:|mailto:|tel:|javascript:|#)/i.test(u);
const clean = (u) => u.split('#')[0].split('?')[0];

test('كل src/href محلي في صفحات HTML يشير لملف موجود', () => {
  const missing = [];
  for (const f of readdirSync(root).filter((n) => n.endsWith('.html'))) {
    const html = readFileSync(join(root, f), 'utf8');
    for (const m of html.matchAll(/\b(?:src|href)="([^"]+)"/g)) {
      const u = m[1];
      if (isExternal(u)) continue;
      const p = clean(u);
      if (!p || p.startsWith('/')) continue;
      if (!existsSync(resolve(root, p))) missing.push(`${f} -> ${u}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('كل import محلي (نسبي) في js/*.js يشير لملف موجود', () => {
  const missing = [];
  const dir = join(root, 'js');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    const src = readFileSync(join(dir, f), 'utf8');
    for (const m of src.matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const p = clean(m[1]);
      if (!existsSync(resolve(dir, p))) missing.push(`js/${f} -> ${m[1]}`);
    }
  }
  assert.deepEqual(missing, []);
});
