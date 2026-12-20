// Run: node --test tests/env-config.test.mjs
// اختيار بيئة Firebase حسب المضيف (#85 شريحة 1).
// الشرط الحاكم: خامل تمامًا على مضيف الإنتاج — أي مضيف غير مضيفَي
// التجربة المعرفين يختار إعدادات الإنتاج الحالية حرفيًا.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  STAGING_HOSTNAMES,
  PRODUCTION_FIREBASE_CONFIG,
  STAGING_FIREBASE_CONFIG,
  isStagingHostname,
  selectEnvironment,
} from '../js/env-config.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('production and localhost hosts select production, unchanged', () => {
  for (const host of ['yashendy.github.io', 'localhost', '127.0.0.1', '']) {
    const env = selectEnvironment(host);
    assert.equal(env.name, 'production', host);
    assert.equal(env.isStaging, false, host);
    assert.equal(env.firebaseConfig, PRODUCTION_FIREBASE_CONFIG, host);
    assert.equal(env.firebaseConfig.projectId, 'sugar-kids-tracker', host);
    assert.ok(env.appCheckSiteKey.length > 0, host);
  }
});

test('unknown hosts default to production, never staging', () => {
  for (const host of ['example.com', 'aseel-staging.evil.com',
                      'evil-aseel-staging.web.app', undefined, null]) {
    const env = selectEnvironment(host);
    assert.equal(env.name, 'production', String(host));
    assert.equal(env.isStaging, false, String(host));
  }
});

test('only the two defined staging hosts select staging', () => {
  assert.deepEqual([...STAGING_HOSTNAMES], [
    'aseel-staging.web.app',
    'aseel-staging.firebaseapp.com',
  ]);
  for (const host of STAGING_HOSTNAMES) {
    const env = selectEnvironment(host);
    assert.equal(env.name, 'staging', host);
    assert.equal(env.isStaging, true, host);
    assert.equal(env.firebaseConfig, STAGING_FIREBASE_CONFIG, host);
    assert.equal(env.firebaseConfig.projectId, 'aseel-staging', host);
    // لا Analytics في التجربة، ومفتاح App Check خاص بالتجربة
    assert.equal(env.firebaseConfig.measurementId, undefined, host);
    assert.ok(env.appCheckSiteKey.length > 10, host);
  }
  assert.equal(isStagingHostname('ASEEL-STAGING.WEB.APP'), true);
});

test('staging config points at the aseel-staging project only', () => {
  assert.equal(STAGING_FIREBASE_CONFIG.projectId, 'aseel-staging');
  assert.equal(STAGING_FIREBASE_CONFIG.authDomain, 'aseel-staging.firebaseapp.com');
  assert.equal(STAGING_FIREBASE_CONFIG.storageBucket, 'aseel-staging.firebasestorage.app');
  assert.ok(STAGING_FIREBASE_CONFIG.apiKey.length > 10);
  assert.ok(!JSON.stringify(STAGING_FIREBASE_CONFIG).includes('sugar-kids-tracker'));
});

test('production config kept every current field', () => {
  for (const field of ['apiKey', 'authDomain', 'projectId', 'storageBucket',
                       'messagingSenderId', 'appId', 'measurementId']) {
    assert.ok(PRODUCTION_FIREBASE_CONFIG[field], field);
  }
  assert.equal(
    PRODUCTION_FIREBASE_CONFIG.storageBucket,
    'sugar-kids-tracker.firebasestorage.app'
  );
});

test('banner and noindex are gated on staging only in firebase-config', () => {
  const src = readFileSync(join(root, 'js/firebase-config.js'), 'utf8');
  assert.match(src, /selectEnvironment\(/);
  assert.match(src, /if \(environment\.isStaging/);
  assert.match(src, /بيئة تجربة — بيانات وهمية/);
  assert.match(src, /noindex, nofollow/);
  // لا إعدادات إنتاج مكتوبة ثابتة هنا بعد النقل لـ env-config
  assert.ok(!src.includes('sugar-kids-tracker'));
});
