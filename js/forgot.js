import { auth } from './firebase-config.js';
import { sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";

const f = document.getElementById('forgotForm');
const emailEl = document.getElementById('f-email');
const btn = document.getElementById('btnSend');
const msg = document.getElementById('msg');

function niceErr(e){
  const m = {
    'auth/invalid-email':'صيغة البريد غير صحيحة.',
    'auth/missing-email':'اكتب بريدك الإلكتروني.',
    'auth/user-not-found':'هذا البريد غير مسجل.',
    'auth/too-many-requests':'محاولات كثيرة. انتظر قليلًا ثم حاول مرة أخرى.',
    'auth/network-request-failed':'تعذّر الاتصال بالإنترنت. تحقق من الشبكة وحاول مرة أخرى.',
    'auth/user-disabled':'تم إيقاف هذا الحساب.'
  };
  return m[e && e.code] || 'تعذّر الإرسال. حاول مرة أخرى.';
}
function say(t, ok=false){ msg.textContent=t; msg.className = ok? 'ok' : 'err'; }

f.addEventListener('submit', async (e)=>{
  e.preventDefault();
  btn.disabled = true; btn.textContent='...جارٍ الإرسال';
  msg.textContent='';
  try{
    await sendPasswordResetEmail(auth, emailEl.value.trim());
    say('تم إرسال الرابط إلى بريدك الإلكتروني.', true);
  }catch(err){
    say(niceErr(err));
  }finally{
    btn.disabled = false; btn.textContent='إرسال الرابط';
  }
});
