// Run: node --test tests/delete-doctor-account-ui.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(root, 'doctor-dashboard.html'), 'utf8');
const js = readFileSync(join(root, 'js', 'doctor-dashboard.js'), 'utf8');

test('danger section hidden until doctor load, explains records stay with families', () => {
  assert.match(html, /id="doctorAccountDanger" class="card hidden[ "]/);
  assert.match(html, /سجلات الأطفال تبقى عند أسرهم/);
  assert.match(html, /id="deleteDoctorAccountPassword" type="password"/);
  assert.match(js, /\$\('doctorAccountDanger'\)\?\.classList\.remove\('hidden'\)/);
});

test('reauth before callable, phrase gate, no password logging', () => {
  assert.match(js, /deleteAccountPhraseMatches\(phrase\.value\)/);
  assert.match(js, /reauthenticateWithCredential\(currentUser, cred\)/);
  assert.match(js, /httpsCallable\(getFunctions\(app, 'europe-west1'\), 'deleteDoctorAccount'/);
  assert.doesNotMatch(js, /console\.(log|warn|error)\([^)]*pass/);
});
