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
