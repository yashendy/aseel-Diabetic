// Run: node --test tests/delete-account-ui.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deleteAccountPhraseMatches, deleteAccountErrorMessage, platformLocalKeys } from '../js/delete-account-ui.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('confirmation phrase must match exactly, spacing aside', () => {
  assert.equal(deleteAccountPhraseMatches('حذف حسابي نهائيًا'), true);
  assert.equal(deleteAccountPhraseMatches('  حذف   حسابي نهائيًا '), true);
  assert.equal(deleteAccountPhraseMatches('حذف حسابي'), false);
  assert.equal(deleteAccountPhraseMatches(''), false);
});

test('platform local keys selected, unrelated keys kept', () => {
  const keys = ['schoolCard:k1', 'preset_meals_k1', 'fav_foods_k1', 'basal_k1_2026-12-17',
    'aseelAlerts:k1', 'selectedChildId', 'lastChildId', 'theme', 'otherApp'];
  assert.deepEqual(platformLocalKeys(keys), keys.slice(0, 7));
});

test('error messages Arabic, wrong password deletes nothing', () => {
  assert.match(deleteAccountErrorMessage('auth/wrong-password'), /لم يُحذف أي شيء/);
  assert.match(deleteAccountErrorMessage('functions/failed-precondition'), /كلمة السر/);
  assert.match(deleteAccountErrorMessage('functions/internal'), /سيكمل من حيث توقف/);
});

test('danger section hidden until parent load, reauth before callable, no password logging', () => {
  const html = readFileSync(join(root, 'parent.html'), 'utf8');
  const js = readFileSync(join(root, 'js', 'parent.js'), 'utf8');
  assert.match(html, /id="accountDanger" class="hidden[ "]/);
  assert.match(html, /id="deleteAccountPassword" type="password"/);
  assert.match(js, /reauthenticateWithCredential\(currentUser, cred\)/);
  assert.match(js, /httpsCallable\(getFunctions\(app, 'europe-west1'\), 'deleteAccount'/);
  assert.doesNotMatch(js, /console\.(log|warn|error)\([^)]*pass/);
});
