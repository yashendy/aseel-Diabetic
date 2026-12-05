import test from 'node:test';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { setup, as, PARENT, DOC, OTHER_DOC, STRANGER, CHILD_PATH } from './helpers.mjs';

// تغيير الطبيب وفك الربط من جهة ولي الأمر.
// الحالة الابتدائية من helpers: الطفل c1 مرتبط بـ DOC والموافقة {doctor:true}.
let env;
const CODE2 = 'DOC-PQRSTUVW';   // كود الطبيب الجديد (OTHER_DOC)
const CODE3 = 'DOC-BCDEFGH2';   // كود طازج لإعادة الربط بعد الفك
const ts = () => firebase.firestore.FieldValue.serverTimestamp();

test.before(async () => {
  env = await setup();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc(`linkCodes/${CODE2}`).set({ doctorId: OTHER_DOC, used: false, expiresAt: new Date(Date.now() + 3600e3) });
    await db.doc(`linkCodes/${CODE3}`).set({ doctorId: OTHER_DOC, used: false, expiresAt: new Date(Date.now() + 3600e3) });
    await db.doc('linkCodes/DOC-STRANGER').set({ doctorId: OTHER_DOC, used: true, parentId: STRANGER });
    // طفل ثانٍ مرتبط بـ OTHER_DOC لاختبارات فك الربط (حتى لا تتزاحم مع اختبارات التغيير)
    await db.doc(`parents/${PARENT}/children/c-un`).set({
      name: 'u', gender: 'female', birthDate: '2015-01-01', glucoseUnit: 'mg/dL',
      assignedDoctor: OTHER_DOC, assignedDoctorInfo: { uid: OTHER_DOC, name: 'd2' },
      linkCode: CODE2, sharingConsent: { doctor: true },
    });
  });
});
test.after(async () => { await env.cleanup(); });

// ---- تغيير الطبيب ----
const changeBatch = (code) => {
  const db = as(env, PARENT);
  const b = db.batch();
  b.update(db.doc(CHILD_PATH), {
    assignedDoctor: OTHER_DOC,
    assignedDoctorInfo: { uid: OTHER_DOC, name: 'd2' },
    parentId: PARENT,
    linkCode: code,
    sharingConsent: { doctor: true },
  });
  b.update(db.doc(`linkCodes/${code}`), { used: true, parentId: PARENT, usedAt: ts() });
  return b;
};

test('sanity: الطبيب الحالي يقرأ قبل التغيير', async () => {
  await assertSucceeds(as(env, DOC).doc(CHILD_PATH).get());
});

test('تغيير الطبيب بدفعة واحدة دون فك الربط أولاً: مسموح', async () => {
  await assertSucceeds(changeBatch(CODE2).commit());
});

test('بعد التغيير: الطبيب القديم يفقد القراءة والطبيب الجديد يقرأ', async () => {
  await assertFails(as(env, DOC).doc(CHILD_PATH).get());
  await assertSucceeds(as(env, OTHER_DOC).doc(CHILD_PATH).get());
});

test('تغيير الطبيب دون تعليم الكود مستخدماً في نفس الدفعة: مرفوض', async () => {
  await assertFails(as(env, PARENT).doc(CHILD_PATH).update({
    assignedDoctor: OTHER_DOC, assignedDoctorInfo: { uid: OTHER_DOC },
    parentId: PARENT, linkCode: CODE3, sharingConsent: { doctor: true },
  }));
});

test('تغيير الطبيب بكود استخدمه حساب آخر: مرفوض', async () => {
  await assertFails(as(env, PARENT).doc(CHILD_PATH).update({
    assignedDoctor: OTHER_DOC, assignedDoctorInfo: { uid: OTHER_DOC },
    parentId: PARENT, linkCode: 'DOC-STRANGER', sharingConsent: { doctor: true },
  }));
});

// ---- فك الربط (على c-un المرتبط بـ OTHER_DOC) ----
const UN_PATH = `parents/${PARENT}/children/c-un`;

test('فك ربط جزئي (assignedDoctor فقط دون assignedDoctorInfo): مرفوض', async () => {
  await assertFails(as(env, PARENT).doc(UN_PATH).update({ assignedDoctor: null }));
});

test('فك الربط كما تفعله الواجهة (تصفير الحقول + إيقاف الموافقة): مسموح', async () => {
  await assertSucceeds(as(env, PARENT).doc(UN_PATH).update({
    assignedDoctor: null, assignedDoctorInfo: null, linkCode: null, sharingConsent: { doctor: false },
  }));
});

test('بعد فك الربط: الطبيب السابق لا يقرأ', async () => {
  await assertFails(as(env, OTHER_DOC).doc(UN_PATH).get());
});

test('إعادة الربط بعد الفك بكود طازج: مسموح ويستعيد الطبيب القراءة', async () => {
  const db = as(env, PARENT);
  const b = db.batch();
  b.update(db.doc(UN_PATH), {
    assignedDoctor: OTHER_DOC, assignedDoctorInfo: { uid: OTHER_DOC, name: 'd2' },
    parentId: PARENT, linkCode: CODE3, sharingConsent: { doctor: true },
  });
  b.update(db.doc(`linkCodes/${CODE3}`), { used: true, parentId: PARENT, usedAt: ts() });
  await assertSucceeds(b.commit());
  await assertSucceeds(as(env, OTHER_DOC).doc(UN_PATH).get());
});
