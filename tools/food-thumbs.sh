#!/usr/bin/env bash
# يُشغَّل من Cloud Shell. افتراضياً فحص تجريبي بدون كتابة.
#   bash tools/food-thumbs.sh                 # فحص: يعدّ الأصناف ويقيس أحجام الصور
#   bash tools/food-thumbs.sh --apply --limit 3   # تجربة على 3 أصناف
#   bash tools/food-thumbs.sh --apply         # الكل
# يكتب فقط: ملف food-items/{id}/thumb.jpg في Storage، وحقلي image.thumb و updatedAt في الوثيقة.
# لا يلمس أي قيمة غذائية ولا image.url ولا image.path. يتخطى من له مصغّرة مسبقاً.
set -euo pipefail
P="${PROJECT:-sugar-kids-tracker}"; B="$P.firebasestorage.app"; APPLY=0; LIMIT=100000
while [ $# -gt 0 ]; do case "$1" in --apply) APPLY=1;; --limit) LIMIT="$2"; shift;; esac; shift; done
TOKEN=$(gcloud auth print-access-token)
DOC="https://firestore.googleapis.com/v1/projects/$P/databases/(default)/documents/admin/global/foodItems"
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
python3 - "$TOKEN" "$DOC" > "$W/todo.tsv" <<'PY'
import sys,json,urllib.request
tok,doc=sys.argv[1],sys.argv[2]; pg=""; docs=[]
while True:
    u=doc+"?pageSize=300&mask.fieldPaths=image"+(("&pageToken="+pg) if pg else "")
    d=json.load(urllib.request.urlopen(urllib.request.Request(u,headers={"Authorization":"Bearer "+tok})))
    docs+=d.get("documents",[]); pg=d.get("nextPageToken","")
    if not pg: break
for x in docs:
    im=x.get("fields",{}).get("image",{}).get("mapValue",{}).get("fields",{})
    path=im.get("path",{}).get("stringValue",""); thumb=im.get("thumb",{}).get("stringValue","")
    url=im.get("url",{}).get("stringValue","")
    if path.startswith("food-items/") and "firebasestorage.googleapis.com" in url and not thumb:
        print(x["name"].split("/")[-1]+"\t"+path)
PY
N=$(wc -l < "$W/todo.tsv"); echo "foods needing a thumbnail: $N"
echo "--- size of the first 20 original images (bytes):"
head -20 "$W/todo.tsv" | while IFS=$'\t' read -r ID PATHX; do gsutil -q stat "gs://$B/$PATHX" 2>/dev/null; gsutil ls -l "gs://$B/$PATHX" | head -1 | awk '{print $1}'; done | sort -n | awk '{a[NR]=$1;s+=$1} END{if(NR){print "min",a[1],"median",a[int((NR+1)/2)],"max",a[NR],"avg",int(s/NR)}}'
[ "$APPLY" = 1 ] || { echo "DRY RUN only. Nothing written."; exit 0; }
head -n "$LIMIT" "$W/todo.tsv" | while IFS=$'\t' read -r ID PATHX; do
  gsutil -q cp "gs://$B/$PATHX" "$W/orig"
  python3 - "$W/orig" "$W/thumb.jpg" <<'PYT'
import sys
from PIL import Image, ImageOps
im=ImageOps.exif_transpose(Image.open(sys.argv[1]))
if im.mode in ("RGBA","LA","P"):
    im=im.convert("RGBA"); bg=Image.new("RGB",im.size,(255,255,255)); bg.paste(im,mask=im.split()[-1]); im=bg
else:
    im=im.convert("RGB")
im.thumbnail((300,300))
im.save(sys.argv[2],"JPEG",quality=78,optimize=True)
PYT
  TK=$(python3 -c 'import uuid;print(uuid.uuid4())'); TP="food-items/$ID/thumb.jpg"
  gsutil -q -h "Content-Type:image/jpeg" -h "x-goog-meta-firebaseStorageDownloadTokens:$TK" cp "$W/thumb.jpg" "gs://$B/$TP"
  URL="https://firebasestorage.googleapis.com/v0/b/$B/o/food-items%2F$ID%2Fthumb.jpg?alt=media&token=$TK"
  BODY=$(python3 -c 'import json,sys;print(json.dumps({"fields":{"image":{"mapValue":{"fields":{"thumb":{"stringValue":sys.argv[1]}}}},"updatedAt":{"timestampValue":sys.argv[2]}}}))' "$URL" "$(date -u +%Y-%m-%dT%H:%M:%SZ)")
  R=$(curl -s -X PATCH -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d "$BODY" "$DOC/$ID?updateMask.fieldPaths=image.thumb&updateMask.fieldPaths=updatedAt&currentDocument.exists=true")
  case "$R" in *'"error"'*) echo "ERROR $ID $R";; *) echo "OK $ID $(stat -c%s "$W/thumb.jpg")B";; esac
done
