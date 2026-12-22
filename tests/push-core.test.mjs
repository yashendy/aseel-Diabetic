import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { cleanHHMM, buildTokenDoc, tokenIdFor, deviceZone, pushSupport } from '../js/push-core.js';
import { selectEnvironment } from '../js/env-config.js';

test('cleanHHMM keeps valid times only', () => {
  assert.equal(cleanHHMM('23:00'), '23:00');
  assert.equal(cleanHHMM(' 7:05 '), '7:05');
  for (const bad of ['', '24:00', '12:60', 'x', null, undefined, 5, '<b>']) assert.equal(cleanHHMM(bad), '');
});

test('buildTokenDoc only emits keys the rules allow, quiet hours need both ends', () => {
  const allowed = new Set(['token', 'out', 'review', 'basal', 'quietFrom', 'quietTo', 'tz', 'updatedAt']);
  const full = buildTokenDoc('T'.repeat(30), { out: true, review: false, quietFrom: '23:00', quietTo: '07:00' }, 'Asia/Kuwait');
  assert.deepEqual(full, { token: 'T'.repeat(30), out: true, review: false, basal: true, tz: 'Asia/Kuwait', quietFrom: '23:00', quietTo: '07:00' });
  for (const k of Object.keys(full)) assert.ok(allowed.has(k), k);
  const half = buildTokenDoc('T'.repeat(30), { quietFrom: '23:00' }, 'UTC');
  assert.ok(!('quietFrom' in half) && !('quietTo' in half));
  const defaults = buildTokenDoc('T'.repeat(30), null, '');
  assert.equal(defaults.out, true); assert.equal(defaults.review, true); assert.equal(defaults.tz, 'Asia/Kuwait');
});

test('buildTokenDoc never carries child or health data', () => {
  const d = buildTokenDoc('T'.repeat(30), { out: true, childName: 'x', value: 250, state: 'مرتفع' }, 'UTC');
  assert.deepEqual(Object.keys(d).sort(), ['basal', 'out', 'review', 'token', 'tz']);
});

test('tokenIdFor is a stable 40-hex id that does not contain the token', async () => {
  const a = await tokenIdFor('abc-token', webcrypto.subtle);
  assert.match(a, /^[0-9a-f]{40}$/);
  assert.equal(a, await tokenIdFor('abc-token', webcrypto.subtle));
  assert.notEqual(a, await tokenIdFor('other', webcrypto.subtle));
  await assert.rejects(() => tokenIdFor('x', null));
});

test('deviceZone falls back to Asia/Kuwait when the device zone is invalid', () => {
  const bad = { DateTimeFormat: function (loc, opts) { if (opts && opts.timeZone) throw new RangeError('Invalid time zone'); return { resolvedOptions: () => ({ timeZone: 'Not/AZone' }) }; } };
  assert.equal(deviceZone(bad), 'Asia/Kuwait');
  assert.equal(deviceZone(null), 'Asia/Kuwait');
  assert.ok(deviceZone().length > 0);
});

test('pushSupport explains each blocker', () => {
  const ok = { hasServiceWorker: true, hasPushManager: true, hasNotification: true, permission: 'default', vapidKey: 'K' };
  assert.equal(pushSupport(ok).ok, true);
  assert.equal(pushSupport({ ...ok, vapidKey: '' }).ok, false);
  assert.equal(pushSupport({ ...ok, permission: 'denied' }).ok, false);
  assert.equal(pushSupport({ ...ok, hasServiceWorker: false }).ok, false);
  const ios = pushSupport({ ...ok, hasPushManager: false, isIos: true, standalone: false });
  assert.equal(ios.ok, false); assert.match(ios.why, /الشاشة الرئيسية/);
});

test('env: vapidKey is exposed per environment and inert (empty) until configured', () => {
  assert.equal(typeof selectEnvironment('aseel-staging.web.app').vapidKey, 'string');
  assert.equal(typeof selectEnvironment('yashendy.github.io').vapidKey, 'string');
});

// ---- service worker push handler, run against a fake worker global ----
function loadSw() {
  const listeners = {}, shown = [], opened = [];
  const self_ = {
    registration: { scope: 'https://x.test/app/', showNotification: async (t, o) => { shown.push({ t, o }); } },
    addEventListener: (n, f) => { listeners[n] = f; },
    skipWaiting() {}, clients: { claim() {} },
  };
  const ctx = vm.createContext({
    self: self_, URL, Request, Response, caches: { open: async () => ({ addAll: async () => {}, put: async () => {} }), keys: async () => [], match: async () => null },
    fetch: async () => ({}), clients: { matchAll: async () => [], openWindow: async u => { opened.push(u); } },
  });
  vm.runInContext(readFileSync('sw.js', 'utf8'), ctx);
  return { listeners, shown, opened };
}
const pushEvent = payload => ({ data: { json: () => payload }, waitUntil(p) { this.p = p; } });

test('SW push: shows the safe text for out/review, with FCM wrapper or flat payload', async () => {
  const sw = loadSw();
  for (const payload of [{ data: { type: 'out' } }, { type: 'out' }]) {
    const e = pushEvent(payload); sw.listeners.push(e); await e.p;
  }
  const e2 = pushEvent({ data: { type: 'review' } }); sw.listeners.push(e2); await e2.p;
  assert.equal(sw.shown.length, 3);
  assert.equal(sw.shown[0].o.tag, 'aseel-out');          // same tag as alerts.js: no duplicates
  assert.match(sw.shown[0].o.body, /خارج المدى/);
  assert.match(sw.shown[2].o.body, /مراجعة إعدادات الجرعات/);
  for (const n of sw.shown) assert.ok(!/\d/.test(n.o.body.replace('112', '')), 'no numbers in the text');
});

test('SW push: unknown or broken payload still shows a generic safe notification', async () => {
  const sw = loadSw();
  const bad = { data: { json: () => { throw new Error('x'); } }, waitUntil(p) { this.p = p; } };
  sw.listeners.push(bad); await bad.p;
  const unknown = pushEvent({ data: { type: 'glucose', value: 250 } }); sw.listeners.push(unknown); await unknown.p;
  assert.equal(sw.shown.length, 2);
  for (const n of sw.shown) { assert.ok(!/250/.test(n.o.body)); assert.match(n.o.body, /112/); }
});

test('SW notificationclick opens the parent home when no window exists', async () => {
  const sw = loadSw();
  let closed = false;
  const e = { notification: { close() { closed = true; } }, waitUntil(p) { this.p = p; } };
  sw.listeners.notificationclick(e); await e.p;
  assert.ok(closed);
  assert.deepEqual(sw.opened, ['https://x.test/app/parent.html']);
});

test('SW push: severe low shows the urgent safe text, re-alerts on every repeat, no numbers', async () => {
  const sw = loadSw();
  for (const payload of [{ data: { type: 'severe', tag: 'aseel-severe' } }, { type: 'severe' }]) {
    const e = pushEvent(payload); sw.listeners.push(e); await e.p;
  }
  assert.equal(sw.shown.length, 2);
  for (const n of sw.shown) {
    assert.equal(n.o.tag, 'aseel-severe');
    assert.equal(n.o.renotify, true);            // كل تذكير يهتز/يرنّ رغم تطابق الوسم
    assert.equal(n.o.requireInteraction, true);
    assert.match(n.o.body, /منخفضة جدًا/);
    assert.match(n.o.body, /112/);
    assert.ok(!/\d/.test(n.o.body.replace('112', '')), 'no numbers in the text');
  }
  // الأنواع العادية لا تأخذ renotify
  const e = pushEvent({ data: { type: 'out' } }); sw.listeners.push(e); await e.p;
  assert.equal(sw.shown[2].o.renotify, undefined);
});

test('buildTokenDoc: basal reminder pref defaults on and can be switched off', () => {
  assert.equal(buildTokenDoc('T'.repeat(30), {}, 'UTC').basal, true);
  assert.equal(buildTokenDoc('T'.repeat(30), { basal: false }, 'UTC').basal, false);
});

test('SW push: basal reminder shows the safe text, re-alerts each repeat, no numbers', async () => {
  const sw = loadSw();
  const e = pushEvent({ data: { type: 'basal', tag: 'aseel-basal' } }); sw.listeners.push(e); await e.p;
  const n = sw.shown[0];
  assert.equal(n.o.tag, 'aseel-basal');
  assert.equal(n.o.renotify, true);
  assert.equal(n.o.requireInteraction, undefined);   // ليس طارئًا
  assert.match(n.o.body, /طويل المفعول/);
  assert.match(n.o.body, /112/);
  assert.ok(!/\d/.test(n.o.body.replace('112', '')), 'no numbers in the text');
});

test('SW push: basalDone shows the confirmation text, no numbers, not an emergency', async () => {
  const sw = loadSw();
  const e = pushEvent({ data: { type: 'basalDone', tag: 'aseel-basalDone' } }); sw.listeners.push(e); await e.p;
  const n = sw.shown[0];
  assert.match(n.o.body, /اتسجّلت/);
  assert.match(n.o.body, /112/);
  assert.equal(n.o.requireInteraction, undefined);
  assert.ok(!/\d/.test(n.o.body.replace('112', '')), 'no numbers in the text');
});

test('SW push: visit and lab reminders show their texts (no numbers except 112)', async () => {
  for (const [type, re] of [['visit', /زيارة الدكتور/], ['lab', /التحاليل/]]) {
    const sw = loadSw();
    const e = pushEvent({ data: { type, tag: 'aseel-' + type } }); sw.listeners.push(e); await e.p;
    const n = sw.shown[0];
    assert.match(n.o.body, re);
    assert.match(n.o.body, /112/);
    assert.ok(!/\d/.test(n.o.body.replace('112', '')));
  }
});
