import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// User-text fields interpolated into innerHTML templates must be escaped.
// Numeric/internal interpolations are fine; this guards the risky names.
const RISKY = /\$\{(?![^}]*(escapeHtml|esc\())[^}]*\.(name|notes?|title|desc|rec|comment|reason|byName|doctorName|parentName)[^}]*\}/;

test('no unescaped user-text interpolation in js templates', () => {
  const bad = [];
  for (const f of readdirSync('js').filter(f => f.endsWith('.js'))) {
    readFileSync('js/' + f, 'utf8').split('\n').forEach((line, i) => {
      if (RISKY.test(line) && /innerHTML/.test(line)) bad.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});
