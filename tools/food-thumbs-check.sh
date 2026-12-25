#!/usr/bin/env bash
# قراءة فقط: يتحقق من مصغّرة صنف (ملف Storage + حقول image في Firestore).  bash tools/food-thumbs-check.sh <foodId>...
set -euo pipefail
P="${PROJECT:-sugar-kids-tracker}"; B="$P.firebasestorage.app"; TOKEN=$(gcloud auth print-access-token)
for I in "$@"; do
  echo "== $I"; gsutil ls -l "gs://$B/food-items/$I/" 2>/dev/null | grep -v TOTAL || true
  curl -s -H "Authorization: Bearer $TOKEN" "https://firestore.googleapis.com/v1/projects/$P/databases/(default)/documents/admin/global/foodItems/$I?mask.fieldPaths=image&mask.fieldPaths=updatedAt" | python3 -c 'import sys,json;d=json.load(sys.stdin)["fields"];im=d["image"]["mapValue"]["fields"];print("image keys:",sorted(im));print("thumb:",im["thumb"]["stringValue"][:90]);print("updatedAt:",d.get("updatedAt"))'
done
