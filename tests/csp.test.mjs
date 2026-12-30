import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const pages = readdirSync('.').filter(f => f.endsWith('.html'));

test('every page carries a CSP without unsafe-inline scripts', () => {
  assert.ok(pages.length >= 20);
  for (const p of pages) {
    const s = readFileSync(p, 'utf8');
    const m = s.match(/Content-Security-Policy" content="([^"]+)"/);
    assert.ok(m, p);
    assert.match(m[1], /script-src 'self'/, p);
    assert.doesNotMatch(m[1], /script-src[^;]*'unsafe-inline'/, p);
    assert.match(m[1], /object-src 'none'/, p);
  }
});

test('no inline event handlers remain', () => {
  for (const p of pages) {
    assert.doesNotMatch(readFileSync(p, 'utf8'), /\son(click|change|input|submit)=/, p);
  }
});

test('no inline event-handler attributes inside JS template strings (CSP blocks them)', () => {
  for (const f of readdirSync('js').filter(f => f.endsWith('.js'))) {
    assert.doesNotMatch(readFileSync(`js/${f}`, 'utf8'), /<[a-z][^>]*\son(error|load|click|change|input|submit)=/i, f);
  }
});

test('style-src has no unsafe-inline on any page', () => {
  for (const p of pages) {
    const m = readFileSync(p, 'utf8').match(/Content-Security-Policy" content="([^"]+)"/);
    assert.doesNotMatch(m[1], /style-src[^;]*'unsafe-inline'/, p);
  }
});

test('no inline style attributes in html or in JS templates (CSP blocks them)', () => {
  for (const p of pages) assert.doesNotMatch(readFileSync(p, 'utf8'), /\sstyle=["']/, p);
  for (const f of readdirSync('js').filter(f => f.endsWith('.js'))) {
    assert.doesNotMatch(readFileSync(`js/${f}`, 'utf8'), /<[a-z][^>]*\sstyle=["']/i, f);
  }
});

test('no script injects a <style> element (blocked without unsafe-inline); use a linked css file', () => {
  for (const f of readdirSync('js').filter(f => f.endsWith('.js'))) {
    assert.doesNotMatch(readFileSync(`js/${f}`, 'utf8'), /createElement\(['"]style['"]\)/, f);
  }
});

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';

test('لا اعتماد على cdn.jsdelivr.net: لا في CSP ولا في الصفحات ولا في ملفات JS', () => {
  for (const p of pages) assert.doesNotMatch(readFileSync(p, 'utf8'), /cdn\.jsdelivr\.net/, p);
  for (const f of readdirSync('js').filter(f => f.endsWith('.js'))) {
    assert.doesNotMatch(readFileSync(`js/${f}`, 'utf8'), /cdn\.jsdelivr\.net/, f);
  }
});

test('مكتبات vendor/: كل سكربت محلي موجود وتجزئته تطابق integrity في الصفحة', () => {
  const sha = f => 'sha384-' + createHash('sha384').update(readFileSync(f)).digest('base64');
  let seen = 0;
  for (const p of pages) {
    for (const m of readFileSync(p, 'utf8').matchAll(/<script src="(vendor\/[^"?]+)"[^>]*integrity="(sha384-[^"]+)"/g)) {
      assert.ok(existsSync(m[1]), `${p}: ${m[1]} غير موجود`);
      assert.equal(sha(m[1]), m[2], `${p}: تجزئة ${m[1]} لا تطابق`);
      seen++;
    }
  }
  assert.ok(seen >= 8);
  const dyn = readFileSync('js/measurements.js', 'utf8').match(/s\.src = '(vendor\/[^']+)'; s\.integrity = '(sha384-[^']+)'/);
  assert.ok(dyn, 'تحميل xlsx الديناميكي لا يشير إلى vendor');
  assert.equal(sha(dyn[1]), dyn[2]);
});
