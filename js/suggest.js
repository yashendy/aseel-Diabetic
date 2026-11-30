// js/suggest.js : اقتراحات المساعد للإدارة (نص يكتبه المستخدم فقط، بدون أي بيانات طفل، ولا يُرسل شيء قبل ضغط زر الإرسال)
import { auth, db } from './firebase-config.js';
import { collection, addDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";

const MAX = 500;

export function looksLikeFeatureRequest(t) {
  const s = String(t || '');
  return /(مش موجود|مش موجوده|مفيش|ما فيش|ماينفعش|عايز(?:ة)? (?:ميزة|خاصية|اضافة|إضافة|زر)|نفسي (?:يكون|يبقى|فيه|يبقي)|يا ?ريت|ميزة (?:جديدة|ناقصة)|خاصية (?:جديدة|ناقصة)|اضافة ميزة|إضافة ميزة)/.test(s);
}

export function openSuggestionBox(container, prefill, page) {
  if (!container) return;
  const old = container.querySelector('.sg-box'); if (old) old.remove();
  const box = document.createElement('div');
  box.className = 'sg-box';
  box.style.cssText = 'margin:10px 0;padding:12px;border:1px solid #c4b5fd;background:#f5f3ff;border-radius:12px;direction:rtl;font-size:13px;color:#1f2937;';
  const title = document.createElement('div');
  title.style.cssText = 'font-weight:700;margin-bottom:6px;';
  title.textContent = '💡 اقتراح للإدارة';
  const note = document.createElement('div');
  note.style.cssText = 'color:#6b7280;margin-bottom:8px;line-height:1.6;';
  note.textContent = 'اكتب الميزة أو التحسين اللي نفسك فيه. ما تكتبش اسم طفلك ولا قراءاته ولا بيانات صحية. محدش هيشوف الاقتراح غير إدارة المنصة، ولن يُرسل قبل ما تضغط إرسال.';
  const ta = document.createElement('textarea');
  ta.maxLength = MAX; ta.rows = 4; ta.value = String(prefill || '').slice(0, MAX);
  ta.style.cssText = 'width:100%;box-sizing:border-box;border:1px solid #d1d5db;border-radius:8px;padding:8px;font:inherit;direction:rtl;';
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:8px;margin-top:8px;align-items:center;';
  const send = document.createElement('button'); send.type = 'button'; send.textContent = 'إرسال للإدارة';
  send.style.cssText = 'background:#7c3aed;color:#fff;border:0;border-radius:8px;padding:8px 14px;cursor:pointer;font:inherit;';
  const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = 'إلغاء';
  cancel.style.cssText = 'background:#e5e7eb;color:#111;border:0;border-radius:8px;padding:8px 14px;cursor:pointer;font:inherit;';
  const msg = document.createElement('span'); msg.style.cssText = 'font-size:12px;';
  row.append(send, cancel, msg);
  box.append(title, note, ta, row);
  container.appendChild(box);
  container.scrollTop = container.scrollHeight;
  ta.focus();

  cancel.onclick = () => box.remove();
  send.onclick = async () => {
    const text = ta.value.trim();
    if (!text) { msg.textContent = 'اكتب الاقتراح أولاً.'; return; }
    const user = auth.currentUser;
    if (!user) { msg.textContent = 'سجّل الدخول أولاً.'; return; }
    send.disabled = true; cancel.disabled = true; msg.textContent = 'جاري الحفظ...';
    try {
      await addDoc(collection(db, 'admin', 'global', 'featureSuggestions'), {
        text: text.slice(0, MAX), page: String(page || ''), status: 'pending',
        requestedByUid: user.uid, createdAt: serverTimestamp()
      });
      box.innerHTML = '';
      const ok = document.createElement('div'); ok.style.cssText = 'font-weight:700;color:#047857;';
      ok.textContent = '✅ تم تسجيل اقتراحك للإدارة. شكراً لك.';
      box.appendChild(ok);
    } catch (e) {
      console.warn('suggestion failed:', e?.code || e);
      send.disabled = false; cancel.disabled = false;
      msg.style.color = '#b91c1c'; msg.textContent = 'تعذر الحفظ، حاول مرة أخرى.';
    }
  };
}

export function offerSuggestion(container, userText, page) {
  if (!container) return;
  const wrap = document.createElement('div');
  wrap.style.cssText = 'margin:6px 0;direction:rtl;';
  const b = document.createElement('button'); b.type = 'button';
  b.textContent = '💡 تحب أسجّل ده كاقتراح للإدارة؟';
  b.style.cssText = 'background:#ede9fe;color:#5b21b6;border:1px solid #c4b5fd;border-radius:999px;padding:6px 12px;cursor:pointer;font:inherit;font-size:12.5px;';
  b.onclick = () => { wrap.remove(); openSuggestionBox(container, userText, page); };
  wrap.appendChild(b);
  container.appendChild(wrap);
  container.scrollTop = container.scrollHeight;
}
