// js/civil-id.js
// الرقم المدني للطفل يُحفظ في وثيقة فرعية خاصة: parents/{pid}/children/{cid}/private/identity
// القواعد تسمح بقراءتها للأسرة والطبيب المرتبط (بموافقة) والإدارة فقط، ولا يقرأها شريك الرعاية.
import { doc, getDoc, setDoc, deleteDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";

export const civilRef = (db, parentId, childId) => doc(db, 'parents', parentId, 'children', childId, 'private', 'identity');

// الحقول القديمة على وثيقة الطفل (تُقرأ فقط كاحتياط حتى تكتمل الهجرة)
export const legacyCivil = (c) => String((c && (c.identity?.civilId || c.civilId || c.nationalId)) || '').trim();

// يقرأ الرقم المدني: الوثيقة الخاصة أولاً، ثم الحقل القديم إن لم توجد
export async function readCivil(db, parentId, childId, childData = null) {
  try {
    const s = await getDoc(civilRef(db, parentId, childId));
    if (s.exists()) return String(s.data().civilId || '').trim();
  } catch (e) { console.warn('civil read:', e?.code || e); }
  return legacyCivil(childData);
}

// يكتب الرقم المدني (أو يحذف الوثيقة إن كان فارغاً). للأسرة فقط.
export async function writeCivil(db, parentId, childId, civil) {
  const ref = civilRef(db, parentId, childId);
  if (!civil) { try { await deleteDoc(ref); } catch (e) { if (e?.code !== 'not-found') throw e; } return; }
  await setDoc(ref, { civilId: civil, updatedAt: serverTimestamp() });
}
