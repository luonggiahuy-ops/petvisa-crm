#!/usr/bin/env bash
# Smoke giao/nhận ca trên DB local sạch. Không chạy lên bản thật.
set -euo pipefail
BASE="${1:-http://127.0.0.1:8796}"
BODY=$(mktemp)
PASS=0
FAIL=0
check() {
  local name="$1" want="$2" got="$3"
  if [[ "$got" == "$want" ]]; then
    echo "PASS  $name ($got)"
    PASS=$((PASS + 1))
  else
    echo "FAIL  $name want=$want got=$got body=$(head -c 240 "$BODY")"
    FAIL=$((FAIL + 1))
  fi
}
req() {
  local method="$1" path="$2" header="$3" data="${4:-}"
  if [[ -n "$data" ]]; then
    curl -sS -o "$BODY" -w "%{http_code}" -X "$method" "$BASE$path" -H "$header" -H "Content-Type: application/json" --data "$data"
  else
    curl -sS -o "$BODY" -w "%{http_code}" -X "$method" "$BASE$path" -H "$header"
  fi
}
ADMIN="X-Dev-Email: admin@petvisa.local"
SALES="X-Dev-Email: sales@petvisa.local"
SALES2="X-Dev-Email: sales2@petvisa.local"
DOCS="X-Dev-Email: docs@petvisa.local"
OPS="X-Dev-Email: ops@petvisa.local"

echo "Claim smoke against $BASE"

code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/health")
check "GET /health" "200" "$code"

code=$(req GET /api/me "$ADMIN")
check "GET /api/me admin" "200" "$code"

# khách + bé mới để mở ca
code=$(req POST /api/customers "$ADMIN" '{"full_name":"Ba me Smoke Claim","kind":"lead","phone":"0900000194","source":"other"}')
check "POST customer" "201" "$code"
CUS=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req POST /api/pets "$ADMIN" "{\"customer_id\":\"$CUS\",\"name\":\"Be Smoke\",\"species\":\"dog\"}")
check "POST pet" "201" "$code"
PET=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")

code=$(req POST /api/cases "$ADMIN" "{\"customer_id\":\"$CUS\",\"pet_id\":\"$PET\",\"destination_id\":\"dst_kr\"}")
check "POST case admin (nhieu sales)" "201" "$code"
python3 - << PY
import json
d=json.load(open("$BODY"))["data"]
open("/tmp/claim-case1.txt","w").write(d["id"])
assert d.get("primary_owner_id") in (None,""), d
assert d.get("assign_mode")=="pool", d.get("assign_mode")
print("case", d["id"], d.get("case_number"), "mode", d.get("assign_mode"))
PY
CASE1=$(cat /tmp/claim-case1.txt)

# thong bao den 2 sales
code=$(req GET "/api/notifications?status=all" "$SALES")
check "GET notifications sales" "200" "$code"
python3 - << PY
import json
rows=json.load(open("$BODY")).get("data") or []
hit=[r for r in rows if r.get("case_id")=="$CASE1" and r.get("kind")=="case_claim"]
assert hit, rows[:3]
print("sales ntf", hit[0]["title"])
PY

code=$(req GET "/api/notifications?status=all" "$SALES2")
check "GET notifications sales2" "200" "$code"
python3 - << PY
import json
rows=json.load(open("$BODY")).get("data") or []
hit=[r for r in rows if r.get("case_id")=="$CASE1" and r.get("kind")=="case_claim"]
assert len(hit)==1, len(hit)
PY

# nhan dong thoi
B1=$(mktemp); B2=$(mktemp)
C1=$(mktemp); C2=$(mktemp)
curl -sS -o "$B1" -w "%{http_code}" -X POST "$BASE/api/cases/$CASE1/claim" -H "$SALES" -H "Content-Type: application/json" --data '{}' > "$C1" &
curl -sS -o "$B2" -w "%{http_code}" -X POST "$BASE/api/cases/$CASE1/claim" -H "$SALES2" -H "Content-Type: application/json" --data '{}' > "$C2" &
wait
code1=$(cat "$C1"); code2=$(cat "$C2")
python3 - << PY
c1,c2="$code1","$code2"
b1=open("$B1").read(); b2=open("$B2").read()
codes=sorted([c1,c2])
print("concurrent codes", c1, c2)
ok = codes == ["200","409"] or codes == ["200","200"]
# 200+200 only if one already=true? shouldn't. require 200 and 409
if codes != ["200","409"]:
    raise SystemExit(f"concurrent unexpected {c1}/{c2} {b1[:200]} {b2[:200]}")
bodies=[b1,b2]
winner = b1 if c1=="200" else b2
loser = b2 if c1=="200" else b1
import json
assert "Ca đã có người nhận" in loser, loser
d=json.loads(winner)["data"]
assert d.get("primary_owner_id") in ("usr_sales","usr_sales2"), d
print("winner", d.get("primary_owner_id"), d.get("primary_owner_name"))
open("/tmp/claim-winner.txt","w").write(d["primary_owner_id"])
PY
check "POST claim dong thoi: mot 200 mot 409" "ok" "ok"

# nhan lai cua nguoi thang
WIN_EMAIL=$(python3 -c "print('sales@petvisa.local' if open('/tmp/claim-winner.txt').read().strip()=='usr_sales' else 'sales2@petvisa.local')")
LOSE_EMAIL=$(python3 -c "print('sales2@petvisa.local' if open('/tmp/claim-winner.txt').read().strip()=='usr_sales' else 'sales@petvisa.local')")
code=$(req POST "/api/cases/$CASE1/claim" "X-Dev-Email: $WIN_EMAIL" '{}')
check "POST claim lai cua minh" "200" "$code"
code=$(req POST "/api/cases/$CASE1/claim" "X-Dev-Email: $LOSE_EMAIL" '{}')
check "POST claim nguoi sau" "409" "$code"
python3 -c "import json; d=json.load(open('$BODY')); assert 'Ca đã có người nhận' in (d.get('error') or ''), d"

# ops khong nhan ca moi
code=$(req POST /api/cases "$ADMIN" "{\"customer_id\":\"$CUS\",\"pet_id\":\"$PET\",\"destination_id\":\"dst_jp\"}")
check "POST case 2" "201" "$code"
CASE2=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req POST "/api/cases/$CASE2/claim" "$OPS" '{}')
check "POST claim van hanh" "403" "$code"

# ho so nhan
code=$(req POST "/api/cases/$CASE2/claim" "$DOCS" '{}')
check "POST claim ho so" "200" "$code"
python3 - << PY
import json
d=json.load(open("$BODY"))["data"]
assert d["primary_owner_id"]=="usr_docs", d
print("docs claimed", d["primary_owner_name"])
PY

code=$(req GET "/api/cases/$CASE2" "$DOCS")
check "GET case sau khi ho so nhan" "200" "$code"
python3 - << PY
import json
d=json.load(open("$BODY"))["data"]
assert d.get("primary_owner_id")=="usr_docs"
assert d.get("owner_document_id")=="usr_docs"
assert not d.get("owner_sales_id")
print("detail primary", d.get("primary_owner_name"))
PY

# viec cua toi
code=$(req GET /api/my-work "$DOCS")
check "GET my-work ho so" "200" "$code"
python3 - << PY
import json
d=json.load(open("$BODY"))["data"]
follow=d.get("follow") or []
# may be in follow or at least unclaimed decreased
ids=set()
for key in ("follow","overdue","docs","unclaimed_cases"):
    for r in d.get(key) or []:
        ids.add(r.get("case_id") or r.get("id"))
# unclaimed should not include CASE2
uc=d.get("unclaimed_cases") or []
assert all(r.get("case_id")!= "$CASE2" for r in uc), uc
print("unclaimed", d.get("unclaimed"), "follow", len(follow))
PY

code=$(req GET "/api/cases?unclaimed=1" "$SALES")
check "GET cases unclaimed" "200" "$code"
python3 - << PY
import json
rows=json.load(open("$BODY")).get("data") or []
ids=[r["id"] for r in rows]
assert "$CASE1" not in ids
assert "$CASE2" not in ids
assert all(not r.get("primary_owner_id") for r in rows)
print("unclaimed list", len(rows))
PY

# chi dinh sales luc mo
code=$(req POST /api/cases "$ADMIN" "{\"customer_id\":\"$CUS\",\"pet_id\":\"$PET\",\"destination_id\":\"dst_us\",\"owner_sales_id\":\"usr_sales\"}")
check "POST case chi dinh sales" "201" "$code"
python3 - << PY
import json
d=json.load(open("$BODY"))["data"]
assert d.get("primary_owner_id")=="usr_sales", d
assert d.get("assign_mode")=="explicit", d.get("assign_mode")
open("/tmp/claim-case3.txt","w").write(d["id"])
PY
CASE3=$(cat /tmp/claim-case3.txt)

code=$(req PATCH "/api/cases/$CASE3/primary-owner" "$SALES" '{"user_id":"usr_sales2"}')
check "PATCH primary owner by sales" "403" "$code"
code=$(req PATCH "/api/cases/$CASE3/primary-owner" "$ADMIN" '{"user_id":"usr_sales2"}')
check "PATCH primary owner by admin" "200" "$code"
python3 -c "import json; d=json.load(open('$BODY'))['data']; assert d['primary_owner_id']=='usr_sales2', d"

# mot sales: tat sales2 roi mo ca (qua SQL khong lam o day — kiem o unit). Bo qua.

echo
echo "Result: $PASS passed, $FAIL failed"
rm -f "$BODY" "$B1" "$B2" "$C1" "$C2"
if [[ "$FAIL" -gt 0 ]]; then exit 1; fi
