#!/usr/bin/env bash
# Cloud Shell. فحص تجريبي افتراضياً؛ --apply للكتابة.
# يضيف وحدة "100 جرام" في آخر قائمة وحدات كل صنف له وحدة واحدة فقط (لا يغيّر ترتيب الوحدات الموجودة ولا أي قيمة غذائية)،
# ووحدات بيتية مصدرها موثّق لأصناف محددة (EXTRA بالأسفل). يكتب فقط units و updatedAt، مع شرط عدم تغيّر الوثيقة أثناء التنفيذ.
set -euo pipefail
P="${PROJECT:-sugar-kids-tracker}"; APPLY=0; [ "${1:-}" = "--apply" ] && APPLY=1
TOKEN=$(gcloud auth print-access-token)
python3 - "$TOKEN" "$P" "$APPLY" <<'PY'
import sys,json,urllib.request,urllib.parse,datetime
tok,P,apply=sys.argv[1],sys.argv[2],sys.argv[3]=="1"
base=f"https://firestore.googleapis.com/v1/projects/{P}/databases/(default)/documents/admin/global/foodItems"
H={"Authorization":"Bearer "+tok}
# وحدات بيتية موثّقة (المفتاح: جزء من الاسم). المصدر في العمود الثالث (للسجل فقط).
EXTRA={
 "عصير أناناس":("كوب",250,"USDA FoodData Central SR Legacy 168205: 1 cup pineapple juice = 250 g"),
 "بوفاك":("حصة صغيرة",30,"FDA RACC (21 CFR 101.12) سناكس: 30 جم"),
}
pg="";docs=[]
while True:
    u=base+"?pageSize=300&mask.fieldPaths=name&mask.fieldPaths=units"+(("&pageToken="+pg) if pg else "")
    d=json.load(urllib.request.urlopen(urllib.request.Request(u,headers=H)));docs+=d.get("documents",[]);pg=d.get("nextPageToken","")
    if not pg:break
def num(m):
    g=m.get("grams",{}); return float(g.get("doubleValue",g.get("integerValue",0)))
plan=[]
for x in docs:
    f=x["fields"];us=f.get("units",{}).get("arrayValue",{}).get("values",[])
    if len(us)>1: continue
    name=f["name"]["stringValue"]; new=list(us); notes=[]
    has=lambda g:any(num(u["mapValue"]["fields"])==g for u in new)
    for k,(lab,g,src) in EXTRA.items():
        if k in name and not has(g):
            new.append({"mapValue":{"fields":{"label":{"stringValue":f"{lab} ({g} جم)"},"grams":{"doubleValue":float(g)}}}}); notes.append(src)
    if not has(100.0):
        new.append({"mapValue":{"fields":{"label":{"stringValue":"100 جرام"},"grams":{"doubleValue":100.0}}}}); notes.append("100 جرام")
    if len(new)>len(us): plan.append((x["name"],x["updateTime"],name,len(us),new,notes))
print(f"foods with <=1 unit: {sum(1 for x in docs if len(x['fields'].get('units',{}).get('arrayValue',{}).get('values',[]))<=1)}; will change: {len(plan)}")
for p in plan: print(p[0].split('/')[-1],"|",p[2],"|",p[3],"->",len(p[4]),"|"," + ".join(p[5]))
if not apply: print("DRY RUN only. Nothing written."); sys.exit(0)
ok=0
for full,ut,name,_,new,_n in plan:
    q=urllib.parse.urlencode([("updateMask.fieldPaths","units"),("updateMask.fieldPaths","updatedAt"),("currentDocument.updateTime",ut)])
    body={"fields":{"units":{"arrayValue":{"values":new}},"updatedAt":{"timestampValue":datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")}}}
    r=urllib.request.Request(f"https://firestore.googleapis.com/v1/{full}?{q}",data=json.dumps(body).encode(),method="PATCH",headers={**H,"Content-Type":"application/json"})
    try: urllib.request.urlopen(r); ok+=1; print("OK",full.split('/')[-1])
    except Exception as e: print("ERROR",full.split('/')[-1],e)
print("written:",ok,"of",len(plan))
PY
