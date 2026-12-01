// Run: node --test tests/ui-utils.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { esc } from '../js/ui-utils.js';

test('esc escapes HTML special characters', () => {
  assert.equal(esc('<img src=x onerror="a()">'), '&lt;img src=x onerror=&quot;a()&quot;&gt;');
  assert.equal(esc("a&b'c"), 'a&amp;b&#39;c');
});

test('esc handles null, undefined and numbers', () => {
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
  assert.equal(esc(0), '0');
});

test('reports.js uses the shared esc instead of its own copy', () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'js', 'reports.js'), 'utf8');
  assert.match(src, /import \{ esc \} from '\.\/ui-utils\.js'/);
  assert.doesNotMatch(src, /\nconst esc = /);
});
