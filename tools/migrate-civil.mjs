#!/usr/bin/env node
// tools/migrate-civil.mjs
// ----------------------------------------------------------------------------
// ينقل الرقم المدني من وثيقة الطفل إلى parents/{pid}/children/{cid}/private/identity
// ثم يحذف الحقول القديمة (identity.civilId و civilId و nationalId) من وثيقة الطفل.
//
// من Cloud Shell داخل فولدر tools بعد npm install:
//   node migrate-civil.mjs                 تجربة جافة: يعرض العدد فقط (بدون أرقام) ولا يكتب شيئاً
//   node migrate-civil.mjs --apply         نسخة احتياطية JSON ثم نسخ ثم تحقق ثم حذف القديم
//   node migrate-civil.mjs --child=<id>    لطفل واحد
// لا يحذف الحقل القديم إلا بعد قراءة الوثيقة الجديدة والتأكد أنها تطابقه.
// ----------------------------------------------------------------------------
import { writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const civilOf = (c) => String((c && (c.identity?.civilId || c.civilId || c.nationalId)) || '').trim();
export const normalize = (v) => String(v || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[\s\-]/g, '');

export async function runCivilMigration({ db, FieldValue, apply = false, only = null, backupDir = './civil-backups', log = console.log, now = () => new Date(), write = writeFileSync, mkdir = mkdirSync }) {
  const snap = await db.collectionGroup('children').get();
  const s = { total: 0, withCivil: 0, invalid: 0, alreadyMoved: 0, migrated: 0, failed: 0 };
  const backup = [];
  for (const d of snap.docs) {
    if (only && d.id !== only) continue;
    s.total++;
    const data = d.data();
    const raw = civilOf(data);
    const parentId = d.ref.parent.parent.id;
    if (!raw) continue;
    s.withCivil++;
    const civil = normalize(raw);
    if (!/^\d{6,20}$/.test(civil)) { s.invalid++; log(`SKIP invalid format: ${parentId}/${d.id} (kept as is)`); continue; }
    const target = d.ref.collection('private').doc('identity');
    const have = await target.get();
    if (have.exists && have.data().civilId === civil) s.alreadyMoved++;
    backup.push(structuredClone({ parentId, childId: d.id, identity: data.identity ?? null, civilId: data.civilId ?? null, nationalId: data.nationalId ?? null }));
    if (!apply) continue;
    try {
      if (!have.exists || have.data().civilId !== civil) await target.set({ civilId: civil, updatedAt: FieldValue.serverTimestamp() });
      const back = await target.get();
      if (!back.exists || back.data().civilId !== civil) throw new Error('verify failed');
      await d.ref.update({ 'identity.civilId': FieldValue.delete(), civilId: FieldValue.delete(), nationalId: FieldValue.delete() });
      s.migrated++;
    } catch (e) { s.failed++; log(`FAIL ${parentId}/${d.id}: ${e.message}`); }
  }
  if (apply && backup.length) {
    mkdir(backupDir, { recursive: true });
    const file = `${backupDir}/civil-backup-${now().toISOString().replace(/[:.]/g, '-')}.json`;
    write(file, JSON.stringify(backup, null, 2)); log('backup file: ' + file);
  }
  log(JSON.stringify(s));
  return { summary: s, backup };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { initializeApp, applicationDefault } = await import('firebase-admin/app');
  const { getFirestore, FieldValue } = await import('firebase-admin/firestore');
  initializeApp({ credential: applicationDefault(), projectId: 'sugar-kids-tracker' });
  const apply = process.argv.includes('--apply');
  const only = (process.argv.find(a => a.startsWith('--child=')) || '').slice(8) || null;
  await runCivilMigration({ db: getFirestore(), FieldValue, apply, only });
}
