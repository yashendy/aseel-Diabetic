// Run: node --test tests/delete-child-ui.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { childNameMatches, deleteChildErrorMessage } from '../js/delete-child-ui.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('name confirmation requires exact name, allowing only spacing differences', () => {
  assert.equal(childNameMatches('اختبار حذف 84', 'اختبار حذف 84'), true);
  assert.equal(childNameMatches('  اختبار   حذف 84 ', 'اختبار حذف 84'), true);
  assert.equal(childNameMatches('اختبار حذف', 'اختبار حذف 84'), false);
  assert.equal(childNameMatches('شاهد', 'اختبار حذف 84'), false);
  assert.equal(childNameMatches('', 'اختبار حذف 84'), false);
  assert.equal(childNameMatches('أحمد', 'احمد'), false);
  assert.equal(childNameMatches('x', ''), false);
});

test('error messages are Arabic and mention safe retry where relevant', () => {
  assert.match(deleteChildErrorMessage('functions/permission-denied'), /ولي الأمر المالك/);
  assert.match(deleteChildErrorMessage('functions/not-found'), /غير موجود/);
  assert.match(deleteChildErrorMessage('functions/unavailable'), /أعد المحاولة/);
  assert.match(deleteChildErrorMessage('functions/internal'), /سيكمل من حيث توقف/);
  assert.match(deleteChildErrorMessage(undefined), /تعذّر إتمام الحذف/);
});

test('danger zone is in child-edit only, hidden until owner load succeeds', () => {
  const html = readFileSync(join(root, 'child-edit.html'), 'utf8');
  const js = readFileSync(join(root, 'js', 'child-edit.js'), 'utf8');
  assert.match(html, /id="dangerZone" class="card danger-zone hidden"/);
  assert.match(html, /id="deleteChildDialog"/);
  // الصفحة تحمل من مسار المالك فقط؛ الطبيب وشريك الرعاية لا يصلان لهذا المسار
  assert.match(js, /doc\(db, "parents", currentUser\.uid, "children", childId\)/);
  assert.match(js, /initDeleteChild\(loadedName\)/);
  assert.match(js, /httpsCallable\(getFunctions\(app, 'europe-west1'\), 'deleteChild'/);
  // لا تسجيل لاسم الطفل في console
  assert.doesNotMatch(js, /console\.(log|warn|error)\([^)]*childName/);
});
