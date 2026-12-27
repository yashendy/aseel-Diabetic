// js/dietitian-delete.js — حذف حساب أخصائي التغذية (يظهر الزر له وحده؛ الأدمن لا يحذف نفسه من هنا).
// الخادم (deleteDoctorAccount) يعيد المصادقة ويتحقق من الدور؛ هذا الملف واجهة فقط.
import { app, auth } from './firebase-config.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/12.1.0/firebase-functions.js';
import { EmailAuthProvider, reauthenticateWithCredential, signOut } from 'https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js';
import { deleteAccountPhraseMatches, deleteAccountErrorMessage, platformLocalKeys } from './delete-account-ui.js?v=1';

export function setupDietitianDelete() {
  const $ = (id) => document.getElementById(id);
  const btn = $('btn-delete-account'), dlg = $('del-account-dialog');
  if (!btn || !dlg) return;
  const phrase = $('del-account-phrase'), pass = $('del-account-pass');
  const confirmBtn = $('del-account-confirm'), cancelBtn = $('del-account-cancel'), msg = $('del-account-msg');
  let busy = false;
  const refresh = () => { confirmBtn.disabled = busy || !deleteAccountPhraseMatches(phrase.value) || !pass.value; };
  const close = () => { if (!busy) dlg.close(); };
  btn.classList.remove('hidden');
  phrase.addEventListener('input', refresh);
  pass.addEventListener('input', refresh);
  btn.onclick = () => { phrase.value = ''; pass.value = ''; msg.classList.add('hidden'); dlg.showModal(); refresh(); phrase.focus(); };
  cancelBtn.onclick = close;
  $('del-account-x').onclick = close;
  dlg.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); });
  confirmBtn.onclick = async () => {
    const user = auth.currentUser;
    if (busy || !user) return;
    busy = true; refresh(); cancelBtn.disabled = true;
    msg.classList.remove('hidden'); msg.textContent = 'جارٍ حذف الحساب… لا تغلق الصفحة.';
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, pass.value));
      pass.value = '';
      await httpsCallable(getFunctions(app, 'europe-west1'), 'deleteDoctorAccount', { timeout: 540000 })({});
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
}
