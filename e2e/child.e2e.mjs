// مسارات أساسية على لوحة الطفل وصفحة القياسات (emulator، بيانات وهمية).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, seedParentWithChild, seedDoc, openBrowser, login, ymd } from './helpers.mjs';

const BASE = 'http://localhost:5000';
let server, env, ctx;

before(async () => {
  server = await startServer(5000);
  ctx = await seedParentWithChild({ email: 'parent@test.local', password: 'Passw0rd!x' });
  const { uid, childId } = ctx;
  // زيارة حصلت بالأمس وفيها موعد متابعة بعد 7 أيام: هذا ما يجب أن يظهر في "المتابعة القادمة".
  await seedDoc(`parents/${uid}/children/${childId}/visits/v1`, {
    date: ymd(-1), type: 'متابعة', followUpDate: ymd(7),
  });
  env = await openBrowser();
  await login(env.page, BASE, 'parent@test.local', 'Passw0rd!x');
});

after(async () => { await env?.browser.close(); server?.close(); });

test('لوحة الطفل تعرض المتابعة القادمة من followUpDate', async () => {
  const { page } = env;
  await page.goto(`${BASE}/child.html?child=${ctx.childId}`);
  await page.waitForFunction(() => /\d{4}-\d{2}-\d{2}/.test(document.getElementById('nextVisit')?.textContent || ''), null, { timeout: 30000 });
  const text = await page.textContent('#nextVisit');
  assert.ok(text.includes(ymd(7)), text);
});

test('كارت جرعة القاعدي ظاهر لولي الأمر في صفحة القياسات', async () => {
  const { page } = env;
  await page.goto(`${BASE}/measurements.html?child=${ctx.childId}`);
  await page.waitForFunction(() => {
    const el = document.getElementById('basalLogCard');
    return el && !el.classList.contains('hidden');
  }, null, { timeout: 30000 });
  assert.ok(await page.isVisible('#blSaveBtn'));
});
