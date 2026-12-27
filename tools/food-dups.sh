#!/usr/bin/env bash
# قراءة فقط: يعرض الأصناف المكررة الاسم في admin/global/foodItems مع حقولها للمقارنة.  bash tools/food-dups.sh
set -euo pipefail
P="${PROJECT:-sugar-kids-tracker}"; TOKEN=$(gcloud auth print-access-token)
DOC="https://firestore.googleapis.com/v1/projects/$P/databases/(default)/documents/admin/global/foodItems"
python3 - "$TOKEN" "$DOC" "$@" <<'PY'
import sys,json,urllib.request,re,collections
tok,doc=sys.argv[1],sys.argv[2]; pg=""; docs=[]
while True:
    u=doc+"?pageSize=300"+(("&pageToken="+pg) if pg else "")
    d=json.load(urllib.request.urlopen(urllib.request.Request(u,headers={"Authorization":"Bearer "+tok})))
    docs+=d.get("documents",[]); pg=d.get("nextPageToken","")
    if not pg: break
def v(f):
    if f is None: return None
    for k,x in f.items():
        if k=="mapValue": return {a:v(b) for a,b in x.get("fields",{}).items()}
        if k=="arrayValue": return [v(i) for i in x.get("values",[])]
        if k in("integerValue","doubleValue"): return float(x)
        if k=="nullValue": return None
        return x
pats=sys.argv[3:]
def norm(s):
    s=(s or "").lower()
    for a,b in (("أ","ا"),("إ","ا"),("آ","ا"),("ى","ي"),("ة","ه")): s=s.replace(a,b)
    return re.sub(r"[\W_]+"," ",s).strip()
g=collections.defaultdict(list)
for x in docs:
    f={k:v(b) for k,b in x["fields"].items()}; f["_id"]=x["name"].split("/")[-1]
    g[norm(f.get("name") or f.get("nameAr") or "")].append(f)
for n,l in g.items():
    if (pats and any(norm(q) in n for q in pats)) or (not pats and len(l)>1 and n):
        print("=== ",n)
        for f in l:
            nu=f.get("nutrition") or f.get("per100") or {}
            print(" id",f["_id"],"| name:",f.get("name"),"| src:",f.get("source"),"| ver:",f.get("verified"),"| arch:",f.get("archived"),"| cat:",f.get("category"))
            print("    created",f.get("createdAt"),"upd",f.get("updatedAt"),"| units:",[ (u.get("name") if isinstance(u,dict) else u) for u in (f.get("units") or [])])
            print("    nut:",json.dumps(nu,ensure_ascii=False)[:160],"| img:",bool((f.get("image") or {}).get("path")))
PY
