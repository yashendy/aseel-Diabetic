import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildReportPayload, REPORT_REASONS } from '../js/food-report.js';

const rd = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const food = { id: 'f1', name: 'تفاح' };
const user = { uid: 'u1', displayName: 'ولي أمر' };

test('payload: report fields and status pending', () => {
  const p = buildReportPayload({ food, reason: 'no-gi', note: ' ملاحظة ', user, childId: 'c1', now: 'TS' });
  assert.equal(p.type, 'report');
  assert.equal(p.foodId, 'f1');
  assert.equal(p.reason, 'no-gi');
  assert.equal(p.name, 'تفاح');
  assert.equal(p.notes, 'ملاحظة');
  assert.equal(p.status, 'pending');
  assert.equal(p.requestedByUid, 'u1');
  assert.equal(p.createdAt, 'TS');
});

test('payload: keys stay within the rules allowlist', () => {
  const allowed = ['name', 'category', 'notes', 'per100', 'status', 'requestedByUid', 'requestedByName', 'childId', 'createdAt', 'type', 'foodId', 'reason'];
  const p = buildReportPayload({ food, reason: 'other', note: '', user, childId: null, now: 'TS' });
  for (const k of Object.keys(p)) assert.ok(allowed.includes(k), k);
});

test('payload: notes capped at 500 and name at 120', () => {
  const p = buildReportPayload({ food: { id: 'f', name: 'x'.repeat(300) }, reason: 'other', note: 'y'.repeat(900), user, now: 'TS' });
  assert.equal(p.notes.length, 500);
  assert.equal(p.name.length, 120);
});

test('payload: rejects unknown reason and missing food', () => {
  assert.throws(() => buildReportPayload({ food, reason: 'zzz', user, now: 'TS' }));
  assert.throws(() => buildReportPayload({ food: null, reason: 'other', user, now: 'TS' }));
});

test('reasons match the rules enum', () => {
  const rules = rd('../firestore.rules');
  for (const k of Object.keys(REPORT_REASONS)) assert.ok(rules.includes(`'${k}'`), k);
});

test('wiring: card button, dialog, submit path, admin actions', () => {
  assert.match(rd('../js/meals-library.js'), /data-act="report-food"/);
  const html = rd('../meals.html');
  for (const id of ['foodReportDialog', 'foodReportForm', 'reportReason', 'reportNotes', 'submitReportBtn']) assert.ok(html.includes(`id="${id}"`), id);
  const m = rd('../js/meals.js');
  assert.match(m, /openFoodReport\(id\)/);
  assert.match(m, /buildReportPayload\(/);
  const fi = rd('../js/food-items.js');
  assert.match(fi, /r\.type === 'report'/);
  assert.match(fi, /req-resolve/);
  assert.match(fi, /status: 'resolved'/);
});

import { describeRequest, REQUEST_STATUS } from '../js/food-report.js';

test('describeRequest: pending report', () => {
  const d = describeRequest({ type: 'report', name: 'أرز', reason: 'no-gi', status: 'pending' });
  assert.equal(d.kind, 'بلاغ');
  assert.equal(d.status, REQUEST_STATUS.pending);
  assert.equal(d.done, false);
  assert.equal(d.reason, REPORT_REASONS['no-gi']);
});

test('describeRequest: resolved with admin note, add request without type', () => {
  const r = describeRequest({ name: 'بسكويت', status: 'rejected', adminNote: 'مكرر' });
  assert.equal(r.kind, 'طلب إضافة');
  assert.equal(r.done, true);
  assert.equal(r.note, 'مكرر');
  assert.equal(r.reason, '');
  assert.equal(describeRequest({ type: 'report', name: 'x', reason: 'other', status: 'resolved' }).status, REQUEST_STATUS.resolved);
});

test('describeRequest: unknown status falls back to pending text, ms from createdAt', () => {
  assert.equal(describeRequest({ name: 'x', status: 'weird' }).status, REQUEST_STATUS.pending);
  assert.equal(describeRequest({ name: 'x', createdAt: { toMillis: () => 5 } }).ms, 5);
});

test('wiring: my-reports button, dialog and own-uid query', () => {
  const html = rd('../meals.html');
  assert.ok(html.includes('id="btnOpenMyReports"') && html.includes('id="myReportsDialog"') && html.includes('id="myReportsList"'));
  const m = rd('../js/meals.js');
  assert.match(m, /where\('requestedByUid', '==', auth\.currentUser\.uid\)/);
  assert.match(m, /describeRequest\(/);
  const rules = rd('../firestore.rules');
  assert.match(rules, /resource\.data\.requestedByUid == request\.auth\.uid/);
});

import { orderRequests, splitVisible } from '../js/food-report.js';
const mk = (done, ms) => ({ done, ms, title: String(ms) });

test('orderRequests: قيد المراجعة أولاً ثم الأحدث', () => {
  const o = orderRequests([mk(true, 30), mk(false, 10), mk(true, 50), mk(false, 20)]);
  assert.deepEqual(o.map(r => r.ms), [20, 10, 50, 30]);
});

test('splitVisible: أحدث 5 فقط ولا يُخفي قيد المراجعة', () => {
  const many = orderRequests(Array.from({ length: 8 }, (_, i) => mk(true, i)));
  const a = splitVisible(many);
  assert.equal(a.shown.length, 5);
  assert.equal(a.hidden.length, 3);
  const pend = orderRequests(Array.from({ length: 7 }, (_, i) => mk(false, i)));
  assert.equal(splitVisible(pend).shown.length, 7);
  assert.equal(splitVisible(pend).hidden.length, 0);
});

test('بلاغاتي: الواجهة تستخدم الترتيب والعرض الجزئي', () => {
  const src = rd('../js/meals.js');
  assert.match(src, /orderRequests\(/);
  assert.match(src, /splitVisible\(rows\)/);
});
