import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../js/child.js', import.meta.url), 'utf8');

test('child.js reads the next follow-up from followUpDate, not the visit date', () => {
  assert.match(src, /where\('followUpDate','>=',todayStrFormat\),\s*orderBy\('followUpDate','asc'\)/);
  assert.doesNotMatch(src, /where\('date','>=',todayStrFormat\),\s*orderBy\('date','asc'\)/);
  assert.match(src, /snapVisit\.docs\[0\]\.data\(\)\.followUpDate/);
});
