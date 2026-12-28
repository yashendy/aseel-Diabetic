import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const rd = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

test('admin page has dietitian counter card linking to the approvals card', () => {
  const h = rd('../admin.html');
  assert.match(h, /id="dietitianCounterCard"/);
  assert.match(h, /href="#dietitiansCard"/);
  assert.match(h, /id="dietitiansApproved"/);
  assert.match(h, /id="dietitiansPending"/);
  assert.match(h, /id="dietitiansCard"/);
  assert.match(h, /admin\.js\?v=8/);
});

test('admin.js fills the counter and does not count rejected as pending', () => {
  const j = rd('../js/admin.js');
  assert.match(j, /dietitiansApproved/);
  assert.match(j, /!r\.approved && !r\.rejected/);
});
