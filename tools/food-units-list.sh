#!/usr/bin/env bash
# قراءة فقط (Cloud Shell): يطبع الأصناف التي لها وحدة واحدة أو أقل.
set -euo pipefail
P="${PROJECT:-sugar-kids-tracker}"; TOKEN=$(gcloud auth print-access-token)
python3 - "$TOKEN" "https://firestore.googleapis.com/v1/projects/$P/databases/(default)/documents/admin/global/foodItems" <<'PY'
import sys,json,urllib.request
tok,doc=sys.argv[1],sys.argv[2]; pg=""; docs=[]
while True:
    u=doc+"?pageSize=300&mask.fieldPaths=name&mask.fieldPaths=category&mask.fieldPaths=units&mask.fieldPaths=per100&mask.fieldPaths=isActive"+(("&pageToken="+pg) if pg else "")
    d=json.load(urllib.request.urlopen(urllib.request.Request(u,headers={"Authorization":"Bearer "+tok})))
    docs+=d.get("documents",[]); pg=d.get("nextPageToken","")
    if not pg: break
def v(x):
    if "stringValue" in x: return x["stringValue"]
    if "integerValue" in x: return x["integerValue"]
    if "doubleValue" in x: return x["doubleValue"]
    return ""
n=0
for x in docs:
    f=x["fields"]; us=f.get("units",{}).get("arrayValue",{}).get("values",[])
    if len(us)<=1:
        n+=1
        u=[ (lambda m: m.get("label",{}).get("stringValue","")+"="+str(v(m.get("grams",{}) if "grams" in m else m.get("gramsPerUnit",{}))))(e["mapValue"]["fields"]) for e in us]
        p=f.get("per100",{}).get("mapValue",{}).get("fields",{})
        print("|".join([x["name"].split("/")[-1], f["name"]["stringValue"], f.get("category",{}).get("stringValue",""), "carb="+str(v(p.get("carbs_g",{}))), ",".join(u) or "-"]))
print("TOTAL",n)
PY
