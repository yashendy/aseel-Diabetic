import { app, auth, db } from './firebase-config.js';
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-functions.js";
import { deleteAccountPhraseMatches, deleteAccountErrorMessage, platformLocalKeys } from './delete-account-ui.js?v=1';
import { onAuthStateChanged, signOut, EmailAuthProvider, reauthenticateWithCredential } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import { clearSessionData } from './session-clear.js';
import { doc, onSnapshot } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";

document.getElementById('btnLogout').addEventListener('click', async ()=>{
  try { await signOut(auth); } catch(e) {}
  clearSessionData();
  location.href = 'index.html';
});

// Reads only users/{uid} (the owner can read it under firestore.rules).
// doctors/{uid} is not readable by rules, so it is no longer listened to.
onAuthStateChanged(auth, (u)=>{
  currentUser = u;
  if(!u) return location.href='index.html';
  onSnapshot(doc(db,'users',u.uid), (s)=>{
    const d = s.exists()? s.data() : {};
    if(d.role==='doctor' && d.isApproved===true){ location.href='doctor-dashboard.html'; return; }
    if(d.role==='dietitian' && d.isApproved===true){ location.href='food-items.html'; return; }
    if(d.status==='rejected') document.getElementById('hint').textContent='تم رفض الطلب. يمكنك تعديل بياناتك وإعادة الإرسال.';
  }, (err)=>{ console.warn('pending listener', err && err.code); });
});

// حذف حساب الطبيب المعلق: نفس تأكيد لوحة الطبيب، والدالة تقبل doctor-pending.
let currentUser = null;
(function initDeleteDoctorAccount() {
  const $ = (id) => document.getElementById(id);
  const dlg = $('deleteDoctorAccountDlg');
  if (!dlg) return;
  const phrase = $('deleteDoctorAccountPhrase'), pass = $('deleteDoctorAccountPassword');
  const confirmBtn = $('deleteDoctorAccountConfirm'), cancelBtn = $('deleteDoctorAccountCancel');
  const msg = $('deleteDoctorAccountMsg');
  let busy = false;
  const refresh = () => { confirmBtn.disabled = busy || !deleteAccountPhraseMatches(phrase.value) || !pass.value; };
  phrase.addEventListener('input', refresh);
  pass.addEventListener('input', refresh);
  $('deleteDoctorAccountBtn').onclick = () => {
    phrase.value = ''; pass.value = ''; msg.classList.add('hidden');
    dlg.classList.remove('hidden'); refresh(); phrase.focus();
  };
  cancelBtn.onclick = () => { if (!busy) dlg.classList.add('hidden'); };
  confirmBtn.onclick = async () => {
    if (busy || !currentUser) return;
    busy = true; refresh(); cancelBtn.disabled = true;
    msg.classList.remove('hidden'); msg.textContent = 'جارٍ حذف الحساب… لا تغلق الصفحة.';
    try {
      const cred = EmailAuthProvider.credential(currentUser.email, pass.value);
      await reauthenticateWithCredential(currentUser, cred);
      pass.value = '';
      const del = httpsCallable(getFunctions(app, 'europe-west1'), 'deleteDoctorAccount', { timeout: 540000 });
      await del({});
      try {
        const keys = [];
        for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
        platformLocalKeys(keys).forEach((k) => localStorage.removeItem(k));
        sessionStorage.clear();
      } catch (e) { /* التخزين محجوب */ }
      try { await signOut(auth); } catch (e) { /* الحساب حُذف أصلًا */ }
      alert('تم حذف حسابك نهائيًا.');
      location.replace('index.html');
    } catch (e) {
      pass.value = '';
      msg.textContent = deleteAccountErrorMessage(e && e.code);
      busy = false; cancelBtn.disabled = false; refresh();
    }
  };
})();
