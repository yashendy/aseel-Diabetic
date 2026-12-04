import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';

export const PARENT = 'parentUid', DOC = 'docUid', OTHER_DOC = 'otherDocUid', STRANGER = 'strangerUid';
export const CHILD_PATH = `parents/${PARENT}/children/c1`;

export async function setup(childOverrides = {}) {
  const env = await initializeTestEnvironment({
    projectId: 'demo-aseel',
    firestore: { rules: readFileSync(new URL('./firestore.test.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8089 },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc(`users/${PARENT}`).set({ role: 'parent' });
    await db.doc(`users/${DOC}`).set({ role: 'doctor', isApproved: true });
    await db.doc(`users/${OTHER_DOC}`).set({ role: 'doctor', isApproved: true });
    await db.doc(`users/${STRANGER}`).set({ role: 'parent' });
    await db.doc(CHILD_PATH).set({
      name: 'test', gender: 'female', birthDate: '2014-04-26',
      assignedDoctor: DOC, sharingConsent: { doctor: true }, glucoseUnit: 'mg/dL', cf: 50,
      glucose_limits: { critical_low: 54, low: 70, high: 180, critical_high: 250, target: 110 },
      cr: { breakfast: 12, lunch: 12, dinner: 12, snack: 15 },
      basalDose: 10, weight: 45, height: 140,
      vitals: { measurementDate: '2026-04-01', bmi: 23, height: 140, weight: 45 },
      ...childOverrides,
    });
  });
  return env;
}
export const as = (env, uid) => env.authenticatedContext(uid).firestore();
