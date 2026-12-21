import { auth, db } from './firebase-config.js';
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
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
  if(!u) return location.href='index.html';
  onSnapshot(doc(db,'users',u.uid), (s)=>{
    const d = s.exists()? s.data() : {};
    if(d.role==='doctor' && d.isApproved===true){ location.href='doctor-dashboard.html'; return; }
    if(d.status==='rejected') document.getElementById('hint').textContent='تم رفض الطلب. يمكنك تعديل بياناتك وإعادة الإرسال.';
  }, (err)=>{ console.warn('pending listener', err && err.code); });
});
