#!/usr/bin/env bash
# نشر ميزة الإشعارات على التجربة فقط (aseel-staging). يرفض العمل على أي مشروع آخر.
# التشغيل من جذر المشروع:  bash scripts/deploy-staging.sh
set -euo pipefail

PROJECT="aseel-staging"
FB="npx -y firebase-tools@latest"

# 1) تسجيل الدخول لو لسه (يفتح المتصفح عندك أنتِ؛ لا تُرسلي أي بيانات دخول لأحد)
if ! $FB projects:list 2>/dev/null | grep -q "$PROJECT"; then
  $FB login
fi
$FB projects:list | grep -q "$PROJECT" || { echo "المشروع $PROJECT غير ظاهر لحسابك. أوقفت التنفيذ."; exit 1; }

echo "سيتم النشر على: $PROJECT (تجربة، بيانات وهمية فقط). Ctrl+C للإلغاء خلال 5 ثوانٍ."
sleep 5

# --non-interactive: لا يحذف أي فهرس موجود في المشروع وغير موجود في الملف
$FB deploy --only firestore:rules,firestore:indexes --project "$PROJECT" --non-interactive
$FB deploy --only functions:notifyOutOfRange,functions:notifyReviewDue --project "$PROJECT" --non-interactive
$FB deploy --only hosting --project "$PROJECT" --non-interactive

echo "تم. افتحي https://aseel-staging.web.app وجرّبي فحص الدخان من DEPLOYMENT.md"
