// دور أخصائي التغذية: ربط التسجيل والدخول والاعتماد وصفحة الأصناف، وأن Storage يحميه.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

test('register: خيار أخصائي تغذية يُنشئ dietitian-pending ويوجَّه لصفحة الانتظار', () => {
  assert.match(read('../register.html'), /name="acctType" value="dietitian"/);
  const js = read('../js/register.js');
  assert.match(js, /"dietitian-pending"/);
  assert.match(js, /\["parent","doctor","dietitian"\]\.includes\(acct\)/);
  assert.match(js, /case "dietitian-pending": return "pending\.html"/);
});
test('login/pending: المعتمد يذهب لمكتبة الأصناف والمعلّق للانتظار', () => {
  const l = read('../js/login.js');
  assert.match(l, /role === 'dietitian-pending'/);
  assert.match(l, /role === 'dietitian'\s*\)\s*\{ location\.href = ROUTES\.dietitian/);
  assert.match(read('../js/pending.js'), /role==='dietitian' && d\.isApproved===true.*food-items\.html/);
});
test('admin: اعتماد وإلغاء اعتماد أخصائي التغذية من لوحة الإدارة', () => {
  assert.match(read('../admin.html'), /id="dietitiansTbody"/);
  const a = read('../js/admin.js');
  assert.match(a, /role: 'dietitian', isApproved: true/);
  assert.match(a, /role: 'dietitian-pending', isApproved: false/); // الإلغاء يُسقط الامتياز فوراً
  assert.match(a, /loadDietitians\(\)\]/);
  // قائمة الأطباء لا تضم أخصائيي التغذية (لا يظهرون في إسناد الأطفال)
  assert.match(a, /where\('role', 'in', \['doctor', 'doctor-pending'\]\)/);
});
test('food-items: يدخلها admin أو أخصائي معتمد فقط، ويُسجَّل الدور في سجل التعديل', () => {
  const f = read('../js/food-items.js');
  assert.match(f, /role === 'dietitian' && ud\.isApproved === true/);
  assert.match(f, /role !== 'admin' && !isDietitian/);
  assert.match(f, /byRole: myRole/);
});
test('rules: الدور لا يمنح وصولاً لبيانات الأطفال', () => {
  const r = read('../firestore.rules');
  assert.match(r, /function isApprovedDietitian\(\)/);
  assert.match(r, /function isFoodEditor\(\)\s*\{\s*return isAdmin\(\) \|\| isApprovedDietitian\(\)/);
  assert.doesNotMatch(r, /isApprovedDietitian\(\)[^\n]*canReadChild/);
  assert.match(r, /\['parent', 'doctor-pending', 'dietitian-pending'\]/);
  const s = read('../storage.rules');
  assert.match(s, /match \/food-items\/\{allPaths=\*\*\}[\s\S]*isApprovedDietitian\(\)/);
  // مرفقات الطفل ما زالت لا تذكر الدور
  const child = s.slice(s.indexOf('match /parents/'), s.indexOf('// 3) صور مكتبة الأغذية'));
  assert.doesNotMatch(child, /Dietitian/);
});

test('حذف حساب أخصائي التغذية: زر وحوار وملف واجهة، يظهر للأخصائي وحده، والخادم يقبل دوره', () => {
  const h = read('../food-items.html');
  assert.match(h, /id="btn-delete-account"[^>]*hidden/);
  assert.match(h, /id="del-account-dialog"/);
  assert.match(h, /food-items\.js\?v=13/);
  const f = read('../js/food-items.js');
  assert.match(f, /if \(isDietitian\) setupDietitianDelete\(\)/);
  const d = read('../js/dietitian-delete.js');
  assert.match(d, /'deleteDoctorAccount'/);
  assert.match(d, /reauthenticateWithCredential/);
  assert.match(read('../functions/delete-doctor-account.js'), /"dietitian", "dietitian-pending"/);
});
