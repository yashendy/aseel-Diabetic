import test from 'node:test';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { setup, as, PARENT, DOC, CHILD_PATH } from './helpers.mjs';

const DIET = 'dietUid', DIET_PENDING = 'dietPendingUid', ADMIN = 'adminUid';
let env;
test.before(async () => {
  env = await setup();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc(`users/${ADMIN}`).set({ role: 'admin' });
    await db.doc(`users/${DIET}`).set({ role: 'dietitian', isApproved: true });
    await db.doc(`users/${DIET_PENDING}`).set({ role: 'dietitian-pending', isApproved: false });
    await db.doc('admin/global/foodItems/f1').set({ name: 'x' });
    await db.doc('admin/global/foodItems/f1/history/h1').set({ byUid: ADMIN });
    await db.doc('admin/global/foodRequests/r1').set({ name: 'q', status: 'pending', requestedByUid: PARENT, notes: 'n' });
    await db.doc('admin/global/settings/categories').set({ list: [] });
    await db.doc('admin/global/settings/ai').set({ k: 1 });
  });
});
test.after(async () => { await env.cleanup(); });
const ts = () => firebase.firestore.FieldValue.serverTimestamp();

// ---- التسجيل: الدور المعلّق فقط، ولا يمكن إنشاء دور معتمد ذاتياً
test('self-signup as dietitian-pending is allowed', async () => {
  await assertSucceeds(as(env, 'newDiet').doc('users/newDiet').set({ role: 'dietitian-pending', name: 'n' }));
});
test('self-signup directly as approved dietitian is rejected', async () => {
  await assertFails(as(env, 'bad1').doc('users/bad1').set({ role: 'dietitian', isApproved: true }));
  await assertFails(as(env, 'bad2').doc('users/bad2').set({ role: 'dietitian' }));
});
test('pending dietitian cannot promote self', async () => {
  await assertFails(as(env, DIET_PENDING).doc(`users/${DIET_PENDING}`).update({ role: 'dietitian', isApproved: true }));
});
test('admin can approve a dietitian', async () => {
  await assertSucceeds(as(env, ADMIN).doc(`users/${DIET_PENDING}`).update({ role: 'dietitian', isApproved: true }));
  await env.withSecurityRulesDisabled(async (c) => c.firestore().doc(`users/${DIET_PENDING}`).set({ role: 'dietitian-pending', isApproved: false }));
});

// ---- مكتبة الأصناف
test('approved dietitian writes foods, history, settings/categories', async () => {
  await assertSucceeds(as(env, DIET).doc('admin/global/foodItems/f1').update({ name: 'y' }));
  await assertSucceeds(as(env, DIET).doc('admin/global/foodItems/f2').set({ name: 'new' }));
  await assertSucceeds(as(env, DIET).doc('admin/global/foodItems/f1/history/h2').set({ byUid: DIET, byRole: 'dietitian', at: ts() }));
  await assertSucceeds(as(env, DIET).doc('admin/global/foodItems/f1/history/h1').get());
  await assertSucceeds(as(env, DIET).doc('admin/global/settings/categories').set({ list: ['a'] }));
});
test('pending dietitian and parent cannot write foods or read history', async () => {
  await assertFails(as(env, DIET_PENDING).doc('admin/global/foodItems/f1').update({ name: 'z' }));
  await assertFails(as(env, PARENT).doc('admin/global/foodItems/f1').update({ name: 'z' }));
  await assertFails(as(env, DIET_PENDING).doc('admin/global/foodItems/f1/history/h1').get());
  await assertFails(as(env, PARENT).doc('admin/global/foodItems/f1/history/h1').get());
});
test('everyone signed in still reads foods', async () => {
  await assertSucceeds(as(env, PARENT).doc('admin/global/foodItems/f1').get());
});

// ---- لا إعدادات أخرى
test('dietitian cannot write other settings (ai) nor read the ai doc', async () => {
  await assertFails(as(env, DIET).doc('admin/global/settings/ai').set({ k: 2 }));
  await assertFails(as(env, DIET).doc('admin/global/settings/ai').get());
});

// ---- اقتراحات أولياء الأمور
test('dietitian reads food requests; only the requester (not others or pending dietitian) otherwise', async () => {
  await assertSucceeds(as(env, DIET).doc('admin/global/foodRequests/r1').get());
  // صاحب الطلب يقرأ طلبه (شاشة «بلاغاتي»)، لكن غيره لا
  await assertSucceeds(as(env, PARENT).doc('admin/global/foodRequests/r1').get());
  await assertFails(as(env, 'someoneElse').doc('admin/global/foodRequests/r1').get());
  await assertFails(as(env, DIET_PENDING).doc('admin/global/foodRequests/r1').get());
});
test('dietitian resolves a request but cannot edit its content or delete it', async () => {
  await assertSucceeds(as(env, DIET).doc('admin/global/foodRequests/r1').update({ status: 'approved', resolvedBy: DIET, resolvedAt: ts(), resultFoodId: 'f2' }));
  await assertFails(as(env, DIET).doc('admin/global/foodRequests/r1').update({ name: 'changed' }));
  await assertFails(as(env, DIET).doc('admin/global/foodRequests/r1').update({ requestedByUid: DIET }));
  await assertFails(as(env, DIET).doc('admin/global/foodRequests/r1').delete());
});

// ---- لا وصول لبيانات الأطفال ولا للمستخدمين
test('dietitian has no access to children, users, or collection groups', async () => {
  await assertFails(as(env, DIET).doc(CHILD_PATH).get());
  await assertFails(as(env, DIET).collection(`${CHILD_PATH}/measurements`).get());
  await assertFails(as(env, DIET).doc(`users/${PARENT}`).get());
  await assertFails(as(env, DIET).doc(`users/${DOC}`).update({ isApproved: false }));
  await assertFails(as(env, DIET).collectionGroup('measurements').get());
});
