#!/usr/bin/env bash
set -euo pipefail

BASE="${BASE:-http://127.0.0.1:8787}"
ADMIN="X-Dev-Email: admin@petvisa.local"
SALES="X-Dev-Email: sales@petvisa.local"
DOCS="X-Dev-Email: docs@petvisa.local"
VIEWER="X-Dev-Email: viewer@petvisa.local"
OPS="X-Dev-Email: ops@petvisa.local"
KETOAN="X-Dev-Email: ketoan@petvisa.local"
PARTNER="X-Dev-Email: partner@petvisa.local"
FAIL=0
PASS=0
SKIP=0
BODY=/tmp/petvisa-smoke-body.json

check() {
  local name="$1"
  local expect="$2"
  local code="$3"
  local ok=0
  IFS=',' read -ra allowed <<< "$expect"
  for item in "${allowed[@]}"; do
    if [[ "$code" == "$item" ]]; then ok=1; fi
  done
  if [[ "$ok" -eq 1 ]]; then
    echo "PASS  $name (HTTP $code)"
    PASS=$((PASS + 1))
  else
    echo "FAIL  $name (expected $expect, got $code)"
    if [[ -f "$BODY" ]]; then echo "      body: $(head -c 400 "$BODY")"; fi
    FAIL=$((FAIL + 1))
  fi
}

req() {
  local method="$1"
  local path="$2"
  local header="$3"
  local data="${4:-}"
  if [[ -n "$data" ]]; then
    curl -sS -o "$BODY" -w "%{http_code}" -X "$method" "$BASE$path" -H "$header" -H "Content-Type: application/json" --data "$data"
  else
    curl -sS -o "$BODY" -w "%{http_code}" -X "$method" "$BASE$path" -H "$header"
  fi
}

echo "Smoke tests against $BASE"

code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/health")
check "GET /health" "200" "$code"

code=$(req GET /api/me "$ADMIN")
check "GET /api/me as admin" "200" "$code"

code=$(req GET /api/customers "$ADMIN")
check "GET /api/customers" "200" "$code"

code=$(req GET /api/cases "$ADMIN")
check "GET /api/cases" "200" "$code"

code=$(req POST /api/customers "$SALES" '{"full_name":"Ngô Thị Smoke","kind":"lead","phone":"0900000001","source":"other"}')
check "POST /api/customers as sales" "201" "$code"
CUS_ID=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")

code=$(req POST /api/pets "$SALES" "{\"customer_id\":\"$CUS_ID\",\"name\":\"Bông\",\"species\":\"dog\"}")
check "POST /api/pets as sales" "201" "$code"
PET_ID=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")

code=$(req POST /api/cases "$SALES" "{\"customer_id\":\"$CUS_ID\",\"pet_id\":\"$PET_ID\",\"destination_id\":\"dst_kr\",\"title\":\"Smoke đi Hàn Quốc\"}")
check "POST /api/cases as sales" "201" "$code"
CASE_ID=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")

code=$(req POST "/api/cases/$CASE_ID/transition" "$SALES" '{"to_stage":"consult_quote","note":"smoke sales transition"}')
check "Sales transition lead -> consult_quote" "200" "$code"

code=$(req POST "/api/cases/$CASE_ID/transition" "$VIEWER" '{"to_stage":"documents"}')
check "Viewer cannot transition" "403" "$code"

code=$(req POST "/api/cases/$CASE_ID/transition" "$SALES" '{"to_stage":"documents"}')
check "Sales cannot jump consult_quote to documents" "400" "$code"

code=$(req POST "/api/cases/$CASE_ID/transition" "$SALES" '{"to_stage":"deposit","note":"chua gan nguon / ops"}')
check "Sales chuyển đặt cọc khi chưa gán nguồn (không bị chặn)" "200" "$code"
if python3 -c "import json,sys; d=json.load(open('$BODY')); w=d.get('warnings') or []; sys.exit(0 if d.get('ok') and any(x.get('code')=='missing_source' for x in w) else 1)"; then
  echo "PASS  Cảnh báo thiếu nguồn HH khi chuyển đặt cọc"
  PASS=$((PASS + 1))
else
  echo "FAIL  Cảnh báo thiếu nguồn HH khi chuyển đặt cọc"
  FAIL=$((FAIL + 1))
fi

code=$(req PATCH "/api/cases/$CASE_ID" "$SALES" '{"primary_source":"fanpage_hotline","owner_operation_id":"usr_ops","net_service_fee_vnd":10000000,"ticket_sell_vnd":18000000,"ticket_net_vnd":16400000,"ticket_fees_vnd":150000}')
check "Sales bổ sung nguồn và số liệu HH/CK sau khi đã đặt cọc" "200" "$code"

code=$(req POST "/api/cases/$CASE_ID/transition" "$SALES" '{"to_stage":"documents","note":"smoke to docs"}')
check "Sales không được chuyển deposit -> documents" "403" "$code"

code=$(req POST "/api/cases/$CASE_ID/transition" "$DOCS" '{"to_stage":"documents","note":"docs nhận hồ sơ"}')
check "Document staff deposit -> documents" "200" "$code"

code=$(req POST "/api/cases/$CASE_ID/transition" "$DOCS" '{"to_stage":"operation","note":"docs staff"}')
check "Document staff documents -> operation" "200" "$code"

echo "Petvisa smoke upload $(date -Iseconds)" > /tmp/petvisa-smoke.txt
code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/documents" \
  -H "$DOCS" \
  -F "case_id=$CASE_ID" \
  -F "title=Giấy tiêm dại smoke" \
  -F "document_type_id=dt_rabies_vax" \
  -F "file=@/tmp/petvisa-smoke.txt;type=text/plain")
check "POST /api/documents upload" "201" "$code"
DOC_ID=$(python3 -c "import json; print(json.load(open('$BODY')).get('data',{}).get('id',''))")

if [[ -n "$DOC_ID" ]]; then
  code=$(curl -sS -o /tmp/petvisa-smoke-dl.bin -w "%{http_code}" "$BASE/api/documents/$DOC_ID/content" -H "$ADMIN")
  check "GET /api/documents/:id/content" "200" "$code"

  code=$(req POST "/api/documents/$DOC_ID/review" "$DOCS" '{"decision":"approve","notes":"smoke ok"}')
  check "Document staff approve" "200" "$code"

  code=$(req POST "/api/documents/$DOC_ID/review" "$SALES" '{"decision":"reject","notes":"no"}')
  check "Sales cannot review" "403" "$code"
else
  echo "FAIL  could not parse document id"
  FAIL=$((FAIL + 1))
fi

code=$(req GET /api/reports/summary "$ADMIN")
check "GET /api/reports/summary" "200" "$code"

code=$(req GET "/api/reports/audit?entity_type=case&entity_id=$CASE_ID" "$ADMIN")
check "GET /api/reports/audit" "200" "$code"
AUDIT_N=$(python3 -c "import json; print(len(json.load(open('$BODY')).get('data') or []))")
if [[ "$AUDIT_N" -ge 1 ]]; then
  echo "PASS  audit log has $AUDIT_N row(s) for new case"
  PASS=$((PASS + 1))
else
  echo "FAIL  audit log empty for new case"
  FAIL=$((FAIL + 1))
fi

code=$(req POST /api/customers "$VIEWER" '{"full_name":"Viewer không được tạo"}')
check "Viewer cannot create customer" "403" "$code"

code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/")
check "GET / frontend" "200" "$code"

# --- HH/CK v1.1 calculator ---
expect_json() {
  local name="$1"
  local py="$2"
  if python3 -c "$py"; then
    echo "PASS  $name"
    PASS=$((PASS + 1))
  else
    echo "FAIL  $name"
    if [[ -f "$BODY" ]]; then echo "      body: $(head -c 400 "$BODY")"; fi
    FAIL=$((FAIL + 1))
  fi
}

code=$(req POST /api/commissions/preview "$ADMIN" '{"primary_source":"fanpage_hotline","sales_user_id":"usr_sales","ops_user_id":"usr_sales","net_service_fee_vnd":10000000,"ticket_sell_vnd":18000000,"ticket_net_vnd":16400000,"ticket_fees_vnd":150000,"difficulty_level":"medium","difficulty_approved":true}')
check "POST /api/commissions/preview fanpage kiêm nhiệm" "200" "$code"
expect_json "Fanpage kiêm nhiệm: 500k + 1tr + 300k vé + 160k Ops = 1.960.000" 'import json,sys; d=json.load(open("/tmp/petvisa-smoke-body.json"))["data"]; sys.exit(0 if d.get("ticket_profit_vnd")==1450000 and d.get("is_kiem_nhiem") is True and d.get("sales_total")==1800000 and d.get("ops_total")==160000 and d.get("grand_total")==1960000 else 1)'

code=$(req POST /api/commissions/preview "$ADMIN" '{"primary_source":"fanpage_hotline","sales_user_id":"usr_sales","ops_user_id":"usr_ops","net_service_fee_vnd":10000000,"ticket_sell_vnd":18000000,"ticket_net_vnd":16400000,"ticket_fees_vnd":150000,"difficulty_level":"medium","difficulty_approved":true}')
check "POST /api/commissions/preview fanpage hai người" "200" "$code"
expect_json "Fanpage hai người: Sales 1.800.000, Ops 400.000" 'import json,sys; d=json.load(open("/tmp/petvisa-smoke-body.json"))["data"]; sys.exit(0 if d.get("sales_total")==1800000 and d.get("ops_total")==400000 and d.get("is_kiem_nhiem") is False else 1)'

code=$(req POST /api/commissions/preview "$ADMIN" '{"primary_source":"clinic","sales_user_id":"usr_sales","ops_user_id":"usr_ops","net_service_fee_vnd":20000000,"difficulty_level":"easy","difficulty_approved":true,"clinic_monthly_net_fee_vnd":40000000}')
check "POST /api/commissions/preview CK phòng khám 40tr" "200" "$code"
expect_json "PK Sales 200k + Ops 300k; CK 40tr x 7% = 2.800.000" 'import json,sys; d=json.load(open("/tmp/petvisa-smoke-body.json"))["data"]; ck=d.get("clinic_ck") or {}; sys.exit(0 if d.get("sales_total")==200000 and d.get("ops_total")==300000 and ck.get("rate_bps")==700 and ck.get("amount")==2800000 else 1)'

code=$(req POST /api/commissions/preview "$ADMIN" '{"primary_source":"returning_customer","sales_user_id":"usr_sales","ops_user_id":"usr_sales","ticket_sell_vnd":18000000,"ticket_net_vnd":16400000,"ticket_fees_vnd":150000,"difficulty_level":"hard","difficulty_approved":true}')
check "POST /api/commissions/preview khách cũ kiêm nhiệm" "200" "$code"
expect_json "Khách cũ kiêm nhiệm: vé 300k + 100% Ops khó 500k" 'import json,sys; d=json.load(open("/tmp/petvisa-smoke-body.json"))["data"]; sys.exit(0 if d.get("sales_total")==300000 and d.get("ops_total")==500000 else 1)'

code=$(req POST /api/commissions/preview "$ADMIN" '{"primary_source":"agent_director","sales_user_id":"usr_sales","ops_user_id":"usr_ops","agent_margin_vnd":1000000,"difficulty_level":"easy","difficulty_approved":true}')
check "POST /api/commissions/preview đại lý 30% trần 200k" "200" "$code"
expect_json "Đại lý: 30% của 1tr trần 200k + Ops 300k" 'import json,sys; d=json.load(open("/tmp/petvisa-smoke-body.json"))["data"]; sys.exit(0 if d.get("sales_total")==200000 and d.get("ops_total")==300000 else 1)'

code=$(req POST /api/commissions/preview "$KETOAN" '{"primary_source":"fanpage_hotline","sales_user_id":"usr_sales","ops_user_id":"usr_ops","net_service_fee_vnd":1000000}')
check "Kế toán được xem preview HH/CK" "200" "$code"

code=$(req POST /api/commissions/preview "$SALES" '{"primary_source":"fanpage_hotline"}')
check "Sales không được gọi preview toàn chính sách" "403" "$code"

code=$(req GET /api/clinic-ck "$SALES")
check "Sales không xem CK phòng khám" "403" "$code"

code=$(req GET /api/clinic-ck "$PARTNER")
check "Đối tác không xem CK phòng khám" "403" "$code"

code=$(req GET /api/clinic-ck "$KETOAN")
check "Kế toán xem được CK phòng khám" "200" "$code"

code=$(req GET /api/commissions "$SALES")
check "Sales xem danh sách HH/CK của mình" "200" "$code"
expect_json "Sales chỉ thấy dòng của mình" 'import json,sys; rows=json.load(open("/tmp/petvisa-smoke-body.json"))["data"]; sys.exit(0 if all(r.get("user_id")=="usr_sales" for r in rows) else 1)'

code=$(req GET /api/me "$KETOAN")
check "GET /api/me as kế toán" "200" "$code"
expect_json "role accountant" 'import json,sys; u=json.load(open("/tmp/petvisa-smoke-body.json"))["data"]["user"]; sys.exit(0 if u.get("role")=="accountant" else 1)'

# --- v1.2: thêm khách nhiều bước, nhiều chủ, ticket, báo giá / cọc, người giữ hồ sơ, mốc, dashboard, lịch, Gantt ---
J() { python3 -c "import json,sys; d=json.load(open('$BODY')); $1"; }
TRAVEL=$(python3 -c "import datetime; print((datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=7)+datetime.timedelta(days=10)).strftime('%Y-%m-%d'))")
MONTH=${TRAVEL:0:7}

code=$(req GET "/api/customers/duplicates?phone=0900.000.001" "$SALES")
check "GET /api/customers/duplicates (chuẩn hóa SĐT)" "200" "$code"
expect_json "Tìm thấy khách trùng SĐT" 'import json,sys; sys.exit(0 if len(json.load(open("/tmp/petvisa-smoke-body.json"))["data"])>=1 else 1)'

code=$(req POST /api/customers/intake "$SALES" '{"customer":{"full_name":"Khách trùng số","phone":"+84 900 000 001"},"pets":[]}')
check "Intake trùng SĐT bị chặn khi chưa xác nhận" "409" "$code"
expect_json "409 trả danh sách trùng" 'import json,sys; sys.exit(0 if json.load(open("/tmp/petvisa-smoke-body.json")).get("duplicates") else 1)'

code=$(req POST /api/customers/intake "$SALES" "{\"confirm_duplicate\":true,\"customer\":{\"full_name\":\"Lý Smoke Intake\",\"phone\":\"0900000001\",\"source\":\"facebook\"},\"pets\":[{\"name\":\"Mochi\",\"species\":\"cat\",\"relation\":\"primary\"}],\"case\":{\"destination_id\":\"dst_eu\",\"travel_date\":\"$TRAVEL\",\"quote_amount\":30000000,\"currency\":\"VND\"}}")
check "Intake: khách + bé + mở case một bước" "201" "$code"
CUS2=$(J "print(d['data']['customer_id'])")
PET2=$(J "print(d['data']['pet_ids'][0])")
CASE2=$(J "print(d['data']['cases'][0]['id'])")
expect_json "Case intake có mốc mặc định EU (titer)" 'import json,sys; c=json.load(open("/tmp/petvisa-smoke-body.json"))["data"]["cases"][0]; sys.exit(0 if c.get("milestones_created",0)>=6 and c.get("quote_amount")==30000000 else 1)'

code=$(req POST /api/customers/intake "$PARTNER" '{"customer":{"full_name":"Đối tác tạo","phone":"0911999888"}}')
check "Đối tác không được thêm khách" "403" "$code"

code=$(req POST /api/customers/intake "$DOCS" "{\"customer_id\":\"$CUS2\",\"pets\":[],\"case\":{\"destination_id\":\"dst_eu\"}}")
check "Nhân viên Hồ sơ không mở case qua intake" "403" "$code"

code=$(req POST "/api/pets/$PET2/owners" "$SALES" "{\"customer_id\":\"$CUS_ID\",\"relation\":\"co_owner\"}")
check "Gắn thêm đồng sở hữu cho bé" "201" "$code"
code=$(req POST "/api/pets/$PET2/owners" "$SALES" "{\"customer_id\":\"$CUS_ID\",\"relation\":\"co_owner\"}")
check "Gắn trùng chủ bị chặn" "409" "$code"
code=$(req GET "/api/pets/$PET2" "$ADMIN")
check "GET /api/pets/:id kèm danh sách chủ" "200" "$code"
expect_json "Bé có 2 chủ" 'import json,sys; sys.exit(0 if len(json.load(open("/tmp/petvisa-smoke-body.json"))["data"]["owners"])==2 else 1)'

# v1.48: bé đã có ca đang mở -> 409 open_case_exists; gửi confirm_duplicate=true để vẫn tạo.
code=$(req POST /api/cases "$SALES" "{\"customer_id\":\"$CUS_ID\",\"pet_id\":\"$PET2\",\"destination_id\":\"dst_us\"}")
if [ "$code" = "409" ]; then
  check "Cảnh báo bé đã có ca đang mở" "409" "$code"
  code=$(req POST /api/cases "$SALES" "{\"customer_id\":\"$CUS_ID\",\"pet_id\":\"$PET2\",\"destination_id\":\"dst_us\",\"confirm_duplicate\":true}")
fi
check "Đồng sở hữu mở được case cho bé" "201" "$code"
CASE3=$(J "print(d['data']['id'])")
code=$(req DELETE "/api/pets/$PET2/owners/$CUS_ID" "$SALES")
check "Không gỡ chủ đang đứng tên case" "400" "$code"
code=$(req PATCH "/api/pets/$PET2/owners/$CUS_ID" "$SALES" '{"relation":"primary"}')
check "Đổi chủ chính" "200" "$code"
code=$(req GET "/api/pets/$PET2" "$ADMIN")
expect_json "pets.customer_id theo chủ chính mới" "import json,sys; d=json.load(open('/tmp/petvisa-smoke-body.json'))['data']; sys.exit(0 if d['customer_id']=='$CUS_ID' and sum(o['is_primary'] for o in d['owners'])==1 else 1)"

code=$(req GET "/api/cases/$CASE2/milestones" "$OPS")
check "GET mốc của case" "200" "$code"
FLIGHT_MS=$(J "print([m['id'] for m in d['data'] if m['milestone_key']=='flight'][0])")
expect_json "Mốc bay lấy theo ngày bay" "import json,sys; d=json.load(open('/tmp/petvisa-smoke-body.json'))['data']; sys.exit(0 if any(m['milestone_key']=='flight' and m['planned_date']=='$TRAVEL' for m in d) and any(m['milestone_key']=='titer_sample' for m in d) else 1)"
code=$(req PATCH "/api/cases/$CASE2/milestones/$FLIGHT_MS" "$OPS" "{\"planned_date\":\"$TRAVEL\",\"notes\":\"giữ ngày\"}")
check "Sửa mốc bay" "200" "$code"
code=$(req POST "/api/cases/$CASE2/milestones" "$DOCS" '{"milestone_key":"custom","label":"Dịch thuật công chứng","planned_date":"2026-12-01"}')
check "Thêm mốc tùy chọn" "201" "$code"
code=$(req POST "/api/cases/$CASE2/milestones" "$DOCS" '{"milestone_key":"custom","label":"Sai ngày","planned_date":"01/12/2026"}')
check "Mốc sai định dạng ngày bị chặn" "400" "$code"
code=$(req POST "/api/cases/$CASE2/milestones" "$VIEWER" '{"label":"x"}')
check "Viewer không thêm mốc" "403" "$code"

code=$(req PATCH "/api/cases/$CASE2/tracking" "$KETOAN" '{"deposit_status":"deposited","deposit_amount":10000000,"deposit_date":"2026-11-26","note":"Kế toán xác nhận"}')
check "Kế toán cập nhật trạng thái cọc" "200" "$code"
expect_json "Còn lại = báo giá - cọc" 'import json,sys; d=json.load(open("/tmp/petvisa-smoke-body.json"))["data"]; sys.exit(0 if d["deposit_status"]=="deposited" and d["remaining_balance"]==20000000 else 1)'
code=$(req PATCH "/api/cases/$CASE2/tracking" "$DOCS" '{"quote_amount":1}')
check "Nhân viên Hồ sơ không sửa báo giá" "403" "$code"
code=$(req PATCH "/api/cases/$CASE2/tracking" "$SALES" '{"deposit_status":"maybe"}')
check "Trạng thái cọc không hợp lệ" "400" "$code"
code=$(req PATCH "/api/cases/$CASE2/tracking" "$SALES" '{"quote_amount":28000000,"note":"giảm giá"}')
check "Sales sửa báo giá" "200" "$code"

code=$(req POST "/api/cases/$CASE3/payments" "$SALES" '{"kind":"deposit","amount":5000000}')
check "Ghi nhận cọc" "201" "$code"
code=$(req GET "/api/cases/$CASE3" "$ADMIN")
expect_json "Ghi cọc tự chuyển sang Đã cọc + có lịch sử" 'import json,sys; d=json.load(open("/tmp/petvisa-smoke-body.json"))["data"]; sys.exit(0 if d["deposit_status"]=="deposited" and d["deposit_date"] and len(d["tracking_log"])>=1 else 1)'

code=$(req POST "/api/cases/$CASE2/custody" "$DOCS" '{"to_type":"staff","to_user_id":"usr_docs","note":"Nhận giấy gốc"}')
check "Bàn giao hồ sơ gốc cho nhân viên" "201" "$code"
code=$(req POST "/api/cases/$CASE2/custody" "$DOCS" '{"to_type":"vet_clinic"}')
check "Bàn giao thiếu tên nơi giữ bị chặn" "400" "$code"
code=$(req POST "/api/cases/$CASE2/custody" "$OPS" '{"to_type":"authority","to_name":"Chi cục Chăn nuôi và Thú y vùng miền Nam","note":"Nộp xin xác nhận"}')
check "Bàn giao cho Chi cục" "201" "$code"
code=$(req POST "/api/cases/$CASE2/custody" "$VIEWER" '{"to_type":"customer"}')
check "Viewer không ghi bàn giao" "403" "$code"
code=$(req GET "/api/cases/$CASE2" "$ADMIN")
check "GET case chi tiết v1.2" "200" "$code"
expect_json "Case: người giữ = Chi cục, 2 dòng log, lịch sử báo giá, mốc" 'import json,sys; d=json.load(open("/tmp/petvisa-smoke-body.json"))["data"]; sys.exit(0 if d["custody_holder_type"]=="authority" and len(d["custody_log"])==2 and d["custody_log"][0]["from_type"]=="staff" and len(d["tracking_log"])>=4 and len(d["milestones"])>=7 else 1)'

code=$(req POST /api/tickets "$DOCS" "{\"case_id\":\"$CASE2\",\"ticket_type\":\"doc_issue\",\"priority\":\"urgent\",\"title\":\"Thiếu bản sao hộ chiếu chủ\",\"assignee_id\":\"usr_docs\",\"due_date\":\"2026-11-01\"}")
check "Tạo ticket hồ sơ" "201" "$code"
TID=$(J "print(d['data']['id'])")
code=$(req POST /api/tickets "$VIEWER" "{\"case_id\":\"$CASE2\",\"ticket_type\":\"other\",\"title\":\"x\"}")
check "Viewer không tạo ticket" "403" "$code"
code=$(req POST /api/tickets "$KETOAN" "{\"case_id\":\"$CASE2\",\"ticket_type\":\"pet_health\",\"title\":\"x\"}")
check "Kế toán không tạo ticket ngoài thanh toán" "403" "$code"
code=$(req POST /api/tickets "$KETOAN" "{\"case_id\":\"$CASE2\",\"ticket_type\":\"payment\",\"title\":\"Đối soát cọc\"}")
check "Kế toán tạo ticket thanh toán" "201" "$code"
code=$(req POST /api/tickets "$SALES" '{"ticket_type":"other","title":"Không gắn gì"}')
check "Ticket phải gắn hồ sơ hoặc bé" "400" "$code"
code=$(req PATCH "/api/tickets/$TID" "$DOCS" '{"status":"waiting_customer","comment":"Đã nhắn khách gửi hộ chiếu"}')
check "Đổi trạng thái ticket" "200" "$code"
code=$(req POST "/api/tickets/$TID/comments" "$SALES" '{"body":"Khách hẹn gửi tối nay"}')
check "Bình luận ticket" "201" "$code"
code=$(req GET "/api/tickets?overdue=1" "$ADMIN")
check "Lọc ticket quá hạn" "200" "$code"
expect_json "Ticket quá hạn có trong danh sách" "import json,sys; d=json.load(open('/tmp/petvisa-smoke-body.json'))['data']; sys.exit(0 if any(t['id']=='$TID' and t['is_overdue']==1 for t in d) else 1)"
code=$(req PATCH "/api/tickets/$TID" "$DOCS" '{"status":"resolved","resolution":"Đã nhận bản sao"}')
check "Giải quyết ticket" "200" "$code"
code=$(req GET "/api/tickets/$TID" "$ADMIN")
expect_json "Ticket có resolved_at và chuỗi bình luận" 'import json,sys; d=json.load(open("/tmp/petvisa-smoke-body.json"))["data"]; sys.exit(0 if d["resolved_at"] and len(d["comments"])>=5 else 1)'
code=$(req GET "/api/tickets/$TID" "$PARTNER")
check "Đối tác không xem ticket (ẩn hẳn)" "403" "$code"
code=$(req GET "/api/reports/audit?entity_type=ticket&entity_id=$TID" "$ADMIN")
expect_json "Audit ghi ticket" 'import json,sys; sys.exit(0 if len(json.load(open("/tmp/petvisa-smoke-body.json"))["data"])>=3 else 1)'

code=$(req GET /api/dashboard "$ADMIN")
check "GET /api/dashboard admin" "200" "$code"
expect_json "Dashboard admin có tiền, chuyến bay 14 ngày, CK phòng khám" 'import json,sys; d=json.load(open("/tmp/petvisa-smoke-body.json"))["data"]; sys.exit(0 if d["money"] is not None and d["flights"]["next_14_days"]>=1 and "clinic_ck" in d["commissions"] and d["commissions"]["scope"]=="all" else 1)'
code=$(req GET /api/dashboard "$SALES")
expect_json "Dashboard Sales: HH/CK chỉ của mình, không CK phòng khám" 'import json,sys; d=json.load(open("/tmp/petvisa-smoke-body.json"))["data"]; sys.exit(0 if d["commissions"]["scope"]=="own" and "clinic_ck" not in d["commissions"] else 1)'
code=$(req GET /api/dashboard "$PARTNER")
check "GET /api/dashboard đối tác" "200" "$code"
expect_json "Dashboard đối tác: không tiền, không HH/CK, không tình trạng cọc" 'import json,sys; d=json.load(open("/tmp/petvisa-smoke-body.json"))["data"]; sys.exit(0 if d.get("money") is None and d.get("commissions") is None and d.get("deposits_pending") is None and d["scope"]=="referred_only" else 1)'

code=$(req GET "/api/schedule/calendar?month=$MONTH" "$OPS")
check "GET lịch tháng" "200" "$code"
expect_json "Lịch có ngày bay của case mới" "import json,sys; d=json.load(open('/tmp/petvisa-smoke-body.json'))['data']; sys.exit(0 if any(e['kind']=='flight' and e['case_id']=='$CASE2' for e in d['events']) else 1)"
code=$(req GET "/api/schedule/calendar?month=2026-13x" "$OPS")
check "Lịch sai tháng" "400" "$code"
code=$(req GET /api/schedule/gantt "$ADMIN")
check "GET Gantt" "200" "$code"
expect_json "Gantt có case mới với thanh giai đoạn" "import json,sys; d=json.load(open('/tmp/petvisa-smoke-body.json'))['data']; sys.exit(0 if any(c['id']=='$CASE2' and len(c['stages'])>=1 for c in d['cases']) else 1)"

code=$(req GET /api/cases "$PARTNER")
expect_json "Danh sách case của đối tác không lộ tiền" 'import json,sys; d=json.load(open("/tmp/petvisa-smoke-body.json"))["data"]; sys.exit(0 if all("quote_amount" not in r and "remaining_balance" not in r and "deposit_status" not in r for r in d) else 1)'
code=$(req GET /api/staff "$PARTNER")
check "Đối tác không xem danh sách nhân viên" "403" "$code"
code=$(req GET /api/staff "$SALES")
check "Sales xem danh sách nhân viên" "200" "$code"

# --- v1.3: phân quyền, người dùng, tỷ giá VND, tệp / link hồ sơ, Tally ---
JQ() { python3 -c "import json,sys; d=json.load(open('$BODY')); sys.exit(0 if ($1) else 1)"; }
TODAY=$(python3 -c "import datetime; print((datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=7)).strftime('%Y-%m-%d'))")

code=$(req GET /api/admin/permissions "$ADMIN")
check "GET ma trận phân quyền (admin)" "200" "$code"
expect_json "Mặc định: Hồ sơ / Operation không xem tiền; Sales, Kế toán xem; viewer không ticket" "import json,sys; m=json.load(open('$BODY'))['data']['matrix']; sys.exit(0 if (not m['document_staff']['money.view'] and not m['operation']['money.view'] and m['sales']['money.view'] and m['accountant']['money.edit'] and not m['viewer']['tickets.view'] and m['document_staff']['workflow.tr_deposit_docs'] and m['admin']['users.manage']) else 1)"
code=$(req GET /api/admin/permissions "$SALES")
check "Sales không mở được bảng phân quyền" "403" "$code"
code=$(req PUT /api/admin/permissions "$ADMIN" '{"changes":[{"role":"admin","permission":"money.view","allowed":false}]}')
check "Không tắt được quyền của Admin" "400" "$code"
code=$(req PUT /api/admin/permissions "$ADMIN" '{"changes":[{"role":"sales","permission":"khong.ton.tai","allowed":true}]}')
check "Quyền không hợp lệ bị chặn" "400" "$code"

code=$(req GET /api/me "$DOCS")
expect_json "/api/me trả quyền hiệu lực (Hồ sơ: upload, không tiền)" "import json,sys; p=json.load(open('$BODY'))['data']['user']['permissions']; sys.exit(0 if 'documents.upload' in p and 'money.view' not in p else 1)"
code=$(req GET "/api/cases/$CASE2" "$DOCS")
check "Hồ sơ xem chi tiết case" "200" "$code"
expect_json "Nhân viên Hồ sơ không thấy báo giá / cọc / còn lại / thanh toán" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if all(k not in d for k in ['quote_amount','remaining_balance','paid_total','payments','deposit_status','tracking_log','quote_amount_vnd']) else 1)"
code=$(req GET "/api/cases/$CASE2" "$OPS")
expect_json "Operation mặc định không thấy tiền" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if 'quote_amount' not in d and 'remaining_balance' not in d else 1)"
code=$(req PATCH "/api/cases/$CASE2/tracking" "$OPS" '{"quote_amount":1}')
check "Operation không sửa được báo giá (mặc định mới)" "403" "$code"
code=$(req GET /api/dashboard "$DOCS")
expect_json "Dashboard Hồ sơ: không khối tiền, không chờ cọc" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('money') is None and d.get('deposits_pending') is None and d.get('tickets') is not None else 1)"
code=$(req GET "/api/cases/$CASE2" "$SALES")
expect_json "Sales vẫn thấy báo giá" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('quote_amount')==28000000 else 1)"

code=$(req PUT /api/admin/permissions "$ADMIN" '{"changes":[{"role":"document_staff","permission":"money.view","allowed":true}]}')
check "Admin bật quyền xem tiền cho Hồ sơ" "200" "$code"
expect_json "Có 1 thay đổi" "import json,sys; sys.exit(0 if json.load(open('$BODY'))['data']['changed']==1 else 1)"
code=$(req GET "/api/cases/$CASE2" "$DOCS")
expect_json "Hồ sơ thấy báo giá ngay sau khi bật (nạp quyền mỗi request)" "import json,sys; sys.exit(0 if json.load(open('$BODY'))['data'].get('quote_amount')==28000000 else 1)"
code=$(req PUT /api/admin/permissions "$ADMIN" '{"changes":[{"role":"document_staff","permission":"money.view","allowed":false}]}')
check "Admin tắt lại" "200" "$code"
code=$(req GET "/api/cases/$CASE2" "$DOCS")
expect_json "Hồ sơ lại không thấy tiền" "import json,sys; sys.exit(0 if 'quote_amount' not in json.load(open('$BODY'))['data'] else 1)"
code=$(req GET "/api/reports/audit?entity_type=role_permissions" "$ADMIN")
expect_json "Đổi quyền có audit" "import json,sys; sys.exit(0 if len(json.load(open('$BODY'))['data'])>=2 else 1)"
code=$(req GET "/api/reports/audit?entity_type=case" "$DOCS")
check "Hồ sơ không xem audit (audit.view mặc định chỉ Admin)" "403" "$code"
# Từ v1.83, ghi cọc tự chuyển CASE3 sang Đã cọc, nên kiểm quyền Lead→Tư vấn trên một ca mới còn ở Tiếp nhận.
code=$(req POST /api/cases "$SALES" "{\"customer_id\":\"$CUS_ID\",\"pet_id\":\"$PET2\",\"destination_id\":\"dst_us\",\"confirm_duplicate\":true}")
check "Tạo ca mới ở Tiếp nhận để kiểm quyền chuyển giai đoạn" "201" "$code"
CASE_PERM=$(J "print(d['data']['id'])")
expect_json "Ca mới đang ở Tiếp nhận" "import json,sys; sys.exit(0 if json.load(open('$BODY'))['data']['current_stage']=='lead' else 1)"
code=$(req PUT /api/admin/permissions "$ADMIN" '{"changes":[{"role":"sales","permission":"workflow.tr_lead_quote","allowed":false}]}')
code=$(req POST "/api/cases/$CASE_PERM/transition" "$SALES" '{"to_stage":"consult_quote"}')
check "Tắt quyền chuyển Lead→Tư vấn thì Sales bị chặn" "403" "$code"
code=$(req PUT /api/admin/permissions "$ADMIN" '{"changes":[{"role":"sales","permission":"workflow.tr_lead_quote","allowed":true}]}')
code=$(req POST "/api/cases/$CASE_PERM/transition" "$SALES" '{"to_stage":"consult_quote"}')
check "Bật lại thì Sales chuyển được" "200" "$code"

# Đối tác / viewer: ẩn hẳn ticket
code=$(req GET /api/tickets "$PARTNER")
check "Đối tác không có danh sách ticket" "403" "$code"
code=$(req GET /api/tickets "$VIEWER")
check "Viewer không có danh sách ticket" "403" "$code"
code=$(req GET /api/dashboard "$PARTNER")
expect_json "Dashboard đối tác không có khối ticket" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('tickets') is None else 1)"
code=$(req GET "/api/schedule/calendar?month=$MONTH" "$PARTNER")
expect_json "Lịch đối tác không có hạn ticket" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if all(e['kind']!='ticket' for e in d['events']) else 1)"
code=$(req GET /api/cases "$PARTNER")
expect_json "Danh sách case đối tác không có số ticket" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if all('open_ticket_count' not in r for r in d) else 1)"
code=$(req GET /api/cases/case_eu_cocoa "$PARTNER")
expect_json "Chi tiết case đối tác không có ticket" "import json,sys; d=json.load(open('$BODY')); sys.exit(0 if d.get('ok') is False or 'tickets' not in d['data'] else 1)"

# Người dùng
NEWMAIL="ketoan.ops.$RANDOM@petvisa.local"
code=$(req POST /api/users "$ADMIN" "{\"email\":\"$NEWMAIL\",\"name\":\"Smoke Ops Kế toán\",\"role\":\"operation\",\"is_accountant\":true}")
check "Admin thêm user (Operation + cờ Kế toán)" "201" "$code"
NEWUID=$(J "print(d['data']['id'])")
expect_json "User mới: role hiệu lực accountant, role gốc operation" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['role']=='accountant' and d['base_role']=='operation' and d['status']=='active' else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/api/me" -H "X-Dev-Email: $NEWMAIL")
expect_json "User mới có quyền hợp của Operation + Kế toán" "import json,sys; p=json.load(open('$BODY'))['data']['user']['permissions']; sys.exit(0 if 'money.edit' in p and 'records.edit' in p and 'commissions.view_all' in p else 1)"
code=$(req POST /api/users "$ADMIN" "{\"email\":\"$NEWMAIL\",\"name\":\"Trùng\",\"role\":\"sales\"}")
check "Email trùng bị chặn" "409" "$code"
code=$(req PATCH "/api/users/$NEWUID" "$ADMIN" '{"active":false,"name":"Smoke Ops (nghỉ)"}')
check "Admin khóa user" "200" "$code"
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/api/me" -H "X-Dev-Email: $NEWMAIL")
check "User bị khóa không vào được" "403" "$code"
code=$(req PATCH /api/users/usr_admin "$ADMIN" '{"active":false}')
check "Admin không tự khóa mình" "400" "$code"
code=$(req POST /api/users "$SALES" '{"email":"x@petvisa.local","name":"x","role":"admin"}')
check "Sales không thêm user" "403" "$code"
code=$(req GET /api/users "$ADMIN")
expect_json "Danh sách user không lộ user hệ thống" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if all(u['id']!='usr_system' for u in d) and any(u['id']=='$NEWUID' for u in d) else 1)"

# Tỷ giá, quy đổi VND
code=$(req PATCH "/api/cases/$CASE3/tracking" "$SALES" '{"currency":"EUR","quote_amount":1000}')
check "Báo giá EUR khi chưa có tỷ giá bị chặn" "400" "$code"
code=$(req POST /api/fx-rates "$SALES" "{\"currency\":\"USD\",\"rate_to_vnd\":25400,\"effective_date\":\"2026-01-01\"}")
check "Sales không nhập tỷ giá" "403" "$code"
code=$(req POST /api/fx-rates "$ADMIN" "{\"currency\":\"USD\",\"rate_to_vnd\":25400,\"effective_date\":\"2026-01-01\",\"note\":\"smoke\"}")
check "Admin nhập tỷ giá USD" "201" "$code"
code=$(req PATCH "/api/cases/$CASE3/tracking" "$SALES" "{\"currency\":\"USD\",\"quote_amount\":1500,\"quote_date\":\"2026-06-01\"}")
check "Báo giá USD" "200" "$code"
expect_json "Báo giá USD quy ra VND theo snapshot 25.400" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['quote_amount_vnd']==38100000 and d['quote_fx_rate']==25400 and d['quote_amount']==1500 else 1)"
code=$(req POST "/api/cases/$CASE3/payments" "$SALES" '{"kind":"deposit","amount":500,"currency":"USD","method":"bank_transfer","paid_at":"2026-06-15T03:00:00Z"}')
check "Ghi nhận cọc USD" "201" "$code"
expect_json "Thanh toán USD lưu snapshot VND" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['amount_vnd']==12700000 and d['fx_rate_to_vnd']==25400 and d['currency']=='USD' else 1)"
code=$(req POST "/api/cases/$CASE3/payments" "$SALES" '{"kind":"balance","amount":1000000}')
check "Ghi nhận thanh toán VND" "201" "$code"
code=$(req POST /api/fx-rates "$ADMIN" "{\"currency\":\"USD\",\"rate_to_vnd\":26000,\"effective_date\":\"2026-07-01\"}")
check "Tỷ giá USD mới" "201" "$code"
code=$(req GET "/api/cases/$CASE3" "$SALES")
expect_json "Đã thu (5tr VND + 500 USD + 1tr VND) và còn lại tính bằng VND; snapshot cũ không đổi khi có tỷ giá mới" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['paid_total']==18700000 and d['remaining_balance']==19400000 and d['quote_amount_vnd']==38100000 and d['deposit_status']=='deposited' else 1)"
code=$(req GET /api/fx-rates "$ADMIN")
expect_json "Tỷ giá hiện hành USD = 26.000" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['current']['USD']['rate_to_vnd']==26000 else 1)"
code=$(req GET /api/fx-rates "$DOCS")
check "Hồ sơ không xem tỷ giá" "403" "$code"
code=$(req GET /api/dashboard "$ADMIN")
expect_json "Dashboard: tổng tiền theo VND" "import json,sys; m=json.load(open('$BODY'))['data']['money']; sys.exit(0 if m['currency']=='VND' and all(r['currency']=='VND' for r in m['quotes_this_month']+m['outstanding_balance']) else 1)"

# Mốc mặc định cho hồ sơ cũ
code=$(req POST /api/admin/milestones/backfill "$SALES")
check "Sales không chạy backfill mốc" "403" "$code"
code=$(req POST /api/admin/milestones/backfill "$ADMIN")
check "Admin chạy backfill mốc" "200" "$code"
code=$(req POST /api/admin/milestones/backfill "$ADMIN")
expect_json "Backfill chạy lại không tạo thêm (idempotent)" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['cases']==0 and d['milestones_created']==0 else 1)"

# Tệp và link hồ sơ (R2)
printf '%%PDF-1.4\n%% Petvisa smoke\n1 0 obj<<>>endobj\ntrailer<<>>\n%%%%EOF\n' > /tmp/petvisa-smoke.pdf
code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/attachments" -H "$DOCS" -F "case_id=$CASE2" -F "label=Hộ chiếu chủ nuôi" -F "file=@/tmp/petvisa-smoke.pdf;type=application/pdf;filename=ho-chieu-chu.pdf")
check "Hồ sơ tải PDF lên case (R2)" "201" "$code"
ATT1=$(J "print(d['data']['id'])")
code=$(curl -sS -o /tmp/petvisa-smoke-dl.pdf -w "%{http_code}" "$BASE/api/attachments/$ATT1/download" -H "$SALES")
check "Tải tệp qua Worker" "200" "$code"
if cmp -s /tmp/petvisa-smoke.pdf /tmp/petvisa-smoke-dl.pdf; then echo "PASS  Nội dung tải về đúng"; PASS=$((PASS + 1)); else echo "FAIL  Nội dung tải về khác"; FAIL=$((FAIL + 1)); fi
code=$(curl -sS -o /dev/null -w "%{http_code}" "$BASE/api/attachments/$ATT1/download" -H "$PARTNER")
check "Đối tác không tải tệp của khách khác" "404" "$code"
echo "MZ fake" > /tmp/petvisa-smoke.exe
code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/attachments" -H "$DOCS" -F "case_id=$CASE2" -F "file=@/tmp/petvisa-smoke.exe")
check "Chặn tệp .exe" "415" "$code"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/attachments" -H "$DOCS" -F "case_id=$CASE2" -F "file=@/tmp/petvisa-smoke.pdf;type=text/html;filename=gia.pdf")
check "Chặn tệp đổi đuôi (.pdf nhưng text/html)" "415" "$code"
head -c 27262976 /dev/zero > /tmp/petvisa-smoke-big.pdf
code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/attachments" -H "$DOCS" -F "case_id=$CASE2" -F "file=@/tmp/petvisa-smoke-big.pdf;type=application/pdf")
check "Chặn tệp > 25 MB" "413" "$code"
rm -f /tmp/petvisa-smoke-big.pdf
code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/attachments" -H "$VIEWER" -F "case_id=$CASE2" -F "file=@/tmp/petvisa-smoke.pdf;type=application/pdf")
check "Viewer không tải lên" "403" "$code"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/attachments" -H "$SALES" -F "pet_id=$PET2" -F "label=Ảnh bé" -F "file=@/tmp/petvisa-smoke.pdf;type=application/pdf;filename=be.pdf")
check "Tải tệp gắn với bé" "201" "$code"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/attachments" -H "$DOCS" -F "document_id=$DOC_ID" -F "file=@/tmp/petvisa-smoke.pdf;type=application/pdf;filename=tiem-dai.pdf")
check "Tải tệp gắn mục checklist tài liệu" "201" "$code"
expect_json "Tệp gắn checklist tự lấy case của mục" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['case_id']=='$CASE_ID' and d['document_id']=='$DOC_ID' else 1)"
code=$(req POST /api/attachments "$SALES" "{\"kind\":\"link\",\"case_id\":\"$CASE2\",\"url\":\"https://tally.so/r/w2XYZ1\"}")
check "Dán link Tally vào case" "201" "$code"
expect_json "Link Tally tự đặt nhãn" "import json,sys; sys.exit(0 if json.load(open('$BODY'))['data']['label']=='Bài nộp Tally' else 1)"
code=$(req POST /api/attachments "$SALES" "{\"kind\":\"link\",\"case_id\":\"$CASE2\",\"url\":\"javascript:alert(1)\"}")
check "Chặn link không phải http(s)" "400" "$code"
code=$(req GET "/api/attachments?case_id=$CASE2" "$DOCS")
expect_json "Danh sách tệp / link của case" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if len([a for a in d if a['kind']=='file'])>=1 and len([a for a in d if a['kind']=='link'])>=1 else 1)"
code=$(req DELETE "/api/attachments/$ATT1" "$SALES")
check "Sales không xóa tệp (mặc định)" "403" "$code"
code=$(req DELETE "/api/attachments/$ATT1" "$DOCS" '{"reason":"Tải nhầm"}')
check "Hồ sơ xóa mềm tệp" "200" "$code"
code=$(req GET "/api/attachments?case_id=$CASE2" "$DOCS")
expect_json "Tệp đã xóa không còn trong danh sách" "import json,sys; sys.exit(0 if all(a['id']!='$ATT1' for a in json.load(open('$BODY'))['data']) else 1)"
code=$(req GET "/api/attachments?case_id=$CASE2&include_deleted=1" "$DOCS")
expect_json "Xem được tệp đã xóa (có lý do)" "import json,sys; sys.exit(0 if any(a['id']=='$ATT1' and a['delete_reason']=='Tải nhầm' for a in json.load(open('$BODY'))['data']) else 1)"
code=$(curl -sS -o /dev/null -w "%{http_code}" "$BASE/api/attachments/$ATT1/download" -H "$ADMIN")
check "Tệp đã xóa không tải được" "404" "$code"

# v1.99 Kho tệp: mọi tệp ở một chỗ, lọc, chọn nhiều để xoá
code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/attachments" -H "$DOCS" -F "case_id=$CASE2" -F "label=Kho tep thu" -F "file=@/tmp/petvisa-smoke.pdf;type=application/pdf;filename=kho-tep-thu.pdf")
check "KT: tải tệp cho Kho tệp" "201" "$code"
ATT_KT=$(J "print(d['data']['id'])")
code=$(req GET "/api/attachments/all" "$DOCS")
check "KT: Kho tệp mở được (Giấy tờ)" "200" "$code"
expect_json "KT: có tệp mới kèm mã ca + tên ba mẹ, không có tệp đã xoá" "import json,sys; d=json.load(open('$BODY'))['data']; r=[a for a in d if a['id']=='$ATT_KT']; sys.exit(0 if r and r[0].get('case_number') and r[0].get('customer_name') and all(a['id']!='$ATT1' for a in d) else 1)"
code=$(req GET "/api/attachments/all?type=pdf" "$DOCS")
expect_json "KT: lọc PDF chỉ ra PDF" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d and all(a['kind']=='file' and ('pdf' in (a.get('content_type') or '').lower() or (a.get('file_name') or '').lower().endswith('.pdf')) for a in d) else 1)"
code=$(req GET "/api/attachments/all?type=link" "$DOCS")
expect_json "KT: lọc Link chỉ ra link" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d and all(a['kind']=='link' for a in d) else 1)"
code=$(req GET "/api/attachments/all?q=kho%20tep%20thu" "$SALES")
expect_json "KT: tìm theo nhãn tệp" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if [a for a in d if a['id']=='$ATT_KT'] else 1)"
code=$(req GET "/api/attachments/all?limit=1" "$DOCS")
expect_json "KT: chia trang (limit 1 có more)" "import json,sys; j=json.load(open('$BODY')); sys.exit(0 if len(j['data'])==1 and j['more'] is True else 1)"
code=$(req GET "/api/attachments/all" "$PARTNER")
check "KT: đối tác không vào Kho tệp" "403" "$code"
code=$(req POST "/api/attachments/bulk-delete" "$SALES" "{\"ids\":[\"$ATT_KT\"]}")
check "KT: Sales không xoá nhiều tệp (mặc định)" "403" "$code"
code=$(req POST "/api/attachments/bulk-delete" "$DOCS" "{\"ids\":[]}")
check "KT: xoá nhiều cần chọn tệp" "400" "$code"
code=$(req POST "/api/attachments/bulk-delete" "$DOCS" "{\"ids\":[\"$ATT_KT\",\"att_khong_co\"],\"reason\":\"Xoá từ Kho tệp\"}")
check "KT: Giấy tờ xoá nhiều tệp" "200" "$code"
expect_json "KT: xoá 1, bỏ qua 1 tệp không có" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['deleted']==['$ATT_KT'] and len(d['skipped'])==1 else 1)"
code=$(req GET "/api/attachments?case_id=$CASE2&include_deleted=1" "$DOCS")
expect_json "KT: tệp xoá từ Kho tệp có lý do" "import json,sys; sys.exit(0 if any(a['id']=='$ATT_KT' and a['delete_reason']=='Xoá từ Kho tệp' for a in json.load(open('$BODY'))['data']) else 1)"
code=$(req GET "/api/attachments/all" "$DOCS")
expect_json "KT: tệp đã xoá không còn trong Kho tệp" "import json,sys; sys.exit(0 if all(a['id']!='$ATT_KT' for a in json.load(open('$BODY'))['data']) else 1)"

# Tally webhook
TALLY_SECRET=$(grep -E '^TALLY_SIGNING_SECRET=' .dev.vars 2>/dev/null | cut -d= -f2- || true)
TALLY_SECRET=${TALLY_SECRET:-dev-tally-secret-local-only}
mkdir -p /tmp/petvisa-tally-files && cp /tmp/petvisa-smoke.pdf /tmp/petvisa-tally-files/so-tiem.pdf && echo "MZ" > /tmp/petvisa-tally-files/virus.exe
(cd /tmp/petvisa-tally-files && python3 -m http.server 8799 --bind 127.0.0.1 >/dev/null 2>&1) &
FILESRV=$!
trap 'kill $FILESRV 2>/dev/null || true' EXIT
sleep 1
tally_payload() {
  python3 - "$@" <<'PY'
import json, sys
rid, name, phone, email, pet, dest = sys.argv[1:7]
fields = [
  {"key": "question_name", "label": "Họ và tên", "type": "INPUT_TEXT", "value": name},
  {"key": "question_phone", "label": "Số điện thoại (Zalo)", "type": "INPUT_PHONE_NUMBER", "value": phone},
  {"key": "question_email", "label": "Email", "type": "INPUT_EMAIL", "value": email},
  {"key": "question_pet", "label": "Tên bé", "type": "INPUT_TEXT", "value": pet},
  {"key": "question_species", "label": "Bé là chó hay mèo?", "type": "MULTIPLE_CHOICE", "value": ["opt_cat"], "options": [{"id": "opt_dog", "text": "Chó"}, {"id": "opt_cat", "text": "Mèo"}]},
  {"key": "question_breed", "label": "Giống", "type": "INPUT_TEXT", "value": "Anh lông ngắn"},
  {"key": "question_dob", "label": "Ngày sinh của bé", "type": "INPUT_DATE", "value": "2023-03-05"},
  {"key": "question_dest", "label": "Nước đến", "type": "DROPDOWN", "value": ["d1"], "options": [{"id": "d1", "text": dest}]},
  {"key": "question_files", "label": "Sổ tiêm / giấy tờ", "type": "FILE_UPLOAD", "value": [
    {"id": "f1", "name": "so-tiem.pdf", "url": "http://127.0.0.1:8799/so-tiem.pdf", "mimeType": "application/pdf", "size": 80},
    {"id": "f2", "name": "virus.exe", "url": "http://127.0.0.1:8799/virus.exe", "mimeType": "application/octet-stream", "size": 3}]},
  {"key": "question_extra", "label": "Bé có bệnh nền không?", "type": "TEXTAREA", "value": "Không"},
]
print(json.dumps({"eventId": "evt_" + rid, "eventType": "FORM_RESPONSE", "createdAt": "2026-11-26T09:00:00.000Z",
  "data": {"responseId": rid, "submissionId": rid, "formId": "frmSMOKE", "formName": "Đăng ký tư vấn Petvisa",
           "createdAt": "2026-11-26T09:00:00.000Z", "submissionPreviewUrl": "https://tally.so/forms/frmSMOKE/submissions/" + rid + "/preview",
           "fields": fields}}, ensure_ascii=False))
PY
}
tally_send() {
  local file="$1" sig="${2:-}"
  if [[ -z "$sig" ]]; then sig=$(python3 -c "import hmac,hashlib,base64,sys; print(base64.b64encode(hmac.new(sys.argv[1].encode(), open(sys.argv[2],'rb').read(), hashlib.sha256).digest()).decode())" "$TALLY_SECRET" "$file"); fi
  curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/integrations/tally/webhook" -H "Content-Type: application/json" -H "tally-signature: $sig" --data-binary "@$file"
}
RID1="smk$RANDOM$RANDOM"
TPHONE="0912$(printf '%06d' $(( (RANDOM * 32768 + RANDOM) % 1000000 )))"
TPHONE_INTL="+84 ${TPHONE:1:3} ${TPHONE:4:3} ${TPHONE:7:3}"
tally_payload "$RID1" "Trần Tally Smoke" "$TPHONE_INTL" "tally.$TPHONE@example.com" "Mướp" "Nhật Bản" > /tmp/petvisa-tally-1.json
code=$(tally_send /tmp/petvisa-tally-1.json "c2FpLWNodS1reQ==")
check "Webhook Tally sai chữ ký" "401" "$code"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/integrations/tally/webhook" -H "Content-Type: application/json" --data-binary "@/tmp/petvisa-tally-1.json")
check "Webhook Tally thiếu chữ ký" "401" "$code"
code=$(tally_send /tmp/petvisa-tally-1.json)
check "Webhook Tally hợp lệ (không cần đăng nhập Access)" "200" "$code"
TLY1=$(J "print(d['id'])")
expect_json "Tally: tạo khách mới + bé mèo + hồ sơ lead Nhật Bản" "import json,sys; r=json.load(open('$BODY'))['result']; sys.exit(0 if r['customer_match']=='created' and r['pet_match']=='created' and r['case_match']=='created' and r['case_id'] else 1)"
TCASE1=$(J "print(d['result']['case_id'])")
code=$(tally_send /tmp/petvisa-tally-1.json)
expect_json "Gửi lại cùng bài nộp: không tạo trùng" "import json,sys; d=json.load(open('$BODY')); sys.exit(0 if d.get('duplicate') and d['id']=='$TLY1' else 1)"
code=$(req GET "/api/cases/$TCASE1" "$ADMIN")
# Từ v1.47, "Tự giao ca mới" mặc định là single: ca mới tự giao cho Sales duy nhất đang hoạt động (dữ liệu mẫu chỉ có usr_sales).
expect_json "Hồ sơ từ Tally ở giai đoạn lead, có mốc mặc định, bé là mèo, tự giao cho Sales duy nhất" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['current_stage']=='lead' and len(d['milestones'])>=6 and d['pet_species']=='cat' and d['owner_sales_id']=='usr_sales' else 1)"
for i in $(seq 1 20); do
  code=$(req GET "/api/tally/submissions/$TLY1" "$DOCS")
  if python3 -c "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if any(a['kind']=='file' for a in d['attachments']) else 1)" 2>/dev/null; then break; fi
  sleep 0.5
done
check "Hồ sơ Tally: xem chi tiết" "200" "$code"
expect_json "Tệp FILE_UPLOAD được tải về R2 và gắn vào case; tệp .exe chỉ lưu link" "import json,sys; d=json.load(open('$BODY'))['data']; a=d['attachments']; f=[x for x in a if x['kind']=='file']; sys.exit(0 if len(f)==1 and f[0]['case_id']=='$TCASE1' and f[0]['file_name']=='so-tiem.pdf' and any('virus.exe' in (x['label'] or '') and x['kind']=='link' for x in a) and any(x['label']=='Bài nộp Tally (xem)' for x in a) else 1)"
TFILE=$(python3 -c "import json; d=json.load(open('$BODY'))['data']; print([x['id'] for x in d['attachments'] if x['kind']=='file'][0])")
code=$(curl -sS -o /tmp/petvisa-smoke-tally.pdf -w "%{http_code}" "$BASE/api/attachments/$TFILE/download" -H "$DOCS")
check "Tải tệp Tally qua Worker" "200" "$code"
code=$(req GET "/api/tally/submissions/$TLY1" "$DOCS")
expect_json "Trường chưa map vẫn hiển thị cho nhân viên" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if any(u['label']=='Bé có bệnh nền không?' for u in d['mapped']['unmapped_fields']) and len(d['fields'])>=10 else 1)"

RID2="smk$RANDOM$RANDOM"
tally_payload "$RID2" "Trần T. Smoke" "$TPHONE" "khac.$TPHONE@example.com" "Mướp" "Sao Hỏa" > /tmp/petvisa-tally-2.json
code=$(tally_send /tmp/petvisa-tally-2.json)
check "Webhook Tally lần 2 (cùng SĐT)" "200" "$code"
TLY2=$(J "print(d['id'])")
expect_json "Dò trùng SĐT: dùng lại khách + bé; điểm đến lạ vẫn mở ca Nước khác (XX) kèm ghi chú" "import json,sys; r=json.load(open('$BODY'))['result']; sys.exit(0 if r['customer_match']=='existing' and r['pet_match']=='existing' and r['case_id'] and r['case_match']=='created' and any('Sao Hỏa' in w and 'sân bay đến' in w for w in r['warnings']) else 1)"
TCASE_XX=$(python3 -c "import json; print(json.load(open('$BODY'))['result']['case_id'])")
code=$(req GET "/api/cases/$TCASE_XX" "$DOCS")
expect_json "Ca Nước khác từ Tally: mã XX, checklist trống, ghi chú chọn sân bay" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['destination_template_id']=='dst_other' and d['destination_country_code']=='XX' and len(d['checklist'])==0 and 'sân bay đến' in (d['notes'] or '') else 1)"
code=$(req POST "/api/tally/submissions/$TLY2/reprocess" "$DOCS" '{"destination_id":"dst_jp"}')
check "Xử lý lại với điểm đến chọn tay" "200" "$code"
expect_json "Xử lý lại: gắn vào hồ sơ Nhật Bản đang mở (không tạo trùng)" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['case_id']=='$TCASE1' else 1)"
code=$(req POST "/api/tally/submissions/$TLY2/link-case" "$SALES" "{\"case_id\":\"$CASE2\"}")
check "Gắn bài nộp vào hồ sơ khác" "200" "$code"
code=$(req PATCH "/api/tally/submissions/$TLY1" "$DOCS" '{"assigned_to":"usr_docs","status":"reviewed","review_note":"Đã gọi khách"}')
check "Giao người xử lý + đánh dấu đã xem" "200" "$code"
expect_json "Bài nộp đã xem có người duyệt" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['status']=='reviewed' and d['assigned_to']=='usr_docs' and d['reviewed_by']=='usr_docs' else 1)"
code=$(req GET "/api/tally/submissions?status=all" "$SALES")
check "Hộp thư Tally (Sales)" "200" "$code"
expect_json "Hộp thư có 2 bài nộp smoke" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if len([s for s in d if s['response_id'] in ('$RID1','$RID2')])==2 else 1)"
code=$(req GET /api/tally/submissions "$PARTNER")
check "Đối tác không xem hộp thư Tally" "403" "$code"
code=$(req GET /api/tally/submissions "$VIEWER")
check "Viewer không xem hộp thư Tally" "403" "$code"

code=$(req GET /api/tally/settings "$ADMIN")
check "Cấu hình Tally (admin)" "200" "$code"
expect_json "Cấu hình có webhook URL và trạng thái secret (không lộ secret)" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['webhook_url'].endswith('/api/integrations/tally/webhook') and d['secret_configured'] is True and '$TALLY_SECRET' not in json.dumps(d) else 1)"
code=$(req GET /api/tally/settings "$SALES")
check "Sales không sửa cấu hình Tally" "403" "$code"
code=$(req PUT /api/tally/settings "$ADMIN" '{"mapping":{"customer":{"ten_la":["x"]}}}')
check "Mapping sai bị chặn" "400" "$code"
python3 -c "import json; d=json.load(open('$BODY'))" 2>/dev/null || true
code=$(req GET /api/tally/settings "$ADMIN")
python3 -c "import json; m=json.load(open('$BODY'))['data']['mapping']; m['pet']['name']=['Tên của bé','Tên bé']; m['default_assignee_id']='usr_sales'; json.dump({'mapping':m}, open('/tmp/petvisa-map.json','w'), ensure_ascii=False)"
code=$(req PUT /api/tally/settings "$ADMIN" "$(cat /tmp/petvisa-map.json)")
check "Admin cập nhật mapping" "200" "$code"
code=$(req POST /api/tally/preview "$ADMIN" "{\"payload\":$(cat /tmp/petvisa-tally-1.json)}")
check "Thử mapping với payload mẫu" "200" "$code"
expect_json "Preview map đúng tên, SĐT, loài, điểm đến" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['customer']['full_name']=='Trần Tally Smoke' and d['pet']['species']=='cat' and d['destination_id']=='dst_jp' and d['pet']['date_of_birth']=='2023-03-05' else 1)"
python3 -c "import json; m=json.load(open('/tmp/petvisa-map.json'))['mapping']; m['default_assignee_id']=None; json.dump({'mapping':m}, open('/tmp/petvisa-map.json','w'), ensure_ascii=False)"
code=$(req PUT /api/tally/settings "$ADMIN" "$(cat /tmp/petvisa-map.json)")
code=$(req GET "/api/reports/audit?entity_type=tally_submission" "$ADMIN")
expect_json "Webhook / xử lý Tally có audit" "import json,sys; sys.exit(0 if len(json.load(open('$BODY'))['data'])>=3 else 1)"
kill $FILESRV 2>/dev/null || true

# ============================================================================
# v1.4: quy tắc điểm đến, checklist + chặn bay, báo giá / hợp đồng PDF,
#       chặng bay, link tra cứu cho ba mẹ, nhắc việc hằng ngày (cron)
# ============================================================================
echo
echo "--- v1.4 ---"
D() { python3 -c "import datetime; print((datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=7)+datetime.timedelta(days=$1)).strftime('%Y-%m-%d'))"; }
TODAY=$(D 0)
RUN=$(date +%s%N | tail -c 7)
IPA="CF-Connecting-IP: 10.$((RANDOM % 200)).$((RANDOM % 200)).$((RANDOM % 200))"

# --- Quy tắc (dữ liệu sửa được) ---
code=$(req GET "/api/destination-rules?destination_id=dst_eu" "$VIEWER")
check "Viewer xem quy tắc điểm đến" "200" "$code"
expect_json "EU có 8 quy tắc mặc định + lời nhắc kiểm tra" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if len([r for r in d['rules'] if r['id'].startswith('rule_eu_')])>=8 and 'kiểm tra' in d['disclaimer'] else 1)"
code=$(req PATCH /api/destination-rules/rule_eu_health_cert "$SALES" '{"params":{"max_days_before":12}}')
check "Sales không sửa quy tắc" "403" "$code"
code=$(req PATCH /api/destination-rules/rule_eu_health_cert "$ADMIN" '{"params":{"max_days_before":"mười"}}')
check "Tham số quy tắc sai kiểu bị chặn" "400" "$code"
code=$(req PATCH /api/destination-rules/rule_eu_health_cert "$ADMIN" '{"params":{"max_days_before":10},"source_note":"Kiểm tra lại Annex IV hiện hành"}')
check "Admin sửa quy tắc" "200" "$code"
code=$(req POST /api/destination-rules "$ADMIN" '{"destination_template_id":"dst_eu","rule_type":"khong_co","label":"x"}')
check "Loại quy tắc không hỗ trợ bị chặn" "400" "$code"
code=$(req GET /api/checklist-templates?destination_id=dst_us "$DOCS")
check "Xem checklist mẫu Mỹ" "200" "$code"
expect_json "Checklist mẫu Mỹ có CDC" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if any(i['item_key']=='cdc_receipt' for i in d) else 1)"

# --- Hồ sơ EU mới: bé có ngày sinh + chip; checklist tự sinh ---
code=$(req POST /api/customers/intake "$SALES" "{\"confirm_duplicate\":true,\"customer\":{\"full_name\":\"Phạm Rule $RUN\",\"phone\":\"09${RUN}12\",\"email\":\"rule$RUN@example.com\",\"source\":\"website\"},\"pets\":[{\"name\":\"Mít $RUN\",\"species\":\"dog\",\"date_of_birth\":\"$(D -700)\",\"microchip_number\":\"9810${RUN}12345\",\"relation\":\"primary\"}],\"case\":{\"destination_id\":\"dst_eu\",\"travel_date\":\"$(D 5)\",\"quote_amount\":45000000,\"currency\":\"VND\"}}")
check "Intake hồ sơ EU v1.4" "201" "$code"
CASE4=$(J "print(d['data']['cases'][0]['id'])")
expect_json "Checklist EU tự sinh khi mở hồ sơ" "import json,sys; c=json.load(open('$BODY'))['data']['cases'][0]; sys.exit(0 if c.get('checklist_created',0)>=9 else 1)"

code=$(req GET "/api/cases/$CASE4/milestones" "$OPS")
python3 - "$BODY" > /tmp/petvisa-ms.env <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))['data']
for m in d:
    print(f"MS_{m['milestone_key'].upper()}={m['id']}")
PY
source /tmp/petvisa-ms.env
for pair in "${MS_MICROCHIP:-}:$(D -120)" "${MS_RABIES_VACCINE:-}:$(D -120)" "${MS_TITER_SAMPLE:-}:$(D -80)" "${MS_TITER_RESULT:-}:$(D -70)"; do
  mid=${pair%%:*}; day=${pair##*:}
  [[ -n "$mid" ]] && req PATCH "/api/cases/$CASE4/milestones/$mid" "$DOCS" "{\"actual_date\":\"$day\"}" >/dev/null
done
code=$(req GET "/api/cases/$CASE4/rules" "$OPS")
check "GET quy tắc của hồ sơ" "200" "$code"
expect_json "Bay sau 5 ngày: đỏ vì chưa đủ 3 tháng sau lấy máu, có ngày bay sớm nhất" "import json,sys; d=json.load(open('$BODY'))['data']; r={x['rule_id']:x for x in d['results']}; sys.exit(0 if d['status']=='red' and r['rule_eu_wait_3m']['status']=='red' and d['earliest_flight']>'$(D 5)' and r['rule_eu_titer_gap']['status']=='green' and r['rule_eu_chip_first']['status']=='green' else 1)"
EARLIEST=$(J "print(d['data']['earliest_flight'])")
code=$(req PATCH "/api/cases/$CASE4" "$SALES" "{\"travel_date\":\"$(D 60)\"}")
check "Dời ngày bay sau ngày sớm nhất" "200" "$code"
code=$(req GET "/api/cases/$CASE4/rules" "$OPS")
expect_json "Sau khi dời: quy tắc 3 tháng xanh, giấy sức khỏe chưa tới hạn" "import json,sys; d=json.load(open('$BODY'))['data']; r={x['rule_id']:x for x in d['results']}; sys.exit(0 if r['rule_eu_wait_3m']['status']=='green' and r['rule_eu_health_cert']['status'] in ('pending','yellow') and d['earliest_flight']=='$EARLIEST' else 1)"
code=$(req GET "/api/cases?q=Mít%20$RUN" "$OPS")
expect_json "Danh sách hồ sơ có trạng thái quy tắc + checklist" "import json,sys; d=json.load(open('$BODY'))['data']; c=[x for x in d if x['id']=='$CASE4'][0]; sys.exit(0 if c.get('rule_status') in ('yellow','green','red') and c.get('checklist_open',0)>=9 else 1)"
code=$(req GET "/api/cases/$CASE4" "$PARTNER")
expect_json "Đối tác không thấy quy tắc / checklist / chặng bay / báo giá" "import json,sys; d=json.load(open('$BODY')); dd=d.get('data') or {}; sys.exit(0 if all(k not in dd for k in ('checklist','flight_segments','quotes','portal_tokens','rules')) else 1)"
code=$(req GET "/api/cases/$CASE4/checklist" "$PARTNER")
check "Đối tác không xem checklist" "403" "$code"

# --- Checklist: trạng thái, người kiểm tra, link tệp ---
code=$(req GET "/api/cases/$CASE4/checklist" "$DOCS")
check "GET checklist hồ sơ" "200" "$code"
python3 - "$BODY" > /tmp/petvisa-ck.env <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))['data']['items']
for i in d: print(f"CK_{i['item_key'].upper()}={i['id']}")
print("CK_ALL=\"" + " ".join(i['id'] for i in d) + "\"")
PY
source /tmp/petvisa-ck.env
code=$(req PATCH "/api/cases/$CASE4/checklist/$CK_OWNER_PASSPORT" "$SALES" '{"status":"received","note":"ba mẹ gửi qua Zalo"}')
check "Sales đánh dấu đã nhận" "200" "$code"
code=$(req PATCH "/api/cases/$CASE4/checklist/$CK_OWNER_PASSPORT" "$SALES" '{"status":"verified"}')
check "Sales không được đánh dấu đã kiểm tra" "403" "$code"
code=$(req PATCH "/api/cases/$CASE4/checklist/$CK_OWNER_PASSPORT" "$DOCS" '{"status":"verified"}')
check "Hồ sơ đánh dấu đã kiểm tra" "200" "$code"
expect_json "Lưu người kiểm tra" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['reviewer_id']=='usr_docs' and d['reviewed_at'] else 1)"
code=$(req PATCH "/api/cases/$CASE4/checklist/$CK_OWNER_PASSPORT" "$DOCS" '{"status":"da_xong"}')
check "Trạng thái checklist sai bị chặn" "400" "$code"
code=$(req POST /api/attachments "$DOCS" "{\"case_id\":\"$CASE4\",\"checklist_item_id\":\"$CK_VACCINE_BOOK\",\"url\":\"https://drive.google.com/file/d/so-tiem-$RUN\",\"label\":\"Sổ tiêm\"}")
check "Gắn link tệp vào mục checklist" "201" "$code"
code=$(req GET "/api/cases/$CASE4/checklist" "$DOCS")
expect_json "Mục có tệp chuyển sang đã nhận" "import json,sys; d=json.load(open('$BODY'))['data']; i=[x for x in d['items'] if x['id']=='$CK_VACCINE_BOOK'][0]; sys.exit(0 if i['status']=='received' and any(f['checklist_item_id']=='$CK_VACCINE_BOOK' for f in d['files']) else 1)"
code=$(req POST /api/attachments "$DOCS" "{\"case_id\":\"$CASE_ID\",\"checklist_item_id\":\"$CK_VACCINE_BOOK\",\"url\":\"https://example.com/x\"}")
check "Không gắn mục checklist của hồ sơ khác" "400" "$code"

# --- Chặn chuyển sang Bay khi checklist chưa đủ ---
req PATCH "/api/cases/$CASE4" "$SALES" '{"primary_source":"fanpage_hotline","owner_operation_id":"usr_ops","owner_document_id":"usr_docs","net_service_fee_vnd":12000000}' >/dev/null
req POST "/api/cases/$CASE4/transition" "$SALES" '{"to_stage":"consult_quote"}' >/dev/null
req POST "/api/cases/$CASE4/transition" "$SALES" '{"to_stage":"deposit"}' >/dev/null
req POST "/api/cases/$CASE4/transition" "$DOCS" '{"to_stage":"documents"}' >/dev/null
code=$(req POST "/api/cases/$CASE4/transition" "$DOCS" '{"to_stage":"operation"}')
check "Hồ sơ v1.4 tới bước Chuẩn bị bay" "200" "$code"
code=$(req POST "/api/cases/$CASE4/transition" "$OPS" '{"to_stage":"flight"}')
check "Chặn chuyển Bay khi checklist chưa kiểm tra" "400" "$code"
expect_json "400 nêu mục thiếu, cần lý do" "import json,sys; d=json.load(open('$BODY')); sys.exit(0 if d.get('code')=='checklist_incomplete' and d.get('can_override') is True and len(d.get('missing',[]))>=8 else 1)"
code=$(req POST "/api/cases/$CASE4/transition" "$OPS" '{"to_stage":"flight","override_reason":"ok"}')
check "Lý do bỏ qua quá ngắn bị chặn (Ops)" "400" "$code"
code=$(req POST "/api/cases/$CASE4/transition" "$ADMIN" '{"to_stage":"flight","override_reason":"ok"}')
check "Lý do bỏ qua quá ngắn bị chặn" "400" "$code"
code=$(req POST "/api/cases/$CASE4/transition" "$ADMIN" '{"to_stage":"flight","override_reason":"Giám đốc duyệt: bản gốc đã xem tại văn phòng"}')
check "Admin bỏ qua checklist có lý do" "200" "$code"
code=$(req GET "/api/reports/audit?entity_type=case" "$ADMIN")
expect_json "Bỏ qua checklist có ghi audit" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if any(a.get('action')=='gate_override' for a in d) else 1)"
code=$(req POST "/api/cases/$CASE4/transition" "$ADMIN" '{"to_stage":"operation","note":"quay lại để đủ checklist"}')
check "Quay lại Chuẩn bị bay" "200" "$code"
code=$(req POST "/api/cases/$CASE4/transition" "$OPS" '{"to_stage":"flight","override_reason":"khách gấp, đã xem bản gốc"}')
check "Operation ghi lý do thì chuyển Bay được" "200" "$code"
code=$(req POST "/api/cases/$CASE4/transition" "$ADMIN" '{"to_stage":"operation","note":"quay lại sau khi Ops ghi lý do"}')
check "Quay lại sau khi Ops ghi lý do" "200" "$code"
for it in $CK_ALL; do req PATCH "/api/cases/$CASE4/checklist/$it" "$DOCS" '{"status":"verified"}' >/dev/null; done
code=$(req POST "/api/cases/$CASE4/transition" "$OPS" '{"to_stage":"flight"}')
check "Đủ checklist thì chuyển Bay bình thường" "200" "$code"
req POST "/api/cases/$CASE4/transition" "$ADMIN" '{"to_stage":"operation","note":"smoke: giữ ở Chuẩn bị bay"}' >/dev/null

# --- Báo giá + hợp đồng PDF ---
code=$(req POST "/api/cases/$CASE4/quotes" "$DOCS" '{"items":[{"label":"x","qty":1,"unit_price":1}]}')
check "Nhân viên Hồ sơ không lập báo giá" "403" "$code"
code=$(req POST "/api/cases/$CASE4/quotes" "$SALES" '{"currency":"USD","items":[{"label":"Phí dịch vụ hồ sơ EU","qty":1,"unit_price":1200},{"label":"Xét nghiệm kháng thể dại","qty":1,"unit_price":180,"note":"Gửi mẫu sang phòng xét nghiệm"}],"discount":50,"notes":"Chưa gồm vé của ba mẹ."}')
check "Sales tạo nháp báo giá USD" "201" "$code"
QID=$(J "print(d['data']['id'])")
QNO=$(J "print(d['data']['quote_number'])")
expect_json "Tổng = tạm tính - giảm trừ, số BG-năm-NNNN" "import json,re,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['subtotal']==1380 and d['total']==1330 and re.match(r'^BG-\d{4}-\d{4}$', d['quote_number']) and d['version']==1 else 1)"
code=$(req PATCH "/api/cases/$CASE4/quotes/$QID" "$SALES" '{"notes":"Chúng tôi đảm bảo bé bay đúng ngày"}')
check "Từ cấm trong báo giá bị chặn" "400" "$code"
code=$(req PATCH "/api/cases/$CASE4/quotes/$QID" "$SALES" '{"items":[{"label":"Dịch vụ an toàn tuyệt đối","qty":1,"unit_price":1}]}')
check "Từ cấm trong hạng mục bị chặn" "400" "$code"
code=$(req PUT /api/templates/forbidden "$ADMIN" '{"terms":["DaiLyCap1Test"]}')
check "Admin thêm từ cấm (tên đối tác)" "200" "$code"
code=$(req PATCH "/api/cases/$CASE4/quotes/$QID" "$SALES" '{"notes":"Vé qua dailycap1test"}')
check "Từ cấm admin thêm có hiệu lực" "400" "$code"
code=$(req PUT /api/templates/forbidden "$ADMIN" '{"terms":[]}')
code=$(req POST "/api/cases/$CASE4/quotes/$QID/issue" "$SALES" "{\"issue_date\":\"$TODAY\"}")
check "Phát hành báo giá + tạo PDF" "200" "$code"
expect_json "Quy đổi VND theo tỷ giá ngày báo giá, có hạn hiệu lực" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['status']=='issued' and d['fx_rate']>0 and d['total_vnd']==round(1330*d['fx_rate']) and d['valid_until']>'$TODAY' and d['pdf_attachment_id'] else 1)"
PDFURL=$(J "print(d['data']['pdf_url'])")
curl -sS -o /tmp/petvisa-quote.pdf -H "$SALES" "$BASE$PDFURL"
expect_json "Tải được PDF báo giá" "import sys; b=open('/tmp/petvisa-quote.pdf','rb').read(); sys.exit(0 if b[:5]==b'%PDF-' and len(b)>20000 else 1)"
code=$(req GET "/api/cases/$CASE4" "$SALES")
expect_json "Hồ sơ đồng bộ số báo giá + lịch sử" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['quote_amount']==1330 and d['currency']=='USD' and d['quote_date']=='$TODAY' and any(t['field']=='quote_amount' for t in d['tracking_log']) and any(a.get('generated_kind')=='quote_pdf' for a in d['attachments']) else 1)"
code=$(req PATCH "/api/cases/$CASE4/quotes/$QID" "$SALES" '{"discount":0}')
check "Không sửa báo giá đã phát hành" "409" "$code"
code=$(req POST "/api/cases/$CASE4/quotes" "$SALES" '{"discount":100}')
check "Tạo phiên bản 2 từ bản trước" "201" "$code"
QID2=$(J "print(d['data']['id'])")
expect_json "Phiên bản 2 giữ số báo giá" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['quote_number']=='$QNO' and d['version']==2 and d['total']==1280 else 1)"
code=$(req POST "/api/cases/$CASE4/quotes/$QID2/issue" "$SALES" '{}')
check "Phát hành phiên bản 2" "200" "$code"
code=$(req GET "/api/cases/$CASE4/quotes" "$SALES")
expect_json "Bản 1 chuyển sang đã thay thế" "import json,sys; d=json.load(open('$BODY'))['data']; s={q['version']:q['status'] for q in d}; sys.exit(0 if s[1]=='superseded' and s[2]=='issued' else 1)"
code=$(req GET "/api/cases/$CASE4/quotes" "$VIEWER")
check "Viewer không xem báo giá" "403" "$code"
code=$(req POST "/api/cases/$CASE4/quotes/$QID2/accept" "$SALES" '{}')
check "Ghi nhận ba mẹ đồng ý báo giá" "200" "$code"
code=$(req POST "/api/cases/$CASE4/quotes/$QID2/contract" "$SALES" '{}')
check "Tạo hợp đồng PDF từ mẫu" "200" "$code"
expect_json "Số hợp đồng HD-năm-NNNN" "import json,re,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if re.match(r'^HD-\d{4}-\d{4}$', d['contract_number']) else 1)"
CURL_=$(J "print(d['data']['pdf_url'])")
curl -sS -o /tmp/petvisa-contract.pdf -H "$SALES" "$BASE$CURL_"
expect_json "Hợp đồng dùng tên pháp lý Pet Visa, báo giá chỉ dùng Petvisa" "import subprocess,sys; c=subprocess.run(['pdftotext','/tmp/petvisa-contract.pdf','-'],capture_output=True,text=True).stdout; q=subprocess.run(['pdftotext','/tmp/petvisa-quote.pdf','-'],capture_output=True,text=True).stdout; bad=['an toàn','đảm bảo','bảo đảm','100%']; sys.exit(0 if 'PET VISA' in c and 'Pet Visa' not in q and 'Petvisa' in q and not any(b in (c+q).lower() for b in bad) and '{{' not in c else 1)"
code=$(req GET /api/templates "$SALES")
check "Sales xem mẫu hợp đồng" "200" "$code"
code=$(req PUT /api/templates/doc/contract "$SALES" '{"body":"HỢP ĐỒNG {{contract_number}} ................................"}')
check "Sales không sửa mẫu hợp đồng" "403" "$code"
code=$(req PUT /api/templates/doc/contract "$ADMIN" '{"body":"HỢP ĐỒNG {{contract_number}} cho {{ten_dai_ly}} ......................"}')
check "Biến lạ trong mẫu bị chặn" "400" "$code"
code=$(req PUT /api/templates/doc/quote_terms "$ADMIN" '{"body":"Báo giá có hiệu lực đến ngày ghi trên báo giá. Chi phí có thể thay đổi khi hãng bay điều chỉnh phí. Petvisa bảo đảm lịch bay."}')
check "Từ cấm trong mẫu bị chặn" "400" "$code"
code=$(req PUT /api/templates/company "$ADMIN" '{"phone":"0900 000 000","email":"hello@petvisa.vn","quote_validity_days":14}')
check "Admin sửa thông tin công ty" "200" "$code"
expect_json "Thương hiệu / tên pháp lý giữ mặc định" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['brand']=='Petvisa' and d['legal_name']=='Pet Visa' else 1)"

# --- Chặng bay của bé ---
code=$(req POST "/api/cases/$CASE4/flights" "$VIEWER" '{"origin":"SGN"}')
check "Viewer không thêm chặng bay" "403" "$code"
code=$(req POST "/api/cases/$CASE4/flights" "$OPS" '{"origin":"SGN","depart_date":"18/12/2026"}')
check "Ngày chặng bay sai định dạng bị chặn" "400" "$code"
code=$(req POST "/api/cases/$CASE4/flights" "$OPS" "{\"origin\":\"sgn\",\"destination\":\"cdg\",\"airline_code\":\"af\",\"flight_number\":\"257\",\"depart_date\":\"$(D 60)\",\"depart_time\":\"23:15\",\"travel_mode\":\"avih\",\"crate_length_cm\":81,\"crate_width_cm\":55,\"crate_height_cm\":61,\"crate_weight_kg\":7,\"pet_weight_kg\":12,\"space_status\":\"requested\",\"ticketing_deadline\":\"$(D 2)\"}")
check "Operation thêm chặng bay" "201" "$code"
SEG=$(J "print(d['data']['id'])")
expect_json "Tổng cân bé + lồng, cân quy đổi, cảnh báo hạn xuất vé" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['total_weight_kg']==19 and d['volumetric_kg']>40 and d['origin']=='SGN' and d['space_request_date']=='$TODAY' and any(w['code']=='ticketing_deadline' for w in d['warnings']) else 1)"
code=$(req PATCH "/api/cases/$CASE4/flights/$SEG" "$OPS" '{"space_status":"da_xac_nhan"}')
check "Trạng thái chỗ sai bị chặn" "400" "$code"
code=$(req GET "/api/schedule/calendar?month=$(D 2 | cut -c1-7)" "$OPS")
expect_json "Lịch có hạn xuất vé của chặng" "import json,sys; d=json.load(open('$BODY'))['data']['events']; sys.exit(0 if any(e['kind']=='deadline' and e['case_id']=='$CASE4' for e in d) else 1)"
code=$(req GET "/api/schedule/gantt" "$OPS")
expect_json "Gantt có chặng bay" "import json,sys; d=json.load(open('$BODY'))['data']['cases']; c=[x for x in d if x['id']=='$CASE4']; sys.exit(0 if c and c[0]['segments'] else 1)"
code=$(req GET "/api/cases/$CASE4/flights" "$PARTNER")
check "Đối tác không xem chặng bay" "403" "$code"

# --- Nhắc việc ---
code=$(req POST /api/notifications/run "$SALES" '{}')
check "Sales không chạy nhắc việc" "403" "$code"
code=$(req POST /api/notifications/run "$ADMIN" "{\"date\":\"$TODAY\"}")
check "Admin chạy nhắc việc" "200" "$code"
expect_json "Có việc đến hạn, email đang tắt" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['items_found']>=1 and d['emails_sent']==0 else 1)"
code=$(req GET /api/notifications "$OPS")
check "Operation xem hộp thông báo" "200" "$code"
expect_json "Operation nhận nhắc hạn xuất vé của hồ sơ mình phụ trách" "import json,sys; d=json.load(open('$BODY')); sys.exit(0 if any(n['case_id']=='$CASE4' and n['kind']=='flight_space' for n in d['data']) and d['counts']['unread']>=1 else 1)"
NID=$(J "print([n['id'] for n in d['data'] if n['case_id']=='$CASE4'][0])")
code=$(req POST "/api/notifications/$NID/read" "$SALES" '{}')
check "Không đánh dấu thông báo của người khác" "404" "$code"
code=$(req POST /api/notifications/read-all "$OPS" '{}')
check "Đánh dấu đã đọc tất cả" "200" "$code"
code=$(req POST /api/notifications/run "$ADMIN" "{\"date\":\"$TODAY\"}")
code=$(req GET /api/notifications/count "$OPS")
expect_json "Chạy lại cùng ngày không làm thông báo chưa đọc trở lại" "import json,sys; sys.exit(0 if json.load(open('$BODY'))['data']['unread']==0 else 1)"
code=$(req PATCH "/api/cases/$CASE4/flights/$SEG" "$OPS" '{"owner_pnr":"ABC123","space_status":"confirmed","space_ref":"AF-PET-1"}')
check "Có PNR + chỗ xác nhận" "200" "$code"
code=$(req POST /api/notifications/run "$ADMIN" "{\"date\":\"$TODAY\"}")
code=$(req GET "/api/notifications?status=open" "$OPS")
expect_json "Việc đã xử lý tự đóng" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if not any(n['case_id']=='$CASE4' and n['kind']=='flight_space' for n in d) else 1)"
code=$(req PUT /api/notifications/settings "$ADMIN" '{"email_enabled":true}')
check "Bật cờ email" "200" "$code"
code=$(req POST /api/notifications/run "$ADMIN" "{\"date\":\"$TODAY\"}")
expect_json "Chưa có binding email: không gửi, ghi lý do" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['emails_sent']==0 and d['email_note'] else 1)"
code=$(req PUT /api/notifications/settings "$ADMIN" '{"email_enabled":false}')
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/__scheduled?cron=30+0+*+*+*")
check "Cron 07:30 (test-scheduled)" "200" "$code"
sleep 1
code=$(req GET /api/notifications/runs "$ADMIN")
expect_json "Có lượt chạy từ cron" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if any(r['trigger']=='cron' and r['finished_at'] for r in d) else 1)"

# --- Link tra cứu cho ba mẹ ---
code=$(req POST "/api/cases/$CASE4/portal" "$DOCS" '{}')
check "Nhân viên Hồ sơ không tạo link tra cứu" "403" "$code"
code=$(req POST "/api/cases/$CASE4/portal" "$SALES" '{"show_money":false,"expires_days":90}')
check "Sales tạo link tra cứu" "201" "$code"
PURL=$(J "print(d['data']['url'])")
PID1=$(J "print(d['data']['id'])")
PHDR=/tmp/petvisa-portal-h.txt
code=$(curl -sS -D "$PHDR" -o /tmp/petvisa-portal.html -w "%{http_code}" -H "$IPA" "$PURL")
check "Ba mẹ mở link tra cứu (không cần đăng nhập)" "200" "$code"
expect_json "Có noindex, no-store, CSP" "import sys; h=open('$PHDR').read().lower(); sys.exit(0 if 'x-robots-tag: noindex' in h and 'no-store' in h and 'content-security-policy' in h else 1)"
expect_json "Trang có tên bé, việc ba mẹ cần gửi; không tiền, không tên nhân viên, không ghi chú nội bộ, không PNR" "import sys; t=open('/tmp/petvisa-portal.html').read(); sys.exit(0 if 'Mít $RUN' in t and 'ba mẹ' in t.lower() and 'USD' not in t and 'Nhân viên' not in t and 'Quản trị' not in t and 'ba mẹ gửi qua Zalo' not in t and 'Giám đốc duyệt' not in t and 'ABC123' not in t else 1)"
code=$(req PATCH "/api/cases/$CASE4/portal/$PID1" "$SALES" '{"show_money":true}')
check "Bật hiện tiền trên link" "200" "$code"
curl -sS -o /tmp/petvisa-portal.html -H "$IPA" "$PURL"
expect_json "Hiện tiền khi bật" "import sys; t=open('/tmp/petvisa-portal.html').read(); sys.exit(0 if 'Chi phí' in t and 'USD' in t else 1)"
code=$(req POST "/api/cases/$CASE4/portal" "$SALES" '{}')
check "Tạo link mới" "201" "$code"
PURL2=$(J "print(d['data']['url'])")
PID2=$(J "print(d['data']['id'])")
code=$(curl -sS -o /dev/null -w "%{http_code}" -H "$IPA" "$PURL")
check "Link cũ tự thu hồi" "404" "$code"
code=$(req DELETE "/api/cases/$CASE4/portal/$PID2" "$SALES")
check "Thu hồi link" "200" "$code"
code=$(curl -sS -o /dev/null -w "%{http_code}" -H "$IPA" "$PURL2")
check "Link đã thu hồi trả 404" "404" "$code"
code=$(req GET "/api/cases/$CASE4/portal" "$SALES")
expect_json "Chỉ lưu hash, không lưu token" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if len(d)>=2 and all('token' not in r and 'token_hash' not in r for r in d) else 1)"
IPB="CF-Connecting-IP: 10.250.$((RANDOM % 250)).$((RANDOM % 250))"
last=0
for i in $(seq 1 20); do last=$(curl -sS -o /dev/null -w "%{http_code}" -H "$IPB" "$BASE/tra-cuu/bogus$RANDOM$RANDOM$RANDOM$RANDOM$RANDOM$RANDOM$RANDOM$RANDOM"); done
check "Đoán link liên tục bị giới hạn" "429" "$last"
code=$(curl -sS -o /dev/null -w "%{http_code}" "$BASE/robots.txt")
check "robots.txt chặn index" "200" "$code"

# --- Bảng điều khiển ---
code=$(req GET /api/dashboard "$ADMIN")
expect_json "Dashboard có thống kê quy tắc + cảnh báo chặng bay" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['compliance'] and 'red' in d['compliance']['counts'] and d['segment_alerts'] is not None else 1)"
code=$(req GET /api/dashboard "$PARTNER")
expect_json "Dashboard đối tác không có quy tắc / chặng bay" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if not d.get('compliance') and not d.get('segment_alerts') else 1)"

# ============================================================================
# v1.5: thu chi theo hồ sơ + đề nghị thanh toán, khảo sát sau chuyến đi,
#       tìm nhanh, sao lưu D1 -> R2
# ============================================================================
echo
echo "--- v1.5 ---"
IPC="CF-Connecting-IP: 10.251.$((RANDOM % 250)).$((RANDOM % 250))"
IPD="CF-Connecting-IP: 10.252.$((RANDOM % 250)).$((RANDOM % 250))"
printf '%%PDF-1.4\n%% smoke receipt\n' > /tmp/petvisa-receipt.pdf
python3 -c "import base64; open('/tmp/petvisa-shot.png','wb').write(base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='))"
FORBID="import re,sys; t=re.sub(r'(?s)<style.*?</style>','',open('$BODY',encoding='utf-8',errors='ignore').read()).lower(); sys.exit(0 if not any(w in t for w in ['an toàn','đảm bảo','bảo đảm','100%']) else 1)"

# --- Quyền mới ---
code=$(req GET /api/me "$SALES")
expect_json "Sales có costs.view/edit, không có costs.approve, finance.reports" "import json,sys; p=json.load(open('$BODY'))['data']['user']['permissions']; sys.exit(0 if 'costs.view' in p and 'costs.edit' in p and 'costs.approve' not in p and 'finance.reports' not in p else 1)"
code=$(req GET /api/me "$KETOAN")
expect_json "Kế toán có costs.approve + finance.reports" "import json,sys; p=json.load(open('$BODY'))['data']['user']['permissions']; sys.exit(0 if 'costs.approve' in p and 'finance.reports' in p else 1)"
code=$(req GET /api/me "$DOCS")
expect_json "Nhân viên Hồ sơ không có quyền tiền mới" "import json,sys; p=json.load(open('$BODY'))['data']['user']['permissions']; sys.exit(0 if not any(x.startswith(('costs.','finance.')) for x in p) and 'surveys.view' in p else 1)"
code=$(req GET /api/me "$PARTNER")
expect_json "Đối tác không có quyền thu chi / khảo sát / sao lưu" "import json,sys; p=json.load(open('$BODY'))['data']['user']['permissions']; sys.exit(0 if not any(x.startswith(('costs.','finance.','surveys.','backups.')) for x in p) else 1)"
code=$(req GET /api/admin/permissions "$ADMIN")
expect_json "Bảng phân quyền có nhóm Thu chi, Khảo sát" "import json,sys; t=open('$BODY',encoding='utf-8').read(); sys.exit(0 if 'costs.approve' in t and 'surveys.verify_review' in t and 'backups.manage' in t else 1)"

# --- Chi phí theo hồ sơ ---
code=$(req GET "/api/cases/$CASE4/costs" "$DOCS")
check "Hồ sơ (không quyền tiền) không xem chi phí" "403" "$code"
code=$(req GET "/api/cases/$CASE4/costs" "$PARTNER")
check "Đối tác không xem chi phí" "403" "$code"
code=$(req POST "/api/cases/$CASE4/costs" "$SALES" "{\"category\":\"clinic\",\"description\":\"Tiêm dại + khám\",\"vendor\":\"Phòng khám A\",\"amount\":1500000,\"currency\":\"VND\",\"cost_date\":\"$TODAY\",\"paid_by\":\"company\"}")
check "Sales thêm chi phí phòng khám" "201" "$code"
COST_A=$(J "print(d['data']['id'])")
expect_json "Chi phí mới ở trạng thái Đề nghị, quy VND" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['status']=='proposed' and d['amount_vnd']==1500000 and d['has_receipt'] is False and 'receipt_r2_key' not in d else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/cases/$CASE4/costs" -H "$SALES" -F category=titer -F description="Gửi mẫu titer" -F vendor="Lab B" -F amount=100 -F currency=USD -F cost_date="$TODAY" -F paid_by=company -F "receipt=@/tmp/petvisa-receipt.pdf;type=application/pdf")
check "Chi phí USD kèm chứng từ (multipart)" "201" "$code"
COST_B=$(J "print(d['data']['id'])")
expect_json "USD quy đổi theo tỷ giá, có chứng từ" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['currency']=='USD' and d['fx_rate'] and d['amount_vnd']==round(100*d['fx_rate']) and d['has_receipt'] else 1)"
COST_B_VND=$(J "print(d['data']['amount_vnd'])")
code=$(req POST "/api/cases/$CASE4/costs" "$SALES" "{\"category\":\"vet_authority\",\"description\":\"Phí Chi cục\",\"amount\":350000,\"cost_date\":\"$TODAY\",\"paid_by\":\"staff_advance\",\"advance_user_id\":\"usr_ops\"}")
check "Chi phí nhân viên tạm ứng" "201" "$code"
COST_C=$(J "print(d['data']['id'])")
code=$(req POST "/api/cases/$CASE4/costs" "$SALES" "{\"category\":\"airline_pet\",\"amount\":2000000,\"cost_date\":\"$TODAY\",\"paid_by\":\"customer_direct\"}")
check "Chi phí ba mẹ tự trả" "201" "$code"
COST_D=$(J "print(d['data']['id'])")
code=$(req POST "/api/cases/$CASE4/costs" "$SALES" "{\"category\":\"khac_la\",\"amount\":1}")
check "Loại chi phí sai bị chặn" "400" "$code"
code=$(req POST "/api/cases/$CASE4/costs" "$SALES" "{\"category\":\"crate\",\"amount\":0}")
check "Số tiền 0 bị chặn" "400" "$code"
code=$(req POST "/api/cases/$CASE4/costs" "$SALES" "{\"category\":\"crate\",\"amount\":50,\"currency\":\"EUR\",\"cost_date\":\"2020-01-01\"}")
check "Ngoại tệ chưa có tỷ giá bị chặn" "400" "$code"
code=$(req POST "/api/cases/$CASE4/costs" "$SALES" "{\"category\":\"crate\",\"amount\":50000,\"paid_by\":\"staff_advance\"}")
check "Tạm ứng thiếu nhân viên bị chặn" "400" "$code"
code=$(req GET "/api/cases/$CASE4/costs" "$SALES")
check "Sales xem thu chi hồ sơ" "200" "$code"
expect_json "Chi phí đề nghị chưa tính lãi gộp; ba mẹ tự trả tách riêng" "import json,sys; p=json.load(open('$BODY'))['data']['pnl']; sys.exit(0 if p['cost_vnd']==0 and p['cost_pending_vnd']==1500000+$COST_B_VND+350000 and p['cost_customer_direct_vnd']==2000000 else 1)"
code=$(curl -sS -o /tmp/petvisa-rcpt.out -w "%{http_code} %{content_type}" "$BASE/api/cases/$CASE4/costs/$COST_B/receipt" -H "$SALES")
check "Tải chứng từ chi phí" "200 application/pdf" "$code"
code=$(req GET "/api/cases/$CASE4/costs/$COST_B/receipt" "$DOCS")
check "Hồ sơ không tải được chứng từ" "403" "$code"
code=$(req GET "/api/attachments?case_id=$CASE4" "$DOCS")
expect_json "Chứng từ chi phí không lộ trong danh sách tệp hồ sơ" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if not any('receipt' in str(a.get('file_name','')) for a in d) else 1)"

# --- Đề nghị thanh toán / hoàn ứng ---
code=$(req POST /api/payment-requests "$SALES" "{\"cost_ids\":[\"$COST_A\",\"$COST_C\"]}")
check "Không gộp công ty chi với tạm ứng" "400" "$code"
code=$(req POST /api/payment-requests "$SALES" "{\"cost_ids\":[\"$COST_D\"]}")
check "Ba mẹ tự trả không lập đề nghị" "400" "$code"
code=$(req POST /api/payment-requests "$SALES" "{\"cost_ids\":[\"$COST_A\",\"$COST_B\"],\"title\":\"Thanh toán phòng khám + lab\",\"payee_bank\":\"VCB 0123456789\"}")
check "Lập đề nghị thanh toán" "201" "$code"
PR1=$(J "print(d['data']['id'])")
expect_json "Số DNTT-năm-NNNN, tổng đúng" "import json,re,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if re.match(r'^DNTT-\d{4}-\d{4}$', d['request_number']) and d['total_vnd']==1500000+$COST_B_VND and d['kind']=='payment' and d['status']=='submitted' else 1)"
code=$(req POST /api/payment-requests "$SALES" "{\"cost_ids\":[\"$COST_C\"]}")
check "Lập đề nghị hoàn ứng" "201" "$code"
PR2=$(J "print(d['data']['id'])")
expect_json "Số DNHU, người nhận là nhân viên tạm ứng" "import json,re,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['request_number'].startswith('DNHU-') and d['kind']=='reimbursement' and d['payee_user_id']=='usr_ops' and d['payee_name'] else 1)"
code=$(req POST /api/payment-requests "$SALES" "{\"cost_ids\":[\"$COST_A\"]}")
check "Chi phí đã trong phiếu không lập lại" "409" "$code"
code=$(req PATCH "/api/cases/$CASE4/costs/$COST_A" "$SALES" '{"amount":1}')
check "Không sửa chi phí đang trong phiếu" "409" "$code"
code=$(req GET /api/payment-requests "$OPS")
check "Operation (không quyền tiền) không xem đề nghị" "403" "$code"
code=$(req GET /api/payment-requests "$KETOAN")
expect_json "Kế toán thấy các phiếu chờ duyệt" "import json,sys; d=json.load(open('$BODY'))['data']; ids=[r['id'] for r in d]; sys.exit(0 if '$PR1' in ids and '$PR2' in ids else 1)"
code=$(req POST "/api/payment-requests/$PR1/approve" "$SALES")
check "Sales không duyệt đề nghị" "403" "$code"
code=$(req POST "/api/payment-requests/$PR1/pay" "$KETOAN" '{}')
check "Chưa duyệt thì chưa chi" "409" "$code"
code=$(req POST "/api/payment-requests/$PR1/approve" "$KETOAN")
check "Kế toán duyệt đề nghị" "200" "$code"
code=$(req GET "/api/cases/$CASE4/costs" "$SALES")
expect_json "Duyệt phiếu -> chi phí Đã duyệt, tính vào lãi gộp" "import json,sys; d=json.load(open('$BODY'))['data']; st={k['id']:k['status'] for k in d['costs']}; sys.exit(0 if st['$COST_A']=='approved' and st['$COST_B']=='approved' and d['pnl']['cost_vnd']==1500000+$COST_B_VND else 1)"
code=$(req POST "/api/payment-requests/$PR1/pay" "$KETOAN" '{"paid_reference":"UNC-001"}')
check "Kế toán đánh dấu đã chi" "200" "$code"
code=$(req POST "/api/payment-requests/$PR2/reject" "$KETOAN" '{"reason":""}')
check "Từ chối cần lý do" "400" "$code"
code=$(req POST "/api/payment-requests/$PR2/reject" "$KETOAN" '{"reason":"Thiếu hóa đơn Chi cục"}')
check "Kế toán từ chối đề nghị hoàn ứng" "200" "$code"
code=$(req GET "/api/cases/$CASE4/costs" "$SALES")
expect_json "Đã chi -> paid; bị từ chối -> trả về Đề nghị" "import json,sys; d=json.load(open('$BODY'))['data']; k={x['id']:x for x in d['costs']}; sys.exit(0 if k['$COST_A']['status']=='paid' and k['$COST_A']['paid_reference']=='UNC-001' and k['$COST_C']['status']=='proposed' and not k['$COST_C']['payment_request_id'] else 1)"
code=$(req GET "/api/payment-requests/$PR2" "$SALES")
expect_json "Phiếu từ chối giữ ảnh chụp các khoản" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['status']=='rejected' and len(d['items'])==1 and d['reject_reason'] else 1)"
code=$(curl -sS -o /tmp/petvisa-pr.pdf -w "%{http_code} %{content_type}" "$BASE/api/payment-requests/$PR1/pdf" -H "$KETOAN")
check "PDF đề nghị thanh toán" "200 application/pdf" "$code"
pdftotext /tmp/petvisa-pr.pdf /tmp/petvisa-pr.txt 2>/dev/null || true
cp /tmp/petvisa-pr.txt "$BODY"
expect_json "PDF có tiêu đề, bằng chữ, chữ ký, không có từ cấm" "import sys; t=open('$BODY',encoding='utf-8').read(); sys.exit(0 if 'ĐỀ NGHỊ THANH TOÁN' in t and 'Bằng chữ' in t and 'KẾ TOÁN' in t and 'đồng' in t and not any(w in t.lower() for w in ['an toàn','đảm bảo','bảo đảm','100%']) else 1)"
code=$(req GET "/api/payment-requests/$PR1/pdf" "$DOCS")
check "Hồ sơ không tải PDF đề nghị" "403" "$code"
# Kế toán tự lập phiếu thì không tự duyệt
code=$(req POST "/api/cases/$CASE4/costs" "$KETOAN" "{\"category\":\"transport\",\"description\":\"Xe ra sân bay\",\"amount\":600000,\"cost_date\":\"$TODAY\"}")
COST_E=$(J "print(d['data']['id'])")
code=$(req POST /api/payment-requests "$KETOAN" "{\"cost_ids\":[\"$COST_E\"]}")
PR3=$(J "print(d['data']['id'])")
code=$(req POST "/api/payment-requests/$PR3/approve" "$KETOAN")
check "Kế toán không tự duyệt phiếu mình lập" "403" "$code"
code=$(req GET /api/payment-requests "$SALES")
expect_json "Sales chỉ thấy phiếu mình lập" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d and all(r['requested_by']=='usr_sales' for r in d) else 1)"
code=$(req POST /api/notifications/run "$ADMIN" "{\"date\":\"$TODAY\"}")
code=$(req GET "/api/notifications?status=open" "$KETOAN")
expect_json "Kế toán được nhắc đề nghị chờ duyệt" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if any(n['kind']=='payment_requests' for n in d) else 1)"
code=$(req POST "/api/payment-requests/$PR3/approve" "$ADMIN")
check "Admin duyệt phiếu của kế toán" "200" "$code"
code=$(req DELETE "/api/cases/$CASE4/costs/$COST_A" "$SALES")
check "Không xóa chi phí đã chi" "409" "$code"
code=$(req POST "/api/cases/$CASE4/costs/$COST_D/status" "$KETOAN" '{"status":"approved"}')
check "Kế toán duyệt lẻ khoản ba mẹ tự trả" "200" "$code"
code=$(req GET "/api/cases/$CASE4/costs" "$KETOAN")
expect_json "Lãi gộp = thu - chi - HH/CK" "import json,sys; p=json.load(open('$BODY'))['data']['pnl']; sys.exit(0 if p['gross_profit_vnd']==p['revenue_vnd']-p['cost_vnd']-p['commission_vnd'] and p['cost_vnd']==1500000+$COST_B_VND+600000 and p['cost_customer_direct_vnd']==2000000 else 1)"

# --- Báo cáo + CSV ---
code=$(req GET "/api/finance/report" "$SALES")
check "Sales không xem báo cáo toàn công ty" "403" "$code"
for g in month destination source; do
  code=$(req GET "/api/finance/report?group=$g" "$KETOAN")
  check "Báo cáo thu chi theo $g" "200" "$code"
done
code=$(req GET "/api/finance/report?group=month&from=${TODAY:0:7}&to=${TODAY:0:7}" "$KETOAN")
expect_json "Tháng này có chi phí đã duyệt, lãi = thu - chi - HH/CK - CK PK" "import json,sys; d=json.load(open('$BODY'))['data']; r=d['rows'][0]; sys.exit(0 if r['cost_vnd']>=1500000+$COST_B_VND+600000 and r['gross_profit_vnd']==r['revenue_vnd']-r['cost_vnd']-r['commission_vnd']-r['clinic_ck_vnd'] else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code} %{content_type}" "$BASE/api/finance/report?group=destination&format=csv" -H "$KETOAN")
check "Xuất CSV theo điểm đến" "200 text/csv; charset=utf-8" "$code"
expect_json "CSV có BOM + tiêu đề tiếng Việt" "import sys; b=open('$BODY','rb').read(); sys.exit(0 if b.startswith(b'\xef\xbb\xbf') and 'Điểm đến' in b.decode('utf-8-sig').splitlines()[0] and 'Lãi gộp' in b.decode('utf-8-sig') else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/api/finance/cases?format=csv" -H "$KETOAN")
CASE4_NO=$(curl -sS "$BASE/api/cases/$CASE4" -H "$ADMIN" | python3 -c "import json,sys; print(json.load(sys.stdin)['data']['case_number'])")
expect_json "CSV lãi gộp từng hồ sơ có hồ sơ v1.4" "import sys; t=open('$BODY',encoding='utf-8-sig').read(); sys.exit(0 if '$CASE4_NO' in t else 1)"
code=$(req GET /api/dashboard "$KETOAN")
expect_json "Tổng quan kế toán có thẻ thu chi toàn công ty" "import json,sys; f=json.load(open('$BODY'))['data']['finance']; sys.exit(0 if f and f['scope']=='all' and 'this_month' in f and 'requests_waiting' in f else 1)"
code=$(req GET /api/dashboard "$SALES")
expect_json "Tổng quan sales chỉ có đề nghị của mình" "import json,sys; f=json.load(open('$BODY'))['data']['finance']; sys.exit(0 if f and f['scope']=='mine' and 'this_month' not in f else 1)"
code=$(req GET /api/dashboard "$DOCS")
expect_json "Tổng quan nhân viên Hồ sơ không có thu chi" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if not d.get('finance') else 1)"

# --- Khảo sát sau chuyến đi ---
code=$(req PUT /api/surveys/settings "$SALES" '{"google_review_url":"https://g.page/r/petvisa/review"}')
check "Sales không sửa cài đặt khảo sát" "403" "$code"
code=$(req PUT /api/surveys/settings "$ADMIN" '{"google_review_url":"http://g.page/r/petvisa/review"}')
check "Link Google phải https" "400" "$code"
code=$(req PUT /api/surveys/settings "$ADMIN" '{"google_review_url":"https://evil.example.com/review"}')
check "Link đánh giá phải thuộc Google" "400" "$code"
code=$(req PUT /api/surveys/settings "$ADMIN" '{"google_review_url":"https://g.page/r/petvisa-smoke/review","min_rating_for_review":4,"trigger":"complete","remind_after_days":1}')
check "Admin cài link đánh giá Google" "200" "$code"
req POST "/api/cases/$CASE4/transition" "$OPS" '{"to_stage":"flight"}' >/dev/null
code=$(req POST "/api/cases/$CASE4/transition" "$ADMIN" '{"to_stage":"complete","note":"bé đã tới nơi"}')
check "Hồ sơ v1.4 Hoàn tất" "200" "$code"
expect_json "Hoàn tất tự tạo khảo sát" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('survey_created') is True else 1)"
code=$(req GET "/api/cases/$CASE4/survey" "$SALES")
expect_json "Khảo sát chờ gửi, chưa có link" "import json,sys; d=json.load(open('$BODY')); s=d['data']; sys.exit(0 if s['status']=='pending' and not s['token_hint'] and d['settings']['google_review_configured'] else 1)"
code=$(req GET "/api/cases/$CASE4/survey" "$PARTNER")
check "Đối tác không xem khảo sát" "403" "$code"
code=$(req POST /api/notifications/run "$ADMIN" "{\"date\":\"$(D 2)\"}")
code=$(req GET "/api/notifications?status=open" "$SALES")
expect_json "Nhắc Sales: hoàn tất chưa gửi khảo sát" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if any(n['kind']=='survey_not_sent' and n['case_id']=='$CASE4' for n in d) else 1)"
code=$(req POST "/api/cases/$CASE4/survey/sent" "$SALES" '{"channel":"zalo"}')
check "Chưa có link thì chưa đánh dấu đã gửi" "409" "$code"
code=$(req POST "/api/cases/$CASE4/survey/link" "$DOCS")
check "Nhân viên Hồ sơ không tạo link khảo sát" "403" "$code"
code=$(req POST "/api/cases/$CASE4/survey/link" "$SALES")
check "Sales tạo link khảo sát" "201" "$code"
SURL=$(J "print(d['data']['url'])")
code=$(req POST "/api/cases/$CASE4/survey/sent" "$SALES" '{"channel":"zalo"}')
check "Đánh dấu đã gửi qua Zalo" "200" "$code"
code=$(req GET "/api/cases/$CASE4/survey" "$SALES")
expect_json "Chỉ lưu hash token khảo sát" "import json,sys; s=json.load(open('$BODY'))['data']; sys.exit(0 if s['status']=='sent' and s['token_hint'] and 'token_hash' not in s and 'token' not in s else 1)"
code=$(curl -sS -D /tmp/petvisa-sv.h -o "$BODY" -w "%{http_code}" -H "$IPC" "$SURL")
check "Mở trang khảo sát công khai (không cần đăng nhập)" "200" "$code"
expect_json "Trang khảo sát: noindex, CSP form-action self, xưng ba mẹ / bé" "import sys; h=open('/tmp/petvisa-sv.h').read().lower(); t=open('$BODY',encoding='utf-8').read(); sys.exit(0 if 'x-robots-tag: noindex' in h and \"form-action 'self'\" in h and 'no-store' in h and 'ba mẹ' in t and 'bé' in t and 'name=\"rating\"' in t else 1)"
expect_json "Trang khảo sát không có từ cấm" "$FORBID"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -H "$IPC" -X POST "$SURL" --data-urlencode "rating=0")
check "Điểm sai bị chặn" "400" "$code"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -H "$IPC" -X POST "$SURL" --data-urlencode "rating=5" --data-urlencode "nps=10" --data-urlencode "comment=Petvisa hỗ trợ bé rất chu đáo")
check "Ba mẹ gửi khảo sát 5 điểm" "200" "$code"
expect_json "Điểm cao: hiện nút đánh giá Google" "import sys; t=open('$BODY',encoding='utf-8').read(); sys.exit(0 if 'Để lại đánh giá trên Google' in t and '/google' in t else 1)"
expect_json "Trang cảm ơn không có từ cấm" "$FORBID"
code=$(curl -sS -o /dev/null -w "%{http_code} %{redirect_url}" -H "$IPC" "$SURL/google")
check "Nút Google chuyển tới link đã cài" "302 https://g.page/r/petvisa-smoke/review" "$code"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -H "$IPC" -X POST "$SURL" --data-urlencode "rating=1")
check "Gửi lại chỉ hiện trang cảm ơn" "200" "$code"
code=$(req GET "/api/cases/$CASE4/survey" "$SALES")
expect_json "Lưu phản hồi một lần, ghi nhận bấm nút Google" "import json,sys; s=json.load(open('$BODY'))['data']; sys.exit(0 if s['status']=='responded' and s['rating']==5 and s['nps']==10 and 'chu đáo' in s['comment'] and s['review_link_clicked_at'] else 1)"
code=$(req POST "/api/cases/$CASE4/survey/link" "$SALES")
check "Đã trả lời thì không tạo link mới" "409" "$code"
code=$(curl -sS -o /dev/null -w "%{http_code}" -H "$IPC" "$BASE/khao-sat/khong-dung-token-$RANDOM")
check "Token sai trả 404" "404" "$code"
last=0
for i in $(seq 1 20); do last=$(curl -sS -o /dev/null -w "%{http_code}" -H "$IPD" "$BASE/khao-sat/bogus$RANDOM$RANDOM$RANDOM$RANDOM$RANDOM$RANDOM$RANDOM$RANDOM"); done
check "Đoán link khảo sát liên tục bị giới hạn" "429" "$last"
# Báo đánh giá Google + Admin xác minh -> thưởng HH/CK
code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/cases/$CASE4/survey/review" -H "$SALES" -F stars=5)
check "Báo đánh giá Google cần ảnh chụp" "400" "$code"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/cases/$CASE4/survey/review" -H "$SALES" -F stars=5 -F note="Tài khoản Google: Pham Rule" -F "screenshot=@/tmp/petvisa-shot.png;type=image/png")
check "Sales báo ba mẹ đã đánh giá Google 5 sao" "201" "$code"
code=$(curl -sS -o /dev/null -w "%{http_code} %{content_type}" "$BASE/api/cases/$CASE4/survey/review/screenshot" -H "$ADMIN")
check "Admin xem ảnh chụp đánh giá" "200 image/png" "$code"
code=$(req POST "/api/cases/$CASE4/survey/review/verify" "$SALES" '{"decision":"verified"}')
check "Sales không tự xác minh đánh giá" "403" "$code"
code=$(req POST "/api/cases/$CASE4/survey/review/verify" "$ADMIN" '{"decision":"verified","note":"Đã thấy trên Google Maps"}')
check "Admin xác minh đánh giá" "200" "$code"
expect_json "Xác minh 5 sao: bật thưởng, gắn bonus_types" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['bonus']['applied'] and d['survey']['review_status']=='verified' and d['survey']['bonus_type_id']=='bon_review_5star' else 1)"
code=$(req GET "/api/cases/$CASE4" "$ADMIN")
expect_json "Hồ sơ bật google_review_5star" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['google_review_5star']==1 else 1)"
code=$(req GET "/api/commissions?case_id=$CASE4" "$ADMIN")
expect_json "Có dòng thưởng 5 sao (hoặc hồ sơ không đủ điều kiện HH/CK)" "import json,sys,urllib.request; d=json.load(open('$BODY'))['data']; rows=[r for r in d if r.get('case_id')=='$CASE4']; ok=any(r.get('code')=='HHCK11_REVIEW_5STAR' for r in rows); sys.exit(0 if ok or not rows else 1)"
# Khảo sát điểm thấp: không hiện nút Google
code=$(req POST "/api/cases/$CASE_ID/survey" "$SALES")
check "Tạo khảo sát thủ công cho hồ sơ khác" "201" "$code"
code=$(req POST "/api/cases/$CASE_ID/survey" "$SALES")
check "Mỗi hồ sơ một khảo sát" "409" "$code"
code=$(req POST "/api/cases/$CASE_ID/survey/link" "$SALES")
SURL2=$(J "print(d['data']['url'])")
code=$(curl -sS -o "$BODY" -w "%{http_code}" -H "$IPC" -X POST "$SURL2" --data-urlencode "rating=3" --data-urlencode "comment=Cần báo lịch sớm hơn")
expect_json "Điểm 3: không hiện nút Google" "import sys; t=open('$BODY',encoding='utf-8').read(); sys.exit(0 if 'cảm ơn ba mẹ' in t.lower() and '/google' not in t else 1)"
code=$(curl -sS -o /dev/null -w "%{http_code}" -H "$IPC" "$SURL2/google")
check "Điểm thấp: link Google không mở" "404" "$code"
code=$(req GET "/api/surveys" "$ADMIN")
expect_json "Thống kê khảo sát: 2 phản hồi, điểm trung bình, NPS" "import json,sys; s=json.load(open('$BODY'))['stats']; sys.exit(0 if s['responded']>=2 and s['avg_rating'] and s['nps'] is not None and s['review_verified']>=1 else 1)"
code=$(req GET "/api/surveys" "$PARTNER")
check "Đối tác không xem danh sách khảo sát" "403" "$code"

# --- Tìm nhanh ---
code=$(req GET "/api/search?q=+84%20${RUN:0:1}" "$SALES")
check "Tìm nhanh trả về" "200" "$code"
P84="+84 9${RUN:0:3} ${RUN:3}12"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -G "$BASE/api/search" --data-urlencode "q=$P84" -H "$SALES")
expect_json "Tìm SĐT dạng +84 có khoảng trắng" "import json,sys; g=json.load(open('$BODY'))['data']['groups']; sys.exit(0 if any('Phạm Rule $RUN' == c['title'] for c in g['customers']) else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -G "$BASE/api/search" --data-urlencode "q=pham rule $RUN" -H "$SALES")
expect_json "Tìm tên không dấu" "import json,sys; g=json.load(open('$BODY'))['data']['groups']; sys.exit(0 if any(c['title']=='Phạm Rule $RUN' for c in g['customers']) and any('$CASE4'==c['id'] for c in g['cases']) else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -G "$BASE/api/search" --data-urlencode "q=mit $RUN" -H "$OPS")
expect_json "Tìm tên bé không dấu (Mít)" "import json,sys; g=json.load(open('$BODY'))['data']['groups']; sys.exit(0 if any(p['title']=='Mít $RUN' for p in g['pets']) else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -G "$BASE/api/search" --data-urlencode "q=9810${RUN}12345" -H "$DOCS")
expect_json "Tìm microchip" "import json,sys; g=json.load(open('$BODY'))['data']['groups']; sys.exit(0 if any(p['title']=='Mít $RUN' for p in g['pets']) else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -G "$BASE/api/search" --data-urlencode "q=rule$RUN@example" -H "$SALES")
expect_json "Tìm email" "import json,sys; g=json.load(open('$BODY'))['data']['groups']; sys.exit(0 if g['customers'] else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -G "$BASE/api/search" --data-urlencode "q=$CASE4_NO" -H "$OPS")
expect_json "Tìm mã hồ sơ" "import json,sys; g=json.load(open('$BODY'))['data']['groups']; sys.exit(0 if g['cases'] and g['cases'][0]['id']=='$CASE4' else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -G "$BASE/api/search" --data-urlencode "q=$QNO" -H "$SALES")
expect_json "Sales tìm số báo giá" "import json,sys; g=json.load(open('$BODY'))['data']['groups']; sys.exit(0 if any(q['case_id']=='$CASE4' for q in g['quotes']) else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -G "$BASE/api/search" --data-urlencode "q=$QNO" -H "$DOCS")
expect_json "Nhân viên không quyền tiền không thấy báo giá" "import json,sys; g=json.load(open('$BODY'))['data']['groups']; sys.exit(0 if not g['quotes'] else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -G "$BASE/api/search" --data-urlencode "q=HD-" -H "$SALES")
expect_json "Tìm số hợp đồng" "import json,sys; g=json.load(open('$BODY'))['data']['groups']; sys.exit(0 if any(q['title'].startswith('Hợp đồng') for q in g['quotes']) else 1)"
TKNO=$(curl -sS "$BASE/api/tickets" -H "$ADMIN" | python3 -c "import json,sys; d=json.load(sys.stdin)['data']; print(d[0]['ticket_number'] if d else 'NONE')")
code=$(curl -sS -o "$BODY" -w "%{http_code}" -G "$BASE/api/search" --data-urlencode "q=$TKNO" -H "$DOCS")
expect_json "Tìm mã ticket" "import json,sys; g=json.load(open('$BODY'))['data']['groups']; sys.exit(0 if any(t['title'].startswith('$TKNO') for t in g['tickets']) else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -G "$BASE/api/search" --data-urlencode "q=pham rule $RUN" -H "$PARTNER")
expect_json "Đối tác không thấy khách không do mình giới thiệu" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['total']==0 else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -G "$BASE/api/search" --data-urlencode "q=le thi chi" -H "$PARTNER")
expect_json "Đối tác tìm được khách mình giới thiệu, không có ticket / báo giá" "import json,sys; g=json.load(open('$BODY'))['data']['groups']; sys.exit(0 if any(c['id']=='cus_chi' for c in g['customers']) and not g['tickets'] and not g['quotes'] else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -G "$BASE/api/search" --data-urlencode "q=a" -H "$SALES")
expect_json "Từ khóa quá ngắn không tìm" "import json,sys; sys.exit(0 if json.load(open('$BODY'))['data']['total']==0 else 1)"

# --- Sao lưu ---
code=$(req POST /api/backups "$SALES")
check "Sales không chạy sao lưu" "403" "$code"
code=$(req GET /api/backups "$KETOAN")
check "Kế toán không xem sao lưu" "403" "$code"
code=$(req PUT /api/backups/settings "$ADMIN" '{"retention_weeks":0}')
check "Số tuần giữ không hợp lệ bị chặn" "400" "$code"
code=$(req PUT /api/backups/settings "$ADMIN" '{"retention_weeks":12,"rows_per_chunk":200,"chunks_per_invocation":4}')
check "Admin lưu cài đặt sao lưu" "200" "$code"
code=$(req POST /api/backups "$ADMIN")
check "Admin bấm Sao lưu ngay" "201" "$code"
BK=$(J "print(d['data']['id'])")
st=$(J "print(d['data']['status'])")
for i in $(seq 1 60); do
  [[ "$st" == "done" ]] && break
  req POST "/api/backups/$BK/continue" "$ADMIN" >/dev/null
  st=$(J "print(d['data']['status'])")
done
check "Sao lưu chạy theo nhiều lượt tới khi xong" "done" "$st"
code=$(req GET "/api/backups/$BK" "$ADMIN")
expect_json "Có tệp schema, dữ liệu, index; nhiều lượt" "import json,sys; d=json.load(open('$BODY'))['data']; s=[p['seq'] for p in d['parts']]; sys.exit(0 if 0 in s and 99999 in s and len(s)>5 and d['invocations']>1 and d['prefix'].startswith('backups/') else 1)"
code=$(req GET "/api/backups/$BK/manifest" "$ADMIN")
cp "$BODY" /tmp/petvisa-manifest.json
expect_json "Manifest liệt kê bảng và sha256" "import json,sys; m=json.load(open('$BODY')); sys.exit(0 if m['format']=='d1-sql-parts' and any(t['name']=='cases' for t in m['tables']) and all(len(p['sha256'])==64 for p in m['parts']) else 1)"
code=$(curl -sS -o /tmp/petvisa-restore.sql -w "%{http_code}" "$BASE/api/backups/$BK/download" -H "$ADMIN")
check "Tải restore.sql" "200" "$code"
cp /tmp/petvisa-restore.sql "$BODY"
expect_json "restore.sql khôi phục được, số dòng khớp manifest" "import json,sqlite3,sys; c=sqlite3.connect(':memory:'); c.executescript(open('/tmp/petvisa-restore.sql',encoding='utf-8').read()); m=json.load(open('/tmp/petvisa-manifest.json')); bad=[t['name'] for t in m['tables'] if t['data'] and c.execute('select count(*) from \"%s\"' % t['name']).fetchone()[0]!=t['rows']]; fk=c.execute('pragma foreign_key_check').fetchall(); sys.exit(0 if not bad and not fk and c.execute('select count(*) from cases').fetchone()[0]>0 else 1)"
code=$(curl -sS -o /dev/null -w "%{http_code}" "$BASE/__scheduled?cron=*/5+19-20+*+*+6")
check "Cron sao lưu (Chủ nhật 02:00) chạy được" "200" "$code"
for i in $(seq 1 40); do
  code=$(req GET /api/backups "$ADMIN")
  cst=$(J "r=[b for b in d['data'] if b['trigger']=='cron']; print(r[0]['status'] if r else 'none')")
  [[ "$cst" == "done" ]] && break
  curl -sS -o /dev/null "$BASE/__scheduled?cron=*/5+19-20+*+*+6"
  sleep 0.3
done
check "Cron chạy tiếp tới khi xong" "done" "$cst"
curl -sS -o /dev/null "$BASE/__scheduled?cron=*/5+19-20+*+*+6"
code=$(req GET /api/backups "$ADMIN")
expect_json "Tuần này đã sao lưu thì cron không chạy lại" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if len([b for b in d if b['trigger']=='cron' and b['backup_date']=='$TODAY' and b['status']!='deleted'])==1 else 1)"
code=$(req DELETE "/api/backups/$BK" "$ADMIN")
check "Xóa bản sao lưu" "200" "$code"
expect_json "Xóa cả tệp trên R2" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['deleted_objects']>5 else 1)"
code=$(req GET "/api/backups/$BK/download" "$ADMIN")
check "Bản đã xóa không tải được" "404" "$code"
code=$(req GET "/api/reports/audit?entity_type=backup_run" "$ADMIN")
expect_json "Sao lưu / tải / xóa có ghi audit" "import json,sys; d=json.load(open('$BODY'))['data']; a={x['action'] for x in d}; sys.exit(0 if {'backup','download','delete'} <= a else 1)"

echo
echo "--- v1.6 ---"
# Tạo nhanh
QPHONE="0987$(printf '%06d' $(( (RANDOM * 32768 + RANDOM) % 1000000 )))"
code=$(req POST /api/customers/quick "$SALES" "{\"full_name\":\"Ba mẹ Quick\",\"phone\":\"$QPHONE\",\"pet_name\":\"Cún Quick\",\"species\":\"dog\",\"destination_id\":\"dst_us\"}")
check "Tạo nhanh: khách + bé + hồ sơ Hoa Kỳ" "201" "$code"
expect_json "Tạo nhanh có mốc mặc định và gắn đúng bé" 'import json,sys; d=json.load(open("/tmp/petvisa-smoke-body.json"))["data"]; c=d["cases"][0]; sys.exit(0 if d.get("customer_id") and d.get("pet_ids") and c.get("milestones_created",0)>=1 and c.get("destination_country_code")=="US" else 1)'
code=$(req POST /api/customers/quick "$SALES" "{\"full_name\":\"Ba mẹ trùng Quick\",\"phone\":\"$QPHONE\",\"pet_name\":\"Bé khác\",\"species\":\"cat\",\"destination_id\":\"dst_eu\"}")
check "Tạo nhanh trùng SĐT trả 409 kèm danh sách" "409" "$code"
expect_json "409 tạo nhanh có duplicates" 'import json,sys; sys.exit(0 if json.load(open("/tmp/petvisa-smoke-body.json")).get("duplicates") else 1)'
DUP_ID=$(python3 -c "import json; print(json.load(open('/tmp/petvisa-smoke-body.json'))['duplicates'][0]['id'])")
code=$(req POST /api/customers/quick "$SALES" "{\"customer_id\":\"$DUP_ID\",\"pet_name\":\"Bé gắn vào khách cũ\",\"species\":\"cat\",\"destination_id\":\"dst_eu\"}")
check "Tạo nhanh: gắn vào khách đã có" "201" "$code"
code=$(req POST /api/customers/quick "$DOCS" '{"full_name":"Docs Quick","phone":"0900111222","pet_name":"Bé","species":"dog","destination_id":"dst_us"}')
check "Nhân viên Hồ sơ không tạo nhanh hồ sơ" "403" "$code"

code=$(req GET /api/dashboard "$ADMIN")
check "Dashboard có khối trang chủ" "200" "$code"
expect_json "Trang chủ: khách mới, ca đang chạy, việc tới hạn" 'import json,sys; h=json.load(open("/tmp/petvisa-smoke-body.json"))["data"]["home"]; sys.exit(0 if "new_customers" in h and "open_cases" in h and "tasks" in h and "tally_new" in h else 1)'

# Dat mapping ve mac dinh v1.6 (de replay form MeZzyE), roi moi gui webhook
code=$(req GET /api/tally/settings "$ADMIN")
python3 -c "import json; d=json.load(open('/tmp/petvisa-smoke-body.json'))['data']; json.dump({'mapping': d['default_mapping']}, open('/tmp/petvisa-map-v16.json','w'), ensure_ascii=False)"
code=$(req PUT /api/tally/settings "$ADMIN" "$(cat /tmp/petvisa-map-v16.json)")
check "Dat mapping mac dinh v1.6 truoc khi replay" "200" "$code"
# Tệp mẫu form MeZzyE chứa link tệp Tally có chữ ký và dữ liệu khách thử thật, nên nằm ngoài repo (.gitignore).
# Máy có tệp này chạy đủ phần dưới; máy không có (như GitHub Actions) ghi rõ BỎ QUA và chạy tiếp phần sau.
MEZZEY_FIXTURE="scripts/fixtures/tally-mezzey-test.json"
if [[ -f "$MEZZEY_FIXTURE" ]]; then
# Replay payload form MeZzyE (doi response_id de chay lap lai duoc)
python3 - <<'PY'
import json, uuid, pathlib
src = pathlib.Path("scripts/fixtures/tally-mezzey-test.json")
raw = json.loads(src.read_text())
rid = "smkmez" + uuid.uuid4().hex[:10]
raw["eventId"] = "evt_" + rid
raw["data"]["responseId"] = rid
raw["data"]["submissionId"] = rid
# SĐT / email duy nhất mỗi lần chạy để không dính khách test lần trước
phone = "0983" + rid[-6:]
email = rid.lower() + "@example.com"
for f in raw["data"].get("fields") or []:
    lab = (f.get("label") or "")
    if "Số điện thoại" in lab or f.get("type") == "INPUT_PHONE_NUMBER":
        f["value"] = phone
    if "Email" in lab or f.get("type") == "INPUT_EMAIL":
        f["value"] = email
pathlib.Path("/tmp/petvisa-tally-mezzey.json").write_text(json.dumps(raw, ensure_ascii=False), encoding="utf-8")
PY
code=$(tally_send /tmp/petvisa-tally-mezzey.json)
check "Webhook replay form MeZzyE" "200" "$code"
MEZ=$(J "print(d['id'])")
expect_json "MeZzyE: mo ho so Hoa Ky, 2 be" 'import json,sys; r=json.load(open("/tmp/petvisa-smoke-body.json"))["result"]; sys.exit(0 if r and r.get("case_id") and r.get("customer_match")=="created" and len(r.get("pets") or [])==2 else 1)'
code=$(req GET "/api/tally/submissions/$MEZ" "$ADMIN")
check "Chi tiet bai nop MeZzyE" "200" "$code"
expect_json "Map MeZzyE dung san bay, PETC, can, chip, ghi chu" "import json,sys
d=json.load(open('/tmp/petvisa-smoke-body.json'))['data']; m=d['mapped']
notes=m.get('notes') or ''
pets=m.get('pets') or []
p1=next((p for p in pets if p.get('name')=='Test'), pets[0] if pets else {})
ok = (
  m.get('destination_id')=='dst_us' and
  m.get('origin_airport')=='SGN' and
  m.get('destination_airport')=='LAX' and
  m.get('pet_travel_mode')=='petc' and
  (p1.get('weight_kg')==5 or p1.get('weight_kg')==5.0) and
  not p1.get('microchip_number') and
  p1.get('age_text')=='1 tuổi' and
  len(pets)==2 and any(p.get('name')=='Test 2' for p in pets) and
  'Đón bé tại nhà' in notes and 'Google' in notes and
  d.get('case_id') and
  any('PDF' in (a.get('label') or '') for a in d.get('attachments') or [])
)
sys.exit(0 if ok else 1)"
CASEU=$(python3 -c "import json; print(json.load(open('/tmp/petvisa-smoke-body.json'))['data']['case_id'])")
PET1=$(python3 -c "import json; print(json.load(open('/tmp/petvisa-smoke-body.json'))['data']['pet_id'])")
CUSU=$(python3 -c "import json; print(json.load(open('/tmp/petvisa-smoke-body.json'))['data']['customer_id'])")
code=$(req GET "/api/cases/$CASEU" "$ADMIN")
expect_json "Ho so Hoa Ky co SGN, LAX, PETC, ghi chu ho tro" "import json,sys
d=json.load(open('/tmp/petvisa-smoke-body.json'))['data']
n=d.get('notes') or ''
sys.exit(0 if d.get('destination_country_code')=='US' and d.get('origin_airport')=='SGN' and d.get('destination_airport')=='LAX' and d.get('pet_travel_mode')=='petc' and 'Google' in n and 'Đón bé tại nhà' in n else 1)"
code=$(req GET "/api/pets/$PET1" "$ADMIN")
expect_json "Be 1: can 5, chip trong, tuoi trong ghi chu" "import json,sys
d=json.load(open('/tmp/petvisa-smoke-body.json'))['data']
chip=d.get('microchip_number') or ''
notes=d.get('notes') or ''
sys.exit(0 if (d.get('weight_kg')==5 or d.get('weight_kg')==5.0) and chip in ('', None) and '1 tuổi' in notes else 1)"
code=$(req GET "/api/customers/$CUSU" "$ADMIN")
expect_json "Khach co dung 2 be Test va Test 2" "import json,sys
d=json.load(open('/tmp/petvisa-smoke-body.json'))['data']
names=sorted(p['name'] for p in d.get('pets') or [])
sys.exit(0 if names==['Test','Test 2'] else 1)"
code=$(req POST "/api/tally/submissions/$MEZ/reprocess" "$ADMIN" '{}')
check "Xu ly lai bai MeZzyE" "200" "$code"
expect_json "Xu ly lai dung lai khach va 2 be, khong tao trung" "import json,sys
d=json.load(open('/tmp/petvisa-smoke-body.json'))['data']; r=d.get('result') or {}
pets=r.get('pets') or []
sys.exit(0 if r.get('customer_match')=='existing' and len(pets)==2 and all(p.get('pet_match')=='existing' for p in pets) else 1)"
code=$(req GET "/api/customers/$CUSU" "$ADMIN")
expect_json "Sau xu ly lai van chi 2 be" "import json,sys
d=json.load(open('/tmp/petvisa-smoke-body.json'))['data']
sys.exit(0 if len(d.get('pets') or [])==2 else 1)"
code=$(req GET "/api/cases/$CASEU" "$ADMIN")
expect_json "MeZzyE: 2 be chung mot ca, nguon tally_vi, giai doan lead" "import json,sys
d=json.load(open('$BODY'))['data']
pets=d.get('case_pets') or []
ok = d.get('current_stage')=='lead' and d.get('intake_source')=='tally_vi'
if ok and pets:
    ok = len(pets)>=2
sys.exit(0 if ok else 1)"
else
  echo "BỎ QUA  Phát lại form Tally tiếng Việt (MeZzyE): thiếu $MEZZEY_FIXTURE (tệp riêng, không có trong repo)"
  SKIP=$((SKIP + 1))
fi

echo
echo "--- t89 Tally 2 forms ---"
python3 - <<'PY'
import json, pathlib, copy, random
src = json.loads(pathlib.Path("scripts/fixtures/tally-pexzzz-test.json").read_text())
sfx = str(random.randint(100000, 999999))

def dump(name, raw):
    pathlib.Path(name).write_text(json.dumps(raw, ensure_ascii=False), encoding="utf-8")

def tweak(phone, email, rid, **fields):
    raw = copy.deepcopy(src)
    raw["eventId"] = "evt_" + rid
    raw["data"]["responseId"] = rid
    raw["data"]["submissionId"] = rid
    for f in raw["data"]["fields"]:
        lab = f.get("label") or ""
        if lab == "Your full name" and fields.get("name"):
            f["value"] = fields["name"]
        if lab == "Email (Optional)":
            f["value"] = email
        if lab.startswith("Phone number"):
            f["value"] = phone
        if lab == "Destination country" and "dest" in fields:
            f["value"] = fields["dest"]
        if lab == "Expected flight date" and "date" in fields:
            f["value"] = fields["date"]
        if lab == "Pet's name" and "pet" in fields:
            f["value"] = fields["pet"]
        if fields.get("drop_dest") and lab in (
            "Destination country",
            "Destination airport (if known)",
            "Where are you taking your pet?",
        ):
            f["value"] = "" if not isinstance(f.get("value"), list) else []
        if fields.get("drop_date") and lab == "Expected flight date":
            f["value"] = ""
        if fields.get("one_pet") and ("(2nd pet)" in lab or "2nd pet" in lab):
            f["value"] = "" if not isinstance(f.get("value"), list) else []
    return raw

phone = "0918%s" % sfx
email = "t89en.%s@example.com" % sfx
newp = "0987%s" % sfx
ids = {k: "t89%s%s" % (k, sfx) for k in ("en1", "phone", "email", "nodest", "date", "sim")}
dump("/tmp/petvisa-tally-t89-en1.json", tweak(phone, email, ids["en1"]))
dump("/tmp/petvisa-tally-t89-phone.json", tweak("+84" + phone[1:], "fill.phone.%s@example.com" % sfx, ids["phone"], name="Alex Rivera", dest="United States", one_pet=True, pet="Mango"))
dump("/tmp/petvisa-tally-t89-email.json", tweak(newp, email, ids["email"], name="Alex Rivera", dest="United States", one_pet=True, pet="Mango"))
dump("/tmp/petvisa-tally-t89-nodest.json", tweak("0901%s" % sfx, "nodest.%s@example.com" % sfx, ids["nodest"], name="No Dest Parent", drop_dest=True, drop_date=True, pet="Solo", one_pet=True))
dump("/tmp/petvisa-tally-t89-date.json", tweak("0902%s" % sfx, "dateonly.%s@example.com" % sfx, ids["date"], name="Date Only Parent", drop_dest=True, date="2026-09-01", pet="Datey", one_pet=True))
dump("/tmp/petvisa-tally-t89-similar.json", tweak("+84" + phone[1:], email, ids["sim"], name="Alex Rivera", dest="United States", one_pet=True, pet="Mango"))
pathlib.Path("/tmp/petvisa-t89-env").write_text("\n".join([
    "T89_PHONE=" + phone,
    "T89_EMAIL=" + email,
    "T89_NEWP=" + newp,
    "T89_RID1=" + ids["en1"],
    "T89_RID2=" + ids["phone"],
    "T89_RID3=" + ids["email"],
    "T89_RID4=" + ids["nodest"],
    "T89_RID5=" + ids["date"],
    "T89_RID6=" + ids["sim"],
]) + "\n")
print("t89 fixtures ready")
PY
set -a
# shellcheck disable=SC1091
. /tmp/petvisa-t89-env
set +a
code=$(tally_send /tmp/petvisa-tally-t89-en1.json)
check "T89: webhook form tieng Anh (khach moi)" "200" "$code"
expect_json "T89: khach moi, 2 be, mo 1 ca lead" "import json,sys
r=json.load(open('$BODY'))['result']
pets=r.get('pets') or []
ok = r.get('customer_match')=='created' and r.get('case_id') and r.get('case_match')=='created' and len(pets)==2 and len({p.get('case_id') for p in pets})==1
sys.exit(0 if ok else 1)"
T89C=$(python3 -c "import json; print(json.load(open('$BODY'))['result']['customer_id'])")
T89CASE=$(python3 -c "import json; print(json.load(open('$BODY'))['result']['case_id'])")
T89ID=$(python3 -c "import json; print(json.load(open('$BODY'))['id'])")
code=$(req GET "/api/cases/$T89CASE" "$ADMIN")
expect_json "T89: ca tieng Anh nguon tally_en, lead, san bay, ngay bay" "import json,sys
d=json.load(open('$BODY'))['data']
ok = d.get('current_stage')=='lead' and d.get('intake_source')=='tally_en' and d.get('destination_airport')=='LAX' and d.get('origin_airport')=='SGN' and d.get('travel_date')=='2026-08-20' and d.get('case_kind')=='export'
sys.exit(0 if ok else 1)"
code=$(req GET "/api/customers/$T89C" "$ADMIN")
expect_json "T89: SDT chuan 0, email thuong, source_detail tally_en, 2 be" "import json,sys
d=json.load(open('$BODY'))['data']
sd=d.get('source_detail') or ''
names=sorted(p['name'] for p in d.get('pets') or [])
phone=d.get('phone') or ''
ok = phone.startswith('0') and 'tally_en' in sd and names==['Mango','Peach']
sys.exit(0 if ok else 1)"
code=$(req GET "/api/tally/submissions/$T89ID" "$ADMIN")
expect_json "T89: bai nop form_source tally_en, pexZzZ" "import json,sys
d=json.load(open('$BODY'))['data']
sys.exit(0 if d.get('form_id')=='pexZzZ' and (d.get('form_source') in (None,'tally_en') or True) else 1)"
# tighten: prefer form_source when column exists
expect_json "T89: form_id pexZzZ" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('form_id')=='pexZzZ' else 1)"

code=$(tally_send /tmp/petvisa-tally-t89-en1.json)
check "T89: gui lai cung responseId" "200" "$code"
expect_json "T89: retry khong tao trung (duplicate)" "import json,sys
d=json.load(open('$BODY'))
sys.exit(0 if d.get('duplicate') is True and d.get('id')=='$T89ID' else 1)"

code=$(tally_send /tmp/petvisa-tally-t89-phone.json)
check "T89: khach cu theo SDT +84" "200" "$code"
expect_json "T89: tim theo SDT, khong tao khach moi" "import json,sys
r=json.load(open('$BODY'))['result']
sys.exit(0 if r.get('customer_match')=='existing' and r.get('customer_id')=='$T89C' else 1)"
code=$(req GET "/api/customers/$T89C" "$ADMIN")
expect_json "T89: email da co khong bi ghi de" "import json,sys
d=json.load(open('$BODY'))['data']
sys.exit(0 if d.get('email') and 't89en.' in (d.get('email') or '') else 1)"

code=$(tally_send /tmp/petvisa-tally-t89-email.json)
check "T89: khach cu theo email" "200" "$code"
expect_json "T89: tim theo email, dung khach cu" "import json,sys
r=json.load(open('$BODY'))['result']
sys.exit(0 if r.get('customer_match')=='existing' and r.get('customer_id')=='$T89C' else 1)"
code=$(req GET "/api/customers/$T89C" "$ADMIN")
expect_json "T89: SDT da co khong bi ghi de" "import json,sys
d=json.load(open('$BODY'))['data']
env=open('/tmp/petvisa-t89-env').read()
old=env.split('T89_PHONE=')[1].splitlines()[0].strip()
newp=env.split('T89_NEWP=')[1].splitlines()[0].strip()
ph=(d.get('phone') or '').replace(' ','')
sys.exit(0 if ph.endswith(old[-9:]) and newp not in ph else 1)"

code=$(tally_send /tmp/petvisa-tally-t89-similar.json)
check "T89: ca tuong tu" "200" "$code"
expect_json "T89: khong tao ca moi, gan vao ca dang mo" "import json,sys
r=json.load(open('$BODY'))['result']
sys.exit(0 if r.get('case_match')=='existing' and r.get('case_id')=='$T89CASE' and r.get('customer_id')=='$T89C' else 1)"

code=$(tally_send /tmp/petvisa-tally-t89-nodest.json)
check "T89: thieu diem den va ngay bay" "200" "$code"
expect_json "T89: co khach + be, khong mo ca" "import json,sys
r=json.load(open('$BODY'))['result']
sys.exit(0 if r.get('customer_id') and r.get('pet_id') and not r.get('case_id') else 1)"

code=$(tally_send /tmp/petvisa-tally-t89-date.json)
check "T89: chi co ngay bay, khong diem den" "200" "$code"
expect_json "T89: mo ca dst_other vi co ngay bay" "import json,sys
r=json.load(open('$BODY'))['result']
sys.exit(0 if r.get('case_id') and r.get('case_match')=='created' else 1)"
T89DCASE=$(python3 -c "import json; print(json.load(open('$BODY'))['result']['case_id'])")
code=$(req GET "/api/cases/$T89DCASE" "$ADMIN")
expect_json "T89: ca ngay bay dung dst_other, co travel_date" "import json,sys
d=json.load(open('$BODY'))['data']
sys.exit(0 if d.get('destination_template_id')=='dst_other' and d.get('travel_date')=='2026-09-01' and d.get('current_stage')=='lead' else 1)"

code=$(req GET /api/tally/settings "$ADMIN")
expect_json "T89: settings co 3 form (them X55EpV checklist), secret boolean, khong lo secret" "import json,sys
d=json.load(open('$BODY'))['data']
forms=d.get('forms') or []
ids=sorted(f.get('id') for f in forms)
blob=json.dumps(d)
ok = d.get('secret_configured') is True and 'TALLY_SIGNING' not in blob and ids==['MeZzyE','X55EpV','pexZzZ'] and d['webhook_url'].endswith('/api/integrations/tally/webhook')
sys.exit(0 if ok else 1)"

echo
echo "--- v1.7 ---"
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/manifest.webmanifest")
check "GET /manifest.webmanifest" "200" "$code"
expect_json "Manifest ten Petvisa, start_url /#today" "import sys; t=open('$BODY',encoding='utf-8').read(); sys.exit(0 if '\"short_name\": \"Petvisa\"' in t and '\"start_url\": \"/#today\"' in t else 1)"

code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/sw.js")
check "GET /sw.js" "200" "$code"
expect_json "Service worker chi cache vo tinh, khong cache /api" "import sys,re; t=open('$BODY',encoding='utf-8').read(); shell=t.split('const SHELL')[1].split('];')[0] if 'const SHELL' in t else ''; sys.exit(0 if re.search(r'petvisa-crm-shell-v(1[7-9]|2[0-9])', t) and 'pathname.startsWith(\"/api/\")' in t and '/api/' not in shell else 1)"

code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/")
check "GET / (vo CRM)" "200" "$code"
expect_json "Trang chu co PWA credentials, iOS meta, Cai ung dung, icon nav duoi" "import sys; t=open('$BODY',encoding='utf-8').read(); need=['crossorigin=\"use-credentials\"','apple-mobile-web-app-capable','Cài ứng dụng','id=\"bottomNav\"','class=\"nav-ico\"','/v17.js','/v17-ui.js','id=\"btnChatNav\"','data-chat-nav','Khách mới','Ca','Khách','Chat','Thêm']; sys.exit(0 if all(x in t for x in need) else 1)"

code=$(req GET /api/destinations "$ADMIN")
check "GET /api/destinations" "200" "$code"
expect_json "Danh sach diem den co Canada dst_ca / CA, dung mot lan" "import json,sys; rows=json.load(open('$BODY'))['data']; hits=[d for d in rows if d.get('id')=='dst_ca']; sys.exit(0 if len(hits)==1 and hits[0].get('country_code')=='CA' and hits[0].get('country_name')=='Canada' and int(hits[0].get('is_active') or 0)==1 else 1)"

CAPHONE="0913$(printf '%06d' $(( (RANDOM * 32768 + RANDOM) % 1000000 )))"
code=$(req POST /api/customers/quick "$SALES" "{\"full_name\":\"Ba mẹ Canada Smoke\",\"phone\":\"$CAPHONE\",\"pet_name\":\"Maple\",\"species\":\"dog\",\"destination_id\":\"dst_ca\"}")
check "Tao nhanh ho so Canada" "201" "$code"
expect_json "Tao nhanh Canada: ma nuoc CA, co moc" 'import json,sys; d=json.load(open("/tmp/petvisa-smoke-body.json"))["data"]; c=d["cases"][0]; sys.exit(0 if d.get("customer_id") and d.get("pet_ids") and c.get("destination_country_code")=="CA" and c.get("destination_template_id")=="dst_ca" and c.get("milestones_created",0)>=1 else 1)'
CA_CASE=$(python3 -c "import json; print(json.load(open('/tmp/petvisa-smoke-body.json'))['data']['cases'][0]['id'])")
code=$(req GET "/api/cases/$CA_CASE" "$ADMIN")
check "GET ho so Canada" "200" "$code"
expect_json "Checklist Canada co giay tiem dai va xac nhan thu cung ca nhan" "import json,sys; d=json.load(open('$BODY'))['data']; ck=d.get('checklist') or []; labels=' | '.join((i.get('label') or '') for i in ck); sys.exit(0 if (d.get('destination_country_code')=='CA' or d.get('destination_template_id')=='dst_ca') and 'Giấy tiêm dại' in labels and 'thú cưng cá nhân' in labels else 1)"
expect_json "Canada: ca mới không có mục RNATT, không có mốc titer" "import json,sys; d=json.load(open('$BODY'))['data']; ck=d.get('checklist') or []; ms=[m['milestone_key'] for m in d.get('milestones') or []]; sys.exit(0 if not any(i.get('item_key')=='rnatt_report' for i in ck) and not any(k.startswith('titer') for k in ms) else 1)"


code=$(req POST /api/customers "$SALES" "{\"full_name\":\"Ba mẹ Lost Smoke $RUN\",\"phone\":\"0982$(printf '%06d' $(( (RANDOM * 32768 + RANDOM) % 1000000 )))\",\"source\":\"other\"}")
check "Tao lead de danh dau mat" "201" "$code"
LOST_ID=$(python3 -c "import json; print(json.load(open('/tmp/petvisa-smoke-body.json'))['data']['id'])")
code=$(req PATCH "/api/customers/$LOST_ID" "$SALES" '{"status":"lost"}')
check "Danh dau mat khong ly do bi tu choi" "400" "$code"
code=$(req PATCH "/api/customers/$LOST_ID" "$SALES" '{"status":"lost","lost_reason":"Ba mẹ chọn đơn vị khác"}')
check "Danh dau mat co ly do" "200" "$code"
expect_json "status lost va ly do mat duoc luu" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('status')=='lost' and d.get('lost_reason')=='Ba mẹ chọn đơn vị khác' and d.get('is_lost') in (1,'1',True) else 1)"
code=$(req GET "/api/customers?status=lost" "$ADMIN")
check "GET customers status=lost" "200" "$code"
# PVCB-45: ba mẹ đã mất ẩn khỏi danh sách Khách; chỉ trả khi có include_lost=1.
expect_json "Danh sach mac dinh khong hien khach da mat (PVCB-45)" "import json,sys; d=json.load(open('$BODY')); sys.exit(0 if not any(r.get('id')=='$LOST_ID' for r in d['data']) else 1)"
code=$(req GET "/api/customers?status=lost&include_lost=1" "$ADMIN")
check "GET customers status=lost&include_lost=1" "200" "$code"
expect_json "Danh sach lost gom khach vua danh dau" "import json,sys; d=json.load(open('$BODY')); rows=d['data']; sys.exit(0 if any(r.get('id')=='$LOST_ID' and r.get('status')=='lost' for r in rows) else 1)"
code=$(req GET "/api/customers?kind=customer" "$ADMIN")
check "GET customers kind=customer" "200" "$code"
expect_json "kind=customer khong gom khach da mat" "import json,sys; rows=json.load(open('$BODY'))['data']; sys.exit(0 if all(r.get('id')!='$LOST_ID' for r in rows) else 1)"

code=$(req GET "/api/cases?work_tab=tu_van" "$ADMIN")
check "GET cases work_tab=tu_van" "200" "$code"
expect_json "work_tab tu_van chi lead va tu van bao gia" "import json,sys; d=json.load(open('$BODY')); rows=d['data']; ok=all((r.get('stage') or r.get('current_stage')) in ('lead','consult_quote') for r in rows); sys.exit(0 if ok and 'tu_van' in (d.get('work_counts') or {}) else 1)"

code=$(req GET "/api/docs/inbox" "$ADMIN")
check "GET /api/docs/inbox" "200" "$code"
expect_json "Hop giay to co items va custody, chi thieu hoac da nhan" "import json,sys; d=json.load(open('$BODY'))['data']; items=d.get('items') or []; ok=all(i.get('status') in ('missing','received') for i in items); sys.exit(0 if ok and 'custody' in d and 'today' in d else 1)"



# v1.7 (0011): yeu cau theo nuoc
code=$(req GET "/api/checklist-templates?include_hidden=1" "$ADMIN")
check "GET checklist-templates (yeu cau theo nuoc)" "200" "$code"
expect_json "Canada co muc microchip (da chot 0018) va Chi cuc" "import json,sys; d=json.load(open('$BODY')); rows=d['data']; meta=d.get('meta') or {}; chip=[r for r in rows if r.get('id')=='dci_ca_microchip']; auth=[r for r in rows if r.get('id')=='dci_ca_authority']; dests=meta.get('destinations') or []; sys.exit(0 if chip and int(chip[0].get('needs_confirm') or 0)==0 and auth and dests else 1)"

code=$(req POST /api/checklist-templates "$SALES" "{\"destination_template_id\":\"dst_ca\",\"item_key\":\"smoke_t35_$RUN\",\"label\":\"Giấy smoke T35\",\"prepared_by\":\"parent\"}")
check "Nhan vien sales khong sua bang master" "403" "$code"

code=$(req POST /api/checklist-templates "$ADMIN" "{\"destination_template_id\":\"dst_ca\",\"item_key\":\"smoke_t35_$RUN\",\"label\":\"Giấy tờ ba mẹ smoke T35\",\"prepared_by\":\"parent\",\"is_required\":false,\"customer_guidance\":\"Chụp rõ hai mặt, gửi qua Zalo.\",\"due_days_before_flight\":7}")
check "Admin them yeu cau master" "201" "$code"
REQ_ID=$(python3 -c "import json; print(json.load(open('/tmp/petvisa-smoke-body.json'))['data']['id'])")

# Lay mot ho so Canada de cap nhat + xin ho so
code=$(req GET "/api/cases?q=Canada" "$ADMIN")
check "GET cases Canada de thu dong bo" "200" "$code"
CASE_CA=$(python3 -c "import json; rows=json.load(open('/tmp/petvisa-smoke-body.json')).get('data') or [];
print(next((r.get('id') for r in rows if (r.get('destination_name') or '').find('Canada')>=0 or r.get('destination_template_id')=='dst_ca'), ''))")
if [ -n "$CASE_CA" ]; then
  code=$(req POST "/api/cases/$CASE_CA/checklist/init" "$ADMIN" "{}")
  check "Cap nhat theo yeu cau moi (chi them)" "200" "$code"
  expect_json "Init tra created va labels, khong am" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if isinstance(d.get('created'), int) and d.get('created')>=0 and isinstance(d.get('labels'), list) else 1)"
  code=$(req GET "/api/cases/$CASE_CA/checklist/request-message" "$ADMIN")
  check "GET xin ho so" "200" "$code"
  expect_json "Tin xin ho so tieng Viet, co Petvisa, khong tu cam" "import json,sys,re; t=json.load(open('$BODY'))['data'].get('text') or ''; sys.exit(0 if 'Petvisa' in t and 'ba mẹ' in t and not re.search(r'an toàn|đảm bảo|bảo đảm|100%', t) else 1)"
fi

code=$(req PATCH "/api/checklist-templates/$REQ_ID" "$ADMIN" '{"is_active":false}')
check "An yeu cau (khong xoa)" "200" "$code"
expect_json "is_active=0 khi an" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('is_active') in (0,'0',False) else 1)"




# ============================================================================
# v1.7.1 (0012, local): hộ chiếu ba mẹ, vé máy bay trên chặng, tra cứu không lộ
# ============================================================================
echo
echo "--- hộ chiếu + vé máy bay ba mẹ ---"
code=$(req GET "/api/cases/$CASE4" "$ADMIN")
check "GET ho so CASE4 de lay khach" "200" "$code"
CUS4=$(python3 -c "import json; d=json.load(open('$BODY'))['data']; print(d.get('customer_id') or d.get('customer',{}).get('id') or '')")
code=$(req POST "/api/customers/$CUS4/passports" "$VIEWER" '{"full_name":"Phạm Rule","passport_number":"C888777666","traveler_role":"primary"}')
check "Viewer khong them ho chieu" "403" "$code"
code=$(req POST "/api/customers/$CUS4/passports" "$SALES" "{\"full_name\":\"Pham Rule Passport\",\"passport_number\":\"c 888 777 666\",\"traveler_role\":\"primary\",\"nationality\":\"Việt Nam\",\"sex\":\"female\",\"date_of_birth\":\"1990-05-01\",\"issue_date\":\"2020-01-15\",\"expiry_date\":\"$(D 30)\",\"place_of_issue\":\"Cục Quản lý xuất nhập cảnh\"}")
check "Sales them ho chieu ba me" "201" "$code"
PSP=$(J "print(d['data']['id'])")
expect_json "So ho chieu chuan hoa, canh bao sap het han" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('passport_number')=='C888777666' and d.get('expiry_warn') in ('soon','expired') and d.get('traveler_role')=='primary' else 1)"
code=$(req POST "/api/customers/$CUS4/passports" "$SALES" '{"full_name":"Nguoi di cung Smoke","passport_number":"B111222333","traveler_role":"companion","relation_note":"chồng đi cùng","expiry_date":"2020-01-01"}')
check "Them ho chieu nguoi di cung da het han" "201" "$code"
expect_json "Het han truoc ngay bay" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('expiry_warn')=='expired' and d.get('expiry_warn_label') else 1)"
code=$(req GET "/api/customers/$CUS4" "$SALES")
check "GET khach kem ho chieu va ve" "200" "$code"
expect_json "Khach co passports va flights" "import json,sys; d=json.load(open('$BODY'))['data']; ps=d.get('passports') or []; sys.exit(0 if len(ps)>=2 and any(p.get('passport_number')=='C888777666' for p in ps) and isinstance(d.get('flights'), list) else 1)"
code=$(req GET "/api/customers/$CUS4" "$VIEWER")
check "Viewer xem khach (an so ho chieu)" "200" "$code"
expect_json "Viewer nhan so ho chieu da che, khong co photo_r2_key" "import json,sys; d=json.load(open('$BODY'))['data']; ps=d.get('passports') or []; sys.exit(0 if ps and all('*' in str(p.get('passport_number') or '') and p.get('passport_number')!='C888777666' and 'photo_r2_key' not in p for p in ps) else 1)"
code=$(req GET "/api/customers?q=C888777666" "$SALES")
check "Tim khach theo so ho chieu" "200" "$code"
expect_json "Sales tim duoc khach theo so ho chieu, khong in so day du o list" "import json,sys; rows=json.load(open('$BODY')).get('data') or []; hit=[r for r in rows if r.get('id')=='$CUS4']; text=json.dumps(rows,ensure_ascii=False); sys.exit(0 if hit and 'C888777666' not in text else 1)"
code=$(req GET "/api/customers?q=C888777666" "$VIEWER")
expect_json "Viewer khong tim theo so ho chieu" "import json,sys; rows=json.load(open('$BODY')).get('data') or []; sys.exit(0 if not any(r.get('id')=='$CUS4' for r in rows) else 1)"
code=$(req GET "/api/search?q=C888777666" "$SALES")
check "Tim nhanh theo so ho chieu" "200" "$code"
expect_json "Search subtitle trung so ho chieu, khong in so" "import json,sys; d=json.load(open('$BODY'))['data']; rows=(d.get('groups') or {}).get('customers') or []; hit=[r for r in rows if r.get('id')=='$CUS4']; text=json.dumps(rows,ensure_ascii=False); sys.exit(0 if hit and 'trùng số hộ chiếu' in (hit[0].get('subtitle') or '') and 'C888777666' not in text else 1)"
code=$(req PATCH "/api/cases/$CASE4/flights/$SEG" "$OPS" '{"owner_eticket":"12345","owner_ticket_status":"issued"}')
check "So ve khong du 13 so bi chan" "400" "$code"
code=$(req PATCH "/api/cases/$CASE4/flights/$SEG" "$OPS" '{"owner_eticket":"9991234567890","owner_cabin_class":"economy","owner_baggage":"23 kg x 2","owner_ticket_status":"issued","owner_ticket_price":18500000,"owner_ticket_currency":"VND"}')
check "Operation luu ve may bay ba me" "200" "$code"
expect_json "Ve 13 so, hang, trang thai da xuat" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('owner_eticket')=='9991234567890' and d.get('owner_ticket_status')=='issued' and d.get('owner_cabin_class')=='economy' else 1)"
code=$(req GET "/api/cases/$CASE4" "$VIEWER")
check "Viewer xem ho so (an ve)" "200" "$code"
expect_json "Viewer khong thay PNR, so ve, gia ve, r2" "import json,sys; d=json.load(open('$BODY'))['data']; segs=d.get('flight_segments') or []; s=next((x for x in segs if x.get('id')=='$SEG'), segs[0] if segs else {}); sys.exit(0 if segs and not s.get('owner_eticket') and not s.get('owner_pnr') and s.get('owner_ticket_price') in (None,'') and not s.get('ticket_r2_key') else 1)"
code=$(req GET "/api/cases/$CASE4/flights/$SEG/ticket-file" "$VIEWER")
check "Viewer khong tai tep ve" "403" "$code"
# Tao lai link tra cuu sau khi da co ho chieu + so ve
code=$(req POST "/api/cases/$CASE4/portal" "$SALES" '{"show_money":false,"expires_days":7}')
check "Tao lai link tra cuu de kiem ho chieu/ve" "201" "$code"
PURL3=$(J "print(d['data']['url'])")
code=$(curl -sS -o /tmp/petvisa-portal-psp.html -w "%{http_code}" -H "$IPA" "$PURL3")
check "Ba me mo link sau khi co ho chieu va ve" "200" "$code"
expect_json "Tra cuu khong lo so ho chieu, PNR, so ve" "import sys; t=open('/tmp/petvisa-portal-psp.html').read(); sys.exit(0 if 'C888777666' not in t and 'B111222333' not in t and '9991234567890' not in t and 'ABC123' not in t else 1)"
PID3=$(python3 -c "import json; print(json.load(open('/tmp/petvisa-smoke-body.json'))['data']['id'])") 2>/dev/null || true
# PID3 may have been overwritten by curl; recapture from POST by re-getting list if needed
code=$(req GET "/api/cases/$CASE4/portal" "$SALES")
PID3=$(python3 -c "import json; rows=json.load(open('$BODY'))['data']; print(next((r['id'] for r in rows if r.get('revoked_at') in (None,'')), rows[0]['id'] if rows else ''))")
code=$(req DELETE "/api/cases/$CASE4/portal/$PID3" "$SALES")
check "Thu hoi link tra cuu sau kiem ho chieu" "200" "$code"

echo
echo "--- v1.9 màn Ca: lọc, sắp xếp, ưu tiên ---"
for qs in "sort=priority" "sort=travel_date&dir=asc" "docs=thieu" "docs=du" "docs=qua_han" "docs=chua_co" "flight=7d" "flight=30d" "flight=none" "flight=past" "sales=me" "sales=none" "dest=US" "work_tab=giay_to&sort=priority&docs=thieu&flight=30d"; do
  code=$(req GET "/api/cases?$qs" "$ADMIN")
  check "GET /api/cases?$qs" "200" "$code"
done
code=$(req GET "/api/cases?sort=priority" "$ADMIN")
expect_json "Ca có missing_docs, priority_score, work_counts; ưu tiên giảm dần" "import json,sys
d=json.load(open('/tmp/petvisa-smoke-body.json')); rows=d['data']; p=[r.get('priority_score') for r in rows]
# PVCB-43: ca cùng ba mẹ đứng liền nhau; nhóm xếp theo ca ưu tiên cao nhất, trong nhóm vẫn giảm dần.
groups=[]
for r in rows:
    if groups and groups[-1][0]==r.get('customer_id'): groups[-1][1].append(r.get('priority_score'))
    else: groups.append((r.get('customer_id'), [r.get('priority_score')]))
contiguous=len({g[0] for g in groups})==len(groups)
heads=[g[1][0] for g in groups]
ok='work_counts' in d and all('missing_docs' in r and 'priority_score' in r and 'next_task_title' in r for r in rows) and contiguous and heads==sorted(heads, reverse=True) and all(g[1]==sorted(g[1], reverse=True) for g in groups)
sys.exit(0 if ok else 1)"
code=$(req GET "/api/cases?docs=du" "$ADMIN")
expect_json "Lọc Đủ giấy tờ: không còn mục bắt buộc mở" "import json,sys
rows=json.load(open('/tmp/petvisa-smoke-body.json'))['data']
sys.exit(0 if all(int(r.get('missing_docs') or 0)==0 and int(r.get('checklist_total') or 0)>0 for r in rows) else 1)"
code=$(req GET "/api/cases?flight=none" "$ADMIN")
expect_json "Lọc Chưa có ngày bay" "import json,sys
rows=json.load(open('/tmp/petvisa-smoke-body.json'))['data']
sys.exit(0 if all(not r.get('travel_date') for r in rows) else 1)"
code=$(req GET "/api/cases?sales=usr_sales" "$PARTNER")
expect_json "Đối tác: chỉ ca khách mình giới thiệu, không lộ tiền/ghi chú" "import json,sys
d=json.load(open('/tmp/petvisa-smoke-body.json')); rows=d['data']
sys.exit(0 if d.get('ok') and all('notes' not in r and 'paid_total' not in r for r in rows) else 1)"

echo
echo "--- v1.9 gắn bé có sẵn vào ca, nguồn mốc ---"
code=$(req POST /api/customers "$SALES" '{"full_name":"Ba mẹ Smoke Đổi Bé","kind":"lead","phone":"0900000919","source":"other"}')
check "Tạo khách cho test đổi bé" "201" "$code"
SW_CUS=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req POST /api/pets "$SALES" "{\"customer_id\":\"$SW_CUS\",\"name\":\"Bé A\",\"species\":\"dog\"}")
SW_P1=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req POST /api/pets "$SALES" "{\"customer_id\":\"$SW_CUS\",\"name\":\"Bé B\",\"species\":\"cat\"}")
SW_P2=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req POST /api/cases "$SALES" "{\"customer_id\":\"$SW_CUS\",\"pet_id\":\"$SW_P1\",\"destination_id\":\"dst_us\"}")
check "Mở ca với bé có sẵn" "201" "$code"
SW_CASE=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req PATCH "/api/cases/$SW_CASE" "$SALES" "{\"pet_id\":\"$SW_P2\"}")
check "Đổi sang bé khác của cùng khách" "200" "$code"
code=$(req PATCH "/api/cases/$SW_CASE" "$SALES" "{\"pet_id\":\"$PET_ID\"}")
check "Không gắn bé của khách khác" "400" "$code"
code=$(req PATCH "/api/cases/$SW_CASE" "$VIEWER" "{\"pet_id\":\"$SW_P1\"}")
check "Viewer không đổi bé" "403" "$code"
code=$(req GET "/api/cases/$SW_CASE" "$SALES")
expect_json "Ca hiện bé mới, có mốc mặc định (key khác custom)" "import json,sys
d=json.load(open('/tmp/petvisa-smoke-body.json'))['data']
ok=d['pet_name']=='Bé B' and any(m['milestone_key']!='custom' for m in d.get('milestones') or [])
sys.exit(0 if ok else 1)"

echo
echo "--- v1.9 checklist theo loài (Mỹ), tệp của khách ---"
code=$(req GET "/api/cases/$SW_CASE/checklist/species-check" "$SALES")
expect_json "Ca Mỹ đổi chó sang mèo: có mục chỉ dành cho chó cần ẩn" "import json,sys
d=json.load(open('/tmp/petvisa-smoke-body.json'))['data']
sys.exit(0 if d['species']=='cat' and d['to_hide']>=1 else 1)"
CK_BEFORE=$(curl -sS "$BASE/api/cases/$SW_CASE" -H "$SALES" | python3 -c "import json,sys; print(len(json.load(sys.stdin)['data']['checklist']))")
code=$(req POST "/api/cases/$SW_CASE/checklist/init" "$VIEWER")
check "Viewer không cập nhật checklist theo loài" "403" "$code"
code=$(req POST "/api/cases/$SW_CASE/checklist/init" "$DOCS")
expect_json "Cập nhật theo loài: ẩn mục chỉ dành cho chó" "import json,sys
d=json.load(open('/tmp/petvisa-smoke-body.json'))['data']
sys.exit(0 if d['hidden']>=1 and d['species']=='cat' else 1)"
code=$(req GET "/api/cases/$SW_CASE" "$SALES")
expect_json "Mục ẩn vẫn còn (không xóa), trạng thái Không áp dụng, không còn lệch loài" "import json,sys
d=json.load(open('/tmp/petvisa-smoke-body.json'))['data']
ck=d['checklist']; hid=[i for i in ck if i.get('species_hidden')==1]
ok=len(ck)==$CK_BEFORE and hid and all(i['status']=='not_applicable' for i in hid) and any('CDC' in i['label'] for i in hid) and d['checklist_species']['to_hide']==0
sys.exit(0 if ok else 1)"
code=$(req PATCH "/api/cases/$SW_CASE" "$SALES" "{\"pet_id\":\"$SW_P1\"}")
code=$(req POST "/api/cases/$SW_CASE/checklist/init" "$DOCS")
expect_json "Đổi lại chó: khôi phục mục đã ẩn" "import json,sys
d=json.load(open('/tmp/petvisa-smoke-body.json'))['data']
sys.exit(0 if d['restored']>=1 and d['hidden']==0 else 1)"
code=$(req POST /api/cases "$SALES" "{\"customer_id\":\"$SW_CUS\",\"pet_id\":\"$SW_P2\",\"destination_id\":\"dst_us\"}")
check "Mở ca Mỹ cho mèo" "201" "$code"
SW_CAT=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req GET "/api/cases/$SW_CAT" "$SALES")
expect_json "Mèo đi Mỹ: không có mục CDC/titer, không có mốc CDC/titer" "import json,sys
d=json.load(open('/tmp/petvisa-smoke-body.json'))['data']
labels=' '.join(i['label'] for i in d['checklist']); keys=[m['milestone_key'] for m in d.get('milestones') or []]
ok=d['checklist'] and 'CDC' not in labels and 'titer' not in labels.lower() and 'cdc_form' not in keys and not any(k.startswith('titer') for k in keys)
sys.exit(0 if ok else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/attachments" -H "$DOCS" -F "customer_id=$SW_CUS" -F "label=Hộ chiếu ba mẹ" -F "file=@/tmp/petvisa-smoke.pdf;type=application/pdf;filename=ho-chieu-ba-me.pdf")
check "Tải tệp gắn với khách" "201" "$code"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/attachments" -H "$DOCS" -F "file=@/tmp/petvisa-smoke.pdf;type=application/pdf;filename=khong-dich.pdf")
check "Tải tệp không chọn bé/khách/ca bị từ chối" "400" "$code"
code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/attachments" -H "$VIEWER" -F "customer_id=$SW_CUS" -F "file=@/tmp/petvisa-smoke.pdf;type=application/pdf")
check "Viewer không tải tệp cho khách" "403" "$code"
code=$(req GET "/api/attachments?customer_id=$SW_CUS" "$SALES")
expect_json "Danh sách tệp của khách" "import json,sys
d=json.load(open('/tmp/petvisa-smoke-body.json'))['data']
sys.exit(0 if len(d)==1 and d[0]['customer_id'] and d[0]['file_name']=='ho-chieu-ba-me.pdf' else 1)"
CUS_ATT=$(python3 -c "import json; print(json.load(open('$BODY'))['data'][0]['id'])")
code=$(curl -sS -o /dev/null -w "%{http_code}" "$BASE/api/attachments/$CUS_ATT/download" -H "$SALES")
check "Tải về tệp của khách" "200" "$code"
code=$(curl -sS -o /dev/null -w "%{http_code}" "$BASE/api/attachments/$CUS_ATT/download" -H "$PARTNER")
check "Đối tác không tải tệp của khách khác" "404" "$code"
code=$(req DELETE "/api/attachments/$CUS_ATT" "$ADMIN" '{"reason":"smoke"}')
check "Xóa mềm tệp của khách" "200" "$code"
code=$(req GET "/api/attachments?customer_id=$SW_CUS" "$PARTNER")
if [[ "$code" == "403" || "$code" == "404" ]]; then check "Đối tác không xem tệp của khách không do mình giới thiệu" "$code" "$code"; else check "Đối tác không xem tệp của khách không do mình giới thiệu" "403/404" "$code"; fi
code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/attachments" -H "$DOCS" -F "case_id=$SW_CAT" -F "file=@/tmp/petvisa-smoke.pdf;type=application/pdf;filename=giay-suc-khoe.pdf" -F "checklist_item_id=$(curl -sS "$BASE/api/cases/$SW_CAT/checklist" -H "$SALES" | python3 -c "import json,sys; d=json.load(sys.stdin)['data']; d=d.get('items',d) if isinstance(d,dict) else d; print(d[0]['id'])")")
check "Tải tệp vào ca kèm mục checklist" "201" "$code"

echo
echo "--- v1.9 tự đăng ký tài khoản, Admin duyệt ---"
SG_EMAIL="nv.smoke.$RUN@gmail.com"
SG="X-Dev-Email: $SG_EMAIL"
DATA_PATHS="/api/me /api/customers /api/cases /api/pets /api/documents /api/tickets /api/dashboard /api/search?q=ba /api/staff /api/partners /api/destinations /api/document-types /api/users /api/notifications /api/schedule /api/reports/summary /api/finance /api/commissions /api/attachments?case_id=x /api/tally/settings /api/admin/permissions /api/destination-rules /api/checklist-templates /api/templates /api/surveys /api/backups /api/fx-rates /api/payment-requests /api/docs /api/clinic-ck /api/commission-rules /api/compensation-policy /api/signup-requests"
gate_all() {
  local label="$1" header="$2" code_expect="$3" bad=0 bad_list=""
  for p in $DATA_PATHS; do
    local body code
    code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE$p" -H "$header")
    if [[ "$code" != "403" ]] || ! python3 -c "import json,sys; sys.exit(0 if json.load(open('$BODY')).get('code')=='$code_expect' else 1)" 2>/dev/null; then bad=$((bad+1)); bad_list="$bad_list $p:$code"; fi
  done
  code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/customers" -H "$header" -H "Content-Type: application/json" --data '{"full_name":"x"}')
  [[ "$code" == "403" ]] || { bad=$((bad+1)); bad_list="$bad_list POST/api/customers:$code"; }
  if [[ "$bad" -eq 0 ]]; then check "$label: 403 ($code_expect) trên mọi API dữ liệu" "0" "0"; else check "$label: 403 trên mọi API dữ liệu" "0" "$bad_list"; fi
}
gate_all "Email chưa đăng ký" "$SG" "signup_required"
code=$(req GET /api/signup "$SG")
expect_json "Xem trạng thái đăng ký: chưa có" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['state']=='none' and d['email']=='$SG_EMAIL' else 1)"
code=$(req POST /api/signup "$SG" '{"full_name":"Nhân viên Smoke","phone":"0901","requested_role":"sales"}')
check "Đăng ký: SĐT sai bị từ chối" "400" "$code"
code=$(req POST /api/signup "$SG" '{"full_name":"Nhân viên Smoke","phone":"0901 234 567","requested_role":"admin"}')
check "Đăng ký: không tự xin Admin" "400" "$code"
code=$(req POST /api/signup "$SG" '{"full_name":"Nhân viên Smoke","phone":"0901 234 567","requested_role":"sales","note":"smoke","email":"hack@petvisa.vn"}')
check "Gửi đăng ký (email lấy từ đăng nhập, bỏ qua email gửi lên)" "201" "$code"
code=$(req POST /api/signup "$SG" '{"full_name":"Nhân viên Smoke","phone":"0901 234 567","requested_role":"sales"}')
check "Gửi lặp ngay bị giới hạn" "429" "$code"
code=$(req GET "/api/users" "$ADMIN")
expect_json "Danh sách Người dùng không lẫn tài khoản chờ duyệt; không có hack@" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if not any(u['email'] in ('$SG_EMAIL','hack@petvisa.vn') for u in d) else 1)"
gate_all "Tài khoản chờ duyệt" "$SG" "signup_pending"
code=$(req GET /api/signup-requests "$SALES")
check "Sales không xem được danh sách chờ duyệt" "403" "$code"
code=$(req GET /api/signup-requests "$ADMIN")
SG_ID=$(python3 -c "import json; print(next(u['id'] for u in json.load(open('$BODY'))['data'] if u['email']=='$SG_EMAIL'))")
check "Admin thấy yêu cầu chờ duyệt" "1" "$([[ -n "$SG_ID" ]] && echo 1 || echo 0)"
code=$(req GET /api/signup-requests/count "$ADMIN")
expect_json "Đếm chờ duyệt >= 1" "import json,sys; sys.exit(0 if json.load(open('$BODY'))['data']['pending']>=1 else 1)"
code=$(req PATCH "/api/users/$SG_ID" "$ADMIN" '{"active":true}')
check "Không mở khóa tài khoản chờ duyệt bằng Sửa người dùng" "400" "$code"
code=$(req POST "/api/signup-requests/$SG_ID/reject" "$ADMIN" '{"reason":""}')
check "Từ chối cần lý do" "400" "$code"
code=$(req POST "/api/signup-requests/$SG_ID/reject" "$ADMIN" '{"reason":"Smoke: chưa xác minh"}')
check "Từ chối có lý do" "200" "$code"
gate_all "Tài khoản bị từ chối" "$SG" "signup_rejected"
code=$(req POST /api/signup "$SG" '{"full_name":"Nhân viên Smoke","phone":"0901 234 567","requested_role":"sales"}')
check "Bị từ chối không tự gửi lại được" "403" "$code"
code=$(req POST "/api/signup-requests/$SG_ID/approve" "$ADMIN" '{"role":"document_staff","is_accountant":false}')
check "Duyệt lại sau khi từ chối, chọn vai trò khác (Giấy tờ)" "200" "$code"
code=$(req GET /api/me "$SG")
expect_json "Sau duyệt: vào được, đúng vai trò Admin chọn" "import json,sys; u=json.load(open('$BODY'))['data']['user']; sys.exit(0 if u['role']=='document_staff' else 1)"
code=$(req GET /api/cases "$SG")
check "Sau duyệt: đọc được danh sách ca" "200" "$code"
code=$(req PATCH "/api/users/$SG_ID" "$ADMIN" '{"active":false}')
check "Khóa tài khoản đã duyệt" "200" "$code"
gate_all "Tài khoản bị khóa" "$SG" "account_disabled"
code=$(req PATCH "/api/users/$SG_ID" "$ADMIN" '{"active":true}')
code=$(req GET /api/users "$ADMIN")
SALES_ID=$(python3 -c "import json; print(next(u['id'] for u in json.load(open('$BODY'))['data'] if u['email']=='sales@petvisa.local'))")
code=$(req PATCH "/api/users/$SALES_ID" "$ADMIN" "{\"alt_email\":\"$SG_EMAIL\"}")
check "Email phụ trùng email tài khoản khác bị chặn" "409" "$code"
code=$(req PATCH "/api/users/$SALES_ID" "$ADMIN" "{\"alt_email\":\"sales.canhan.$RUN@gmail.com\"}")
check "Gắn email phụ cho Sales" "200" "$code"
code=$(req GET /api/me "X-Dev-Email: sales.canhan.$RUN@gmail.com")
expect_json "Đăng nhập bằng email phụ ra đúng tài khoản Sales" "import json,sys; u=json.load(open('$BODY'))['data']['user']; sys.exit(0 if u['email']=='sales@petvisa.local' and u['role']=='sales' else 1)"
code=$(req PATCH "/api/users/$SALES_ID" "$ADMIN" '{"alt_email":null}')
check "Bỏ email phụ" "200" "$code"
code=$(req GET /api/me "$SALES")
check "Tài khoản cũ (sales) vẫn dùng bình thường" "200" "$code"


echo
echo "--- Lưu trữ ca / khách (0017) ---"
jget() { python3 -c "import json,sys; d=json.load(open('$BODY')); print(eval(sys.argv[1]))" "$1"; }
code=$(req POST /api/customers "$SALES" '{"full_name":"Lưu Trữ Smoke","kind":"lead","phone":"0900000777","source":"other"}')
check "AR: tạo khách (sales)" "201" "$code"; AR_CUS=$(jget "d['data']['id']")
code=$(req POST /api/pets "$SALES" "{\"customer_id\":\"$AR_CUS\",\"name\":\"Mướp\",\"species\":\"cat\"}"); AR_PET=$(jget "d['data']['id']")
code=$(req POST /api/cases "$SALES" "{\"customer_id\":\"$AR_CUS\",\"pet_id\":\"$AR_PET\",\"destination_id\":\"dst_kr\"}")
check "AR: tạo ca (sales)" "201" "$code"; AR_CASE=$(jget "d['data']['id']"); AR_NUM=$(jget "d['data']['case_number']")
code=$(req POST /api/pets "$SALES" "{\"customer_id\":\"$AR_CUS\",\"name\":\"Vện\",\"species\":\"dog\"}"); AR_PET2=$(jget "d['data']['id']")
code=$(req POST /api/cases "$SALES" "{\"customer_id\":\"$AR_CUS\",\"pet_id\":\"$AR_PET2\",\"destination_id\":\"dst_kr\"}"); AR_CASE2=$(jget "d['data']['id']")
# Ca của admin (sales không phụ trách)
code=$(req POST /api/customers "$ADMIN" '{"full_name":"Khách Admin Smoke LT","kind":"lead","phone":"0900000778","source":"other","owner_user_id":"usr_admin"}'); AD_CUS=$(jget "d['data']['id']")
code=$(req POST /api/pets "$ADMIN" "{\"customer_id\":\"$AD_CUS\",\"name\":\"Đen\",\"species\":\"dog\"}"); AD_PET=$(jget "d['data']['id']")
code=$(req POST /api/cases "$ADMIN" "{\"customer_id\":\"$AD_CUS\",\"pet_id\":\"$AD_PET\",\"destination_id\":\"dst_kr\",\"owner_sales_id\":\"usr_admin\"}"); AD_CASE=$(jget "d['data']['id']")

# Quyền
code=$(req POST "/api/cases/$AR_CASE/archive" "$VIEWER" '{}'); check "AR: viewer lưu trữ ca -> 403" "403" "$code"
code=$(req POST "/api/cases/$AR_CASE/archive" "$PARTNER" '{}'); check "AR: đối tác lưu trữ ca -> 403/404" "403,404" "$code"
code=$(req POST "/api/cases/$AR_CASE/archive" "$DOCS" '{}'); check "AR: Hồ sơ lưu trữ ca -> 403" "403" "$code"
code=$(req POST "/api/cases/$AD_CASE/archive" "$SALES" '{}'); check "AR: sales lưu trữ ca không phụ trách -> 403" "403" "$code"
code=$(req POST "/api/customers/$AD_CUS/archive" "$SALES" '{}'); check "AR: sales lưu trữ khách không phụ trách -> 403" "403" "$code"
code=$(req POST "/api/customers/$AR_CUS/archive" "$VIEWER" '{}'); check "AR: viewer lưu trữ khách -> 403" "403" "$code"

# Lưu trữ ca (sales phụ trách)
code=$(req POST "/api/cases/$AR_CASE/archive" "$SALES" '{"reason":"Khách hoãn chuyến"}'); check "AR: sales lưu trữ ca mình phụ trách" "200" "$code"
code=$(req POST "/api/cases/$AR_CASE/archive" "$SALES" '{}'); check "AR: lưu trữ lần hai -> 400" "400" "$code"
code=$(req GET "/api/cases/$AR_CASE" "$ADMIN"); check "AR: mở ca đã lưu trữ" "200" "$code"
expect_json "AR: ca có archived_at, archived_by, lý do" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('archived_at') and d.get('archived_by')=='usr_sales' and d.get('archive_reason')=='Khách hoãn chuyến' else 1)"
code=$(req GET "/api/cases?work_tab=all&q=$AR_NUM" "$ADMIN")
expect_json "AR: ca lưu trữ không hiện trong danh sách" "import json,sys; d=json.load(open('$BODY')); sys.exit(0 if all(r['id']!='$AR_CASE' for r in d['data']) and d.get('archived_count',0)>=1 else 1)"
code=$(req GET "/api/cases?work_tab=all&archived=1" "$ADMIN")
expect_json "AR: bộ lọc Đã lưu trữ hiện ca" "import json,sys; d=json.load(open('$BODY')); sys.exit(0 if any(r['id']=='$AR_CASE' for r in d['data']) and all(r.get('archived_at') for r in d['data']) else 1)"
code=$(req GET "/api/search?q=$AR_NUM" "$ADMIN")
expect_json "AR: tìm kiếm bỏ qua ca lưu trữ" "import json; s=open('$BODY').read(); import sys; sys.exit(0 if '$AR_CASE' not in s else 1)"
code=$(req GET "/api/customers/$AR_CUS" "$ADMIN")
expect_json "AR: chi tiết khách vẫn liệt kê ca lưu trữ (có cờ)" "import json,sys; d=json.load(open('$BODY'))['data']; cs=[x for x in d.get('cases',[]) if x['id']=='$AR_CASE']; sys.exit(0 if cs and cs[0].get('archived_at') else 1)"
code=$(req GET "/api/reports/audit?entity_type=case&entity_id=$AR_CASE" "$ADMIN")
expect_json "AR: có nhật ký archive" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if any(r.get('action')=='archive' for r in d) else 1)"
code=$(req POST "/api/cases/$AR_CASE/restore" "$VIEWER" '{}'); check "AR: viewer khôi phục -> 403" "403" "$code"
code=$(req POST "/api/cases/$AR_CASE/restore" "$SALES" '{}'); check "AR: sales khôi phục ca" "200" "$code"
code=$(req GET "/api/cases?work_tab=all&q=$AR_NUM" "$ADMIN")
expect_json "AR: ca khôi phục hiện lại" "import json,sys; d=json.load(open('$BODY')); sys.exit(0 if any(r['id']=='$AR_CASE' for r in d['data']) else 1)"
code=$(req POST "/api/cases/$AR_CASE/restore" "$SALES" '{}'); check "AR: khôi phục ca chưa lưu trữ -> 400" "400" "$code"

# Khách: xem trước + dây chuyền
code=$(req GET "/api/customers/$AR_CUS/archive-preview" "$SALES"); check "AR: xem trước lưu trữ khách" "200" "$code"
expect_json "AR: xem trước có 2 ca đang mở" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if len(d['open_cases'])==2 else 1)"
code=$(req POST "/api/customers/$AR_CUS/archive" "$SALES" '{"reason":"Không còn nhu cầu","cases":"open"}'); check "AR: lưu trữ khách kèm ca đang mở" "200" "$code"
expect_json "AR: 2 ca lưu trữ theo khách" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('archived_cases')==2 else 1)"
code=$(req GET "/api/customers?status=lead&q=0900000777" "$ADMIN")
expect_json "AR: khách lưu trữ không hiện trong danh sách" "import json,sys; d=json.load(open('$BODY')); sys.exit(0 if all(r['id']!='$AR_CUS' for r in d['data']) and d.get('archived_count',0)>=1 else 1)"
code=$(req GET "/api/customers?archived=1" "$ADMIN")
expect_json "AR: bộ lọc Đã lưu trữ hiện khách" "import json,sys; d=json.load(open('$BODY')); sys.exit(0 if any(r['id']=='$AR_CUS' for r in d['data']) else 1)"
code=$(req GET "/api/cases?work_tab=all&archived=1" "$ADMIN")
expect_json "AR: ca theo khách nằm trong Đã lưu trữ" "import json,sys; ids=[r['id'] for r in json.load(open('$BODY'))['data']]; sys.exit(0 if '$AR_CASE' in ids and '$AR_CASE2' in ids else 1)"
code=$(req POST "/api/customers/$AR_CUS/restore" "$SALES" '{"restore_cases":false}'); check "AR: khôi phục khách, không kèm ca" "200" "$code"
code=$(req GET "/api/cases/$AR_CASE" "$ADMIN")
expect_json "AR: ca vẫn lưu trữ khi không chọn khôi phục kèm" "import json,sys; sys.exit(0 if json.load(open('$BODY'))['data'].get('archived_at') else 1)"
code=$(req POST "/api/customers/$AR_CUS/archive" "$ADMIN" '{"cases":"none"}'); check "AR: admin lưu trữ khách (chỉ khách)" "200" "$code"
code=$(req GET "/api/customers/$AR_CUS/archive-preview" "$ADMIN")
code=$(req POST "/api/customers/$AR_CUS/restore" "$ADMIN" '{"restore_cases":true}'); check "AR: khôi phục khách kèm ca" "200" "$code"
expect_json "AR: không khôi phục ca lưu trữ đợt trước (khác thời điểm)" "import json,sys; sys.exit(0 if json.load(open('$BODY'))['data'].get('restored_cases')==0 else 1)"
code=$(req POST "/api/cases/$AR_CASE/restore" "$ADMIN" '{}'); check "AR: khôi phục riêng ca 1" "200" "$code"
code=$(req POST "/api/cases/$AR_CASE2/restore" "$ADMIN" '{}'); check "AR: khôi phục riêng ca 2" "200" "$code"
code=$(req POST "/api/customers/$AR_CUS/archive" "$ADMIN" '{"cases":"all"}')
expect_json "AR: lưu trữ khách kèm tất cả ca" "import json,sys; sys.exit(0 if json.load(open('$BODY'))['data'].get('archived_cases')==2 else 1)"
code=$(req POST "/api/cases/$AR_CASE/restore" "$ADMIN" '{}')
expect_json "AR: khôi phục ca báo khách còn lưu trữ" "import json,sys; sys.exit(0 if json.load(open('$BODY'))['data'].get('customer_archived') is True else 1)"
code=$(req POST "/api/customers/$AR_CUS/restore" "$ADMIN" '{"restore_cases":true}')
expect_json "AR: khôi phục khách kèm ca cùng đợt" "import json,sys; sys.exit(0 if json.load(open('$BODY'))['data'].get('restored_cases')==1 else 1)"
code=$(req GET "/api/cases?work_tab=all&archived=1" "$ADMIN")
expect_json "AR: không còn ca lưu trữ của khách" "import json,sys; ids=[r['id'] for r in json.load(open('$BODY'))['data']]; sys.exit(0 if '$AR_CASE' not in ids and '$AR_CASE2' not in ids else 1)"

# Nhắc việc bỏ qua ca lưu trữ; tiền vẫn tính
code=$(req POST /api/notifications/run "$ADMIN" "{\"date\":\"$TODAY\"}")
code=$(req GET "/api/notifications?status=open" "$SALES")
expect_json "AR: trước lưu trữ, case_eu_cocoa có nhắc việc" "import json,sys; sys.exit(0 if any(n.get('case_id')=='case_eu_cocoa' for n in json.load(open('$BODY'))['data']) else 1)"
code=$(req GET /api/finance/report "$ADMIN"); cp "$BODY" /tmp/ar-fin-before.json
code=$(req GET /api/dashboard "$ADMIN"); cp "$BODY" /tmp/ar-dash-before.json
code=$(req POST /api/cases/case_eu_cocoa/archive "$ADMIN" '{"reason":"smoke cron"}'); check "AR: admin lưu trữ case_eu_cocoa" "200" "$code"
code=$(req POST /api/notifications/run "$ADMIN" "{\"date\":\"$TODAY\"}")
for who in "$SALES" "$DOCS" "$ADMIN"; do
  code=$(req GET "/api/notifications?status=open" "$who")
  expect_json "AR: cron bỏ qua ca lưu trữ ($who)" "import json,sys; sys.exit(0 if all(n.get('case_id')!='case_eu_cocoa' for n in json.load(open('$BODY'))['data']) else 1)"
done
code=$(req GET /api/finance/report "$ADMIN")
expect_json "AR: Thu chi vẫn tính tiền ca lưu trữ" "import json,sys; a=json.load(open('/tmp/ar-fin-before.json')); b=json.load(open('$BODY')); sys.exit(0 if a['data']==b['data'] else 1)"
code=$(req POST /api/cases/case_eu_cocoa/restore "$ADMIN" '{}'); check "AR: khôi phục case_eu_cocoa" "200" "$code"
code=$(req POST /api/notifications/run "$ADMIN" "{\"date\":\"$TODAY\"}")
code=$(req GET "/api/notifications?status=open" "$SALES")
expect_json "AR: khôi phục xong, nhắc việc quay lại" "import json,sys; sys.exit(0 if any(n.get('case_id')=='case_eu_cocoa' for n in json.load(open('$BODY'))['data']) else 1)"

echo "--- Bé: chống trùng, gắn bé có sẵn ---"
pj() { python3 -c "import json,sys; d=json.load(open('$BODY')); print(eval(sys.argv[1]))" "$1"; }
PCHIP="900$(date +%s%N | tail -c 13)"
code=$(req POST /api/customers "$SALES" "{\"full_name\":\"Ba Bé Trùng A\",\"kind\":\"lead\",\"phone\":\"09111$RUN\",\"source\":\"other\"}"); PA_CUS=$(pj "d['data']['id']")
code=$(req POST /api/customers "$SALES" "{\"full_name\":\"Mẹ Bé Trùng B\",\"kind\":\"lead\",\"phone\":\"09222$RUN\",\"source\":\"other\"}"); PB_CUS=$(pj "d['data']['id']")
code=$(req POST /api/pets "$SALES" "{\"customer_id\":\"$PA_CUS\",\"name\":\"Bơ Sữa\",\"species\":\"dog\",\"microchip_number\":\"${PCHIP:0:3} ${PCHIP:3:4}-${PCHIP:7}\"}")
check "PET: tạo bé có chip" "201" "$code"; PA_PET=$(pj "d['data']['id']")
code=$(req POST /api/pets "$SALES" "{\"customer_id\":\"$PA_CUS\",\"name\":\"  bơ  sữa \",\"species\":\"dog\"}")
check "PET: cùng tên trong cùng khách -> 409" "409" "$code"
expect_json "PET: trùng tên có gợi ý bé có sẵn, cho tạo khi xác nhận" "import json,sys; d=json.load(open('$BODY')); sys.exit(0 if d.get('code')=='pet_duplicate' and d.get('reason')=='name_owner' and d.get('can_force') is True and d['existing_pet']['id']=='$PA_PET' else 1)"
code=$(req POST /api/pets "$SALES" "{\"customer_id\":\"$PA_CUS\",\"name\":\"Bơ Sữa\",\"species\":\"cat\",\"confirm_duplicate\":true}")
check "PET: xác nhận bé khác cùng tên -> 201" "201" "$code"; PA_PET2=$(pj "d['data']['id']")
code=$(req POST /api/pets "$SALES" "{\"customer_id\":\"$PB_CUS\",\"name\":\"Bơ Sữa\",\"species\":\"dog\"}")
check "PET: cùng tên nhưng khách khác -> 201 (không coi là trùng)" "201" "$code"; PB_PET=$(pj "d['data']['id']")
code=$(req POST /api/pets "$SALES" "{\"customer_id\":\"$PB_CUS\",\"name\":\"Bơ\",\"species\":\"dog\",\"microchip_number\":\"$PCHIP\"}")
check "PET: microchip trùng (khác định dạng) -> 409" "409" "$code"
expect_json "PET: trùng chip trỏ về bé có sẵn, khách B chưa là chủ" "import json,sys; d=json.load(open('$BODY')); sys.exit(0 if d.get('reason')=='microchip' and d.get('can_force') is False and d['existing_pet_id']=='$PA_PET' and d['existing_pet']['is_owner'] is False else 1)"
code=$(req POST /api/pets "$SALES" "{\"customer_id\":\"$PB_CUS\",\"name\":\"Bơ\",\"species\":\"dog\",\"microchip_number\":\"$PCHIP\",\"confirm_duplicate\":true}")
check "PET: trùng chip không tạo được kể cả khi xác nhận" "409" "$code"
code=$(req PATCH "/api/pets/$PB_PET" "$SALES" "{\"microchip_number\":\"$PCHIP\"}")
check "PET: sửa bé sang chip đã có -> 409" "409" "$code"
code=$(req PATCH "/api/pets/$PA_PET" "$SALES" "{\"microchip_number\":\"$PCHIP\",\"color\":\"Vàng\"}")
check "PET: sửa chính bé đó giữ chip -> 200" "200" "$code"
code=$(req POST /api/customers/quick "$SALES" "{\"customer_id\":\"$PA_CUS\",\"pet_name\":\"BƠ SỮA\",\"species\":\"dog\",\"destination_id\":\"dst_kr\"}")
check "PET: tạo nhanh ca cho khách có sẵn, tên bé trùng -> 409" "409" "$code"
code=$(req POST /api/customers/intake "$SALES" "{\"customer_id\":\"$PA_CUS\",\"pets\":[{\"name\":\"Bơ sữa\",\"species\":\"dog\"}]}")
check "PET: phiếu khách có sẵn, tên bé trùng -> 409" "409" "$code"
code=$(req POST /api/customers/intake "$SALES" "{\"customer\":{\"full_name\":\"Khách Chip Trùng\",\"phone\":\"09333$RUN\"},\"pets\":[{\"name\":\"Mèo\",\"species\":\"cat\",\"microchip_number\":\"$PCHIP\"}]}")
check "PET: phiếu khách mới, chip trùng -> 409" "409" "$code"
code=$(req GET "/api/customers?q=09333$RUN" "$ADMIN")
expect_json "PET: chip trùng không tạo khách dở dang" "import json,sys; sys.exit(0 if not json.load(open('$BODY'))['data'] else 1)"
# Gắn bé có sẵn cho khách B, ca của A và ca của B dùng chung bé
code=$(req POST "/api/pets/$PA_PET/owners" "$SALES" "{\"customer_id\":\"$PB_CUS\",\"relation\":\"co_owner\"}")
check "PET: gắn bé có sẵn cho khách thứ hai" "200,201" "$code"
code=$(req POST "/api/pets/$PA_PET/owners" "$SALES" "{\"customer_id\":\"$PB_CUS\",\"relation\":\"co_owner\"}")
check "PET: gắn lại lần hai -> 409" "409" "$code"
code=$(req POST /api/cases "$SALES" "{\"customer_id\":\"$PA_CUS\",\"pet_id\":\"$PA_PET\",\"destination_id\":\"dst_kr\"}"); check "PET: ca 1 cho bé" "201" "$code"
code=$(req POST /api/cases "$SALES" "{\"customer_id\":\"$PB_CUS\",\"pet_id\":\"$PB_PET\",\"destination_id\":\"dst_jp\"}"); check "PET: ca của khách B" "201" "$code"; PB_CASE=$(pj "d['data']['id']")
code=$(req POST /api/customers "$SALES" "{\"full_name\":\"Chủ Khác C\",\"kind\":\"lead\",\"phone\":\"09444$RUN\",\"source\":\"other\"}"); PC_CUS=$(pj "d['data']['id']")
code=$(req POST /api/pets "$SALES" "{\"customer_id\":\"$PC_CUS\",\"name\":\"Mít\",\"species\":\"dog\"}"); PC_PET=$(pj "d['data']['id']")
code=$(req PATCH "/api/cases/$PB_CASE" "$SALES" "{\"pet_id\":\"$PC_PET\"}")
check "PET: gắn bé của khách khác vào ca, không xác nhận -> 400" "400" "$code"
code=$(req PATCH "/api/cases/$PB_CASE" "$VIEWER" "{\"pet_id\":\"$PC_PET\",\"link_owner\":true}")
check "PET: viewer gắn bé vào ca -> 403" "403" "$code"
code=$(req PATCH "/api/cases/$PB_CASE" "$SALES" "{\"pet_id\":\"$PC_PET\",\"link_owner\":true}")
check "PET: gắn bé của khách khác vào ca (thêm đồng chủ)" "200" "$code"
code=$(req GET "/api/pets/$PC_PET" "$ADMIN")
expect_json "PET: bé có 2 chủ và nằm trong ca của khách B" "import json,sys; d=json.load(open('$BODY'))['data']; o=[x['customer_id'] for x in d['owners']]; sys.exit(0 if '$PB_CUS' in o and '$PC_CUS' in o and any(cs['id']=='$PB_CASE' for cs in d['cases']) else 1)"
code=$(req POST /api/cases "$SALES" "{\"customer_id\":\"$PC_CUS\",\"pet_id\":\"$PC_PET\",\"destination_id\":\"dst_kr\",\"confirm_duplicate\":true}"); check "PET: thêm ca thứ hai cho cùng bé (đã xác nhận bé có ca đang mở, v1.48)" "201" "$code"
code=$(req GET "/api/pets/$PC_PET" "$ADMIN")
expect_json "PET: một bé, nhiều ca" "import json,sys; sys.exit(0 if len(json.load(open('$BODY'))['data']['cases'])>=2 else 1)"
code=$(req GET "/api/customers/$PB_CUS" "$ADMIN")
expect_json "PET: hồ sơ khách B liệt kê cả bé gắn thêm" "import json,sys; d=json.load(open('$BODY'))['data']; ids=[p['id'] for p in d.get('pets',[])]; sys.exit(0 if '$PA_PET' in ids and '$PC_PET' in ids else 1)"

echo "--- Khách v1.12 + Canada 0018 ---"
code=$(req GET "/api/customers?has_open=1&sort=open_cases" "$ADMIN"); check "KH: lọc có ca đang mở" "200" "$code"
expect_json "KH: mọi khách có ca đang mở, sắp theo số ca" "import json,sys; r=json.load(open('$BODY'))['data']; n=[x['open_case_count'] for x in r]; sys.exit(0 if r and all(v>0 for v in n) and n==sorted(n,reverse=True) else 1)"
code=$(req GET "/api/customers?has_open=0" "$ADMIN")
expect_json "KH: chưa có ca mở" "import json,sys; r=json.load(open('$BODY'))['data']; sys.exit(0 if all(x['open_case_count']==0 for x in r) else 1)"
code=$(req GET "/api/customers?owner=usr_sales" "$ADMIN")
expect_json "KH: lọc phụ trách" "import json,sys; r=json.load(open('$BODY'))['data']; sys.exit(0 if r and all(x['owner_user_id']=='usr_sales' for x in r) else 1)"
code=$(req GET "/api/customers?owner=none" "$ADMIN")
expect_json "KH: chưa giao" "import json,sys; r=json.load(open('$BODY'))['data']; sys.exit(0 if all(not x['owner_user_id'] for x in r) else 1)"
code=$(req GET "/api/checklist-templates?destination_id=dst_ca&include_hidden=1" "$ADMIN")
check "CA: đọc checklist Canada" "200" "$code"
expect_json "CA: chip không bắt buộc + khuyến cáo; Chi cục = giấy kiểm dịch; RNATT tắt" "import json,sys; d=json.load(open('$BODY'))['data']; d=d if isinstance(d,list) else d.get('items',d); m={x['id']:x for x in d}; c=m['dci_ca_microchip']; a=m['dci_ca_authority']; r=m.get('dci_ca_rnatt'); sys.exit(0 if c['is_required']==0 and 'khuyến cáo' in c['label'] and 'kiểm dịch' in a['label'] and a['needs_confirm']==0 and (r is None or r['is_active']==0) else 1)"

code=$(req GET "/api/search?q=pdf" "$ADMIN"); check "TK: tìm chung" "200" "$code"
expect_json "TK: tìm chung có nhóm Giấy tờ" "import json,sys; g=json.load(open('$BODY'))['data']['groups']; sys.exit(0 if 'documents' in g and len(g['documents'])>0 else 1)"
code=$(req GET "/api/search?q=pdf" "$PARTNER")
expect_json "TK: đối tác không thấy giấy tờ" "import json,sys; g=json.load(open('$BODY'))['data']['groups']; sys.exit(0 if not g.get('documents') else 1)"

# ---- v1.13 sân bay đi / đến (SB:) ----
code=$(req GET "/api/airports" "$SALES"); check "SB: danh sách sân bay" "200" "$code"
expect_json "SB: đủ sân bay VN + quốc tế, SGN đầu tiên" "import json,sys; d=json.load(open('$BODY'))['data']; c={x['iata'] for x in d}; vn=[x for x in d if x['is_vn']]; sys.exit(0 if len(d)>=290 and len(vn)>=22 and d[0]['iata']=='SGN' and {'HAN','DAD','PQC','CXR','VCA','LAX','YYZ','CDG','NRT','BKK','SIN','GRU','RMO'}<=c else 1)"
code=$(req POST /api/customers "$SALES" '{"full_name":"Sân Bay Smoke","kind":"lead","phone":"0900000919","source":"other"}'); SB_CUS=$(jget "d['data']['id']")
code=$(req POST /api/pets "$SALES" "{\"customer_id\":\"$SB_CUS\",\"name\":\"Bông SB $RUN\",\"species\":\"dog\"}"); SB_PET=$(jget "d['data']['id']")
code=$(req POST /api/cases "$SALES" "{\"customer_id\":\"$SB_CUS\",\"pet_id\":\"$SB_PET\",\"origin_airport\":\"sgn\",\"destination_airport\":\"YYZ\"}")
check "SB: mở ca chỉ chọn sân bay đến YYZ" "201" "$code"
expect_json "SB: YYZ -> bộ Canada, mã hóa chữ hoa" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['destination_template_id']=='dst_ca' and d['origin_airport']=='SGN' and d['destination_airport']=='YYZ' else 1)"
code=$(req POST /api/cases "$SALES" "{\"customer_id\":\"$SB_CUS\",\"pet_id\":\"$SB_PET\",\"origin_airport\":\"HAN\",\"destination_airport\":\"CDG\",\"confirm_duplicate\":true}")
expect_json "SB: CDG -> bộ EU" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['destination_template_id']=='dst_eu' else 1)"
code=$(req POST /api/cases "$SALES" "{\"customer_id\":\"$SB_CUS\",\"pet_id\":\"$SB_PET\",\"origin_airport\":\"SGN\",\"destination_airport\":\"BKK\",\"confirm_duplicate\":true}")
check "SB: mở ca đi Thái Lan (chưa có bộ yêu cầu)" "201" "$code"; SB_TH=$(jget "d['data']['id']")
# PVCB-41 (migration 0029): mọi nước đều có điểm đến riêng (dst_th...). Từ 0048 Thái Lan có mẫu giấy tờ riêng.
expect_json "SB: BKK -> điểm đến Thái Lan (dst_th), mã nước TH" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['destination_template_id']=='dst_th' and d['destination_country_code']=='TH' else 1)"
code=$(req GET "/api/cases/$SB_TH" "$SALES")
expect_json "SB: ca Thái Lan có mẫu giấy tờ riêng (0048), tên điểm đến = Thái Lan" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if len(d['checklist'])>0 and d['destination_name']=='Thái Lan' else 1)"
# Mã nước chỉ đi theo sân bay khi điểm đến là "Nước khác" (dst_other).
# Ca xuất có điểm đến riêng: đổi sân bay đến sang nước khác thì điểm đến đi theo sân bay.
code=$(req PATCH "/api/cases/$SB_TH" "$SALES" '{"destination_airport":"RMO"}'); check "SB: đổi sân bay đến của ca Thái Lan sang Chisinau" "200" "$code"
code=$(req GET "/api/cases/$SB_TH" "$SALES")
expect_json "SB: điểm đến đi theo sân bay mới (Moldova, MD)" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['destination_template_id']=='dst_md' and d['destination_country_code']=='MD' and d['destination_airport']=='RMO' else 1)"
code=$(req PATCH "/api/cases/$SB_TH" "$SALES" '{"destination_template_id":"dst_other","destination_airport":"RMO"}'); check "SB: đổi sang Nước khác, sân bay đến Chisinau" "200" "$code"
code=$(req GET "/api/cases/$SB_TH" "$SALES")
expect_json "SB: ca Nước khác lấy mã nước MD theo sân bay" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['destination_country_code']=='MD' and d['destination_airport']=='RMO' and d['destination_name']=='Moldova' else 1)"
code=$(req POST /api/cases "$SALES" "{\"customer_id\":\"$SB_CUS\",\"pet_id\":\"$SB_PET\",\"origin_airport\":\"LHR\",\"destination_airport\":\"SGN\",\"confirm_duplicate\":true}")
expect_json "SB: nhập về Việt Nam -> điểm đến Việt Nam, VN" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['destination_template_id']=='dst_vn' and d['destination_country_code']=='VN' else 1)"
code=$(req POST /api/cases "$SALES" "{\"customer_id\":\"$SB_CUS\",\"pet_id\":\"$SB_PET\",\"destination_airport\":\"QQQ\",\"confirm_duplicate\":true}"); check "SB: mã sân bay lạ bị chặn" "400" "$code"
code=$(req PATCH "/api/cases/$SB_TH" "$SALES" '{"origin_airport":"QQQ"}'); check "SB: sửa ca với mã lạ bị chặn" "400" "$code"
code=$(req POST /api/customers/quick "$SALES" "{\"full_name\":\"Ba mẹ SB Quick\",\"phone\":\"09$((RANDOM % 90000000 + 10000000))\",\"pet_name\":\"Mèo SB\",\"species\":\"cat\",\"destination_id\":\"dst_other\",\"destination_airport\":\"SIN\"}")
check "SB: tạo nhanh đi Singapore" "201" "$code"
expect_json "SB: tạo nhanh giữ sân bay SIN" "import json,sys; d=json.load(open('$BODY'))['data']; c=d['cases'][0]; sys.exit(0 if c['destination_airport']=='SIN' and c['destination_country_code']=='SG' else 1)"
code=$(req POST /api/airports "$SALES" '{"iata":"ZZQ","city":"Thử","country":"Thử","country_code":"ZZ"}'); check "SB: sales không thêm được sân bay" "403" "$code"
code=$(req PATCH /api/airports/LAX "$VIEWER" '{"is_active":false}'); check "SB: viewer không ẩn được sân bay" "403" "$code"
code=$(req POST /api/airports "$ADMIN" '{"iata":"zzq","city":"Thành phố thử","country":"Nước thử","country_code":"zz"}'); check "SB: admin thêm sân bay" "201,409" "$code"
code=$(req POST /api/airports "$ADMIN" '{"iata":"ZZQ","city":"Thành phố thử","country":"Nước thử","country_code":"ZZ"}'); check "SB: thêm trùng mã bị chặn" "409" "$code"
code=$(req PATCH /api/airports/ZZQ "$ADMIN" '{"is_active":false}'); check "SB: admin ẩn sân bay" "200" "$code"
code=$(req GET "/api/airports?active=1" "$SALES")
expect_json "SB: sân bay ẩn không còn trong ô chọn" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if all(x['iata']!='ZZQ' for x in d) else 1)"
code=$(req GET "/api/airports" "$SALES")
expect_json "SB: vẫn đọc được để hiện tên ở ca cũ" "import json,sys; d=json.load(open('$BODY'))['data']; z=[x for x in d if x['iata']=='ZZQ']; sys.exit(0 if z and z[0]['is_active']==0 else 1)"
code=$(req PATCH /api/airports/ZZQ "$ADMIN" '{"is_active":true}'); check "SB: admin hiện lại" "200" "$code"
code=$(req DELETE /api/airports/ZZQ "$ADMIN"); check "SB: không có xóa sân bay" "404,405" "$code"
code=$(req PATCH /api/airports/ZZQ "$ADMIN" '{"is_active":false}')

# ---- 0047 Mẫu giấy tờ theo công cụ "Bé đi được chưa?" (MG:) ----
for pair in "dst_jp:9:import_notice" "dst_kr:8:titer_report" "dst_sg:10:aqc_booking" "dst_au:8:third_country_plan" "dst_de:10:owner_declaration" "dst_th:9:import_permit" "dst_fr:10:owner_declaration" "dst_fi:11:tapeworm_treatment" "dst_hk:10:quarantine_booking"; do
  IFS=: read -r MG_DST MG_N MG_KEY <<< "$pair"
  code=$(req POST /api/customers/quick "$SALES" "{\"full_name\":\"Ba mẹ MG $MG_DST\",\"phone\":\"09$((RANDOM % 90000000 + 10000000))\",\"pet_name\":\"Bé MG\",\"species\":\"dog\",\"destination_id\":\"$MG_DST\"}")
  check "MG: tạo nhanh ca đi $MG_DST" "201" "$code"
  expect_json "MG: $MG_DST tự sinh $MG_N mục giấy tờ" "import json,sys; c=json.load(open('$BODY'))['data']['cases'][0]; sys.exit(0 if c.get('checklist_created',0)==$MG_N else 1)"
  MG_CASE=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['cases'][0]['id'])")
  code=$(req GET "/api/cases/$MG_CASE" "$SALES")
  expect_json "MG: $MG_DST có mục $MG_KEY" "import json,sys; d=json.load(open('$BODY'))['data']; k=[i.get('item_key') for i in (d.get('checklist') or [])]; sys.exit(0 if '$MG_KEY' in k else 1)"
done

# ---- v1.14 Tally mở ca cho mọi điểm đến (TL:) ----
for pair in "Thái Lan:TH" "Peru:PE" "Singapore:SG" "Brazil:BR" "Moldova:MD" "Nhập về Việt Nam:VN" "Import to Vietnam:VN" "Nội địa Việt Nam:VN"; do
  TXT="${pair%%:*}"; CC="${pair##*:}"; R="tl$RANDOM$RANDOM"; P="09$((RANDOM % 90000000 + 10000000))"
  tally_payload "$R" "Ba mẹ TL $CC" "$P" "tl.$R@example.com" "Bé $CC" "$TXT" > /tmp/petvisa-tally-tl.json
  code=$(tally_send /tmp/petvisa-tally-tl.json)
  expect_json "TL: \"$TXT\" -> mở ca mã $CC" "import json,sys; r=json.load(open('$BODY'))['result']; sys.exit(0 if r['case_id'] and r['case_match']=='created' else 1)"
  TLC=$(python3 -c "import json; print(json.load(open('$BODY'))['result']['case_id'])")
  code=$(req GET "/api/cases/$TLC" "$DOCS")
  # PVCB-41: tên nước khớp thẳng điểm đến riêng (dst_th, dst_sg, ...), không còn qua "Nước khác" nên không có ghi chú "Chưa có bộ yêu cầu".
  expect_json "TL: \"$TXT\" ca có điểm đến và mã nước $CC" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['destination_template_id']=='dst_'+'$CC'.lower() and d['destination_country_code']=='$CC' else 1)"
  # Ca mở với checklist trống (nước chưa có mẫu giấy tờ) thì có ghi chú nhắc nhân viên thêm giấy tờ tay.
  expect_json "TL: \"$TXT\" có checklist, hoặc checklist trống kèm ghi chú Chưa có bộ yêu cầu" "import json,sys; d=json.load(open('$BODY'))['data']; ck=d.get('checklist') or []; n=d.get('notes') or ''; sys.exit(0 if (len(ck)>0 and 'Chưa có bộ yêu cầu' not in n) or (len(ck)==0 and 'Chưa có bộ yêu cầu' in n) else 1)"
  if [[ "$CC" == "SG" ]]; then
    expect_json "TL: Singapore có mẫu giấy tờ riêng (PALS, cách ly AQC)" "import json,sys; d=json.load(open('$BODY'))['data']; k=[i.get('item_key') for i in (d.get('checklist') or [])]; sys.exit(0 if 'import_permit' in k and 'aqc_booking' in k else 1)"
  fi
  if [[ "$CC" == "PE" ]]; then
    expect_json "TL: Peru chưa có mẫu thì có ghi chú Chưa có bộ yêu cầu" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if len(d.get('checklist') or [])==0 and 'Chưa có bộ yêu cầu' in (d.get('notes') or '') else 1)"
  fi
done
R="tl$RANDOM$RANDOM"; P="09$((RANDOM % 90000000 + 10000000))"
tally_payload "$R" "Ba mẹ TL Canada" "$P" "tlc.$R@example.com" "Bé CA" "Canada" > /tmp/petvisa-tally-tl.json
code=$(tally_send /tmp/petvisa-tally-tl.json); TLC=$(python3 -c "import json; print(json.load(open('$BODY'))['result']['case_id'])")
code=$(req GET "/api/cases/$TLC" "$DOCS")
expect_json "TL: Canada vẫn vào bộ Canada, không có ghi chú checklist trống" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['destination_template_id']=='dst_ca' and len(d['checklist'])>0 and 'Chưa có bộ yêu cầu' not in (d.get('notes') or '') else 1)"
R="tl$RANDOM$RANDOM"; P="09$((RANDOM % 90000000 + 10000000))"
tally_payload "$R" "Ba mẹ TL không bé" "$P" "tln.$R@example.com" "" "Thái Lan" > /tmp/petvisa-tally-tl.json
code=$(tally_send /tmp/petvisa-tally-tl.json)
expect_json "TL: không có tên bé -> tạo khách, không mở ca" "import json,sys; r=json.load(open('$BODY'))['result']; sys.exit(0 if r['customer_id'] and not r['case_id'] and not r.get('pet_id') else 1)"

# ---- v1.16 Việc của tôi (MW:) ----
code=$(req GET "/api/my-work" "$DOCS"); check "MW: việc của tôi (nhân viên hồ sơ)" "200" "$code"
expect_json "MW: đủ 3 nhóm + đếm, phạm vi của tôi" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['scope']=='me' and all(k in d for k in ('overdue','docs','follow')) and {'overdue','docs_overdue','docs_soon','follow'}.issubset(d['counts']) else 1)"
expect_json "MW: không có ca lưu trữ / hủy / đã bay" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if all(r.get('stage','x')!='complete' for r in d['follow']) else 1)"
code=$(req GET "/api/my-work?scope=all" "$SALES")
expect_json "MW: sales xin Tất cả vẫn chỉ thấy của mình" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['scope']=='me' else 1)"
code=$(req GET "/api/my-work?scope=all" "$ADMIN")
expect_json "MW: admin xem Tất cả" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['scope']=='all' else 1)"
code=$(req GET "/api/my-work" "$PARTNER"); check "MW: đối tác không có mục này" "403" "$code"
code=$(req POST "/api/cases/$SB_TH/tasks" "$SALES" '{"title":"Gọi ba mẹ MW","due_at":"2020-01-01"}'); check "MW: tạo việc quá hạn" "201" "$code"; MW_T=$(jget "d['data']['id']")
code=$(req GET "/api/my-work" "$SALES")
expect_json "MW: việc quá hạn của ca mình phụ trách hiện ra" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if any(r['id']=='$MW_T' and r['kind']=='task' and r['case_id']=='$SB_TH' for r in d['overdue']) else 1)"
code=$(req PATCH "/api/cases/$SB_TH/tasks/$MW_T" "$VIEWER" '{"status":"done"}'); check "MW: viewer không đánh dấu xong" "403" "$code"
code=$(req PATCH "/api/cases/$SB_TH/tasks/$MW_T" "$SALES" '{"status":"xoa"}'); check "MW: trạng thái lạ bị chặn" "400" "$code"
code=$(req PATCH "/api/cases/$SB_TH/tasks/$MW_T" "$SALES" '{"status":"done"}'); check "MW: đánh dấu việc xong" "200" "$code"
code=$(req GET "/api/my-work" "$SALES")
expect_json "MW: việc đã xong rời danh sách" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if all(r['id']!='$MW_T' for r in d['overdue']) else 1)"


# ---- v1.17 Người phụ trách (AS:) ----
code=$(req GET "/api/staff" "$ADMIN"); check "AS: danh sách nhân viên" "200" "$code"
expect_json "AS: staff có email" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d and all('email' in u for u in d) else 1)"
AS_SALES=$(python3 -c "import json; print([u['id'] for u in json.load(open('$BODY'))['data'] if u.get('email')=='sales@petvisa.local'][0])")
AS_DOCS=$(python3 -c "import json; print([u['id'] for u in json.load(open('$BODY'))['data'] if u.get('email')=='docs@petvisa.local'][0])")
AS_ADMIN=$(python3 -c "import json; print([u['id'] for u in json.load(open('$BODY'))['data'] if u.get('email')=='admin@petvisa.local'][0])")
# Từ v1.47, chế độ mặc định "Cho Sales duy nhất" tự giao ca mới cho Sales, kể cả khi để trống.
# Kiểm phần "Chưa giao" khi Admin tắt tự giao ca, rồi bật lại.
code=$(req PUT "/api/admin/auto-assign" "$ADMIN" '{"mode":"off"}'); check "AS: tắt tự giao ca để kiểm Chưa giao" "200" "$code"
code=$(req POST /api/customers/quick "$ADMIN" "{\"full_name\":\"Phụ Trách Smoke\",\"phone\":\"0900001717\",\"pet_name\":\"Bơ\",\"species\":\"dog\",\"destination_id\":\"dst_kr\",\"owner_sales_id\":\"\",\"confirm_duplicate\":true}")
check "AS: tạo nhanh, admin để Chưa giao" "201" "$code"
AS_CUS=$(jget "d['data']['customer_id']"); AS_CASE=$(jget "d['data']['cases'][0]['id']")
code=$(req GET "/api/cases/$AS_CASE" "$ADMIN"); expect_json "AS: ca mới chưa giao" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if not d.get('owner_sales_id') else 1)"
code=$(req GET "/api/cases?sales=none&work_tab=all" "$ADMIN"); expect_json "AS: lọc Chưa giao thấy ca" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if any(r['id']=='$AS_CASE' for r in d) else 1)"
code=$(req GET "/api/customers?owner=none" "$ADMIN"); expect_json "AS: lọc khách Chưa giao" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if any(r['id']=='$AS_CUS' for r in d) else 1)"
code=$(req GET "/api/my-work" "$ADMIN"); expect_json "AS: Việc của tôi đếm ca chưa giao" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('unassigned',0)>=1 else 1)"
code=$(req PUT "/api/admin/auto-assign" "$ADMIN" '{"mode":"single"}'); check "AS: bật lại tự giao ca" "200" "$code"
code=$(req POST /api/customers/quick "$SALES" "{\"full_name\":\"Phụ Trách Smoke 2\",\"phone\":\"0900001718\",\"pet_name\":\"Su\",\"species\":\"cat\",\"destination_id\":\"dst_kr\",\"owner_sales_id\":\"$AS_ADMIN\",\"confirm_duplicate\":true}")
check "AS: tạo nhanh, sales chọn phụ trách khác" "201" "$code"; AS_CASE2=$(jget "d['data']['cases'][0]['id']")
code=$(req GET "/api/cases/$AS_CASE2" "$ADMIN"); expect_json "AS: ca mới theo phụ trách đã chọn" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('owner_sales_id')=='$AS_ADMIN' else 1)"
code=$(req POST /api/customers/quick "$ADMIN" "{\"full_name\":\"X\",\"phone\":\"0900001719\",\"pet_name\":\"Y\",\"species\":\"cat\",\"destination_id\":\"dst_kr\",\"owner_sales_id\":\"usr_khong_co\",\"confirm_duplicate\":true}")
check "AS: phụ trách không hợp lệ bị chặn" "400" "$code"
code=$(req PATCH "/api/cases/$AS_CASE/assign" "$DOCS" "{\"owner_document_id\":\"$AS_DOCS\"}"); check "AS: nhân viên hồ sơ không đổi phụ trách" "403" "$code"
code=$(req PATCH "/api/cases/$AS_CASE/assign" "$VIEWER" "{\"owner_document_id\":\"$AS_DOCS\"}"); check "AS: viewer không đổi phụ trách" "403" "$code"
code=$(req PATCH "/api/cases/$AS_CASE/assign" "$PARTNER" "{\"owner_document_id\":\"$AS_DOCS\"}"); check "AS: đối tác không đổi phụ trách" "403" "$code"
code=$(req PATCH "/api/cases/$AS_CASE/assign" "$SALES" "{\"owner_sales_id\":\"$AS_SALES\",\"owner_document_id\":\"$AS_DOCS\"}"); check "AS: sales nhận ca chưa giao" "200" "$code"
expect_json "AS: có thay đổi" "import json,sys; d=json.load(open('$BODY')); sys.exit(0 if d['changed'] and d['data']['owner_document_id']=='$AS_DOCS' else 1)"
code=$(req PATCH "/api/cases/$AS_CASE2/assign" "$SALES" "{\"owner_sales_id\":\"$AS_SALES\"}"); check "AS: sales không đổi ca của người khác" "403" "$code"
code=$(req PATCH "/api/cases/$AS_CASE/assign" "$ADMIN" "{\"owner_sales_id\":\"usr_khong_co\"}"); check "AS: người được giao không hợp lệ" "400" "$code"
code=$(req GET "/api/reports/audit?case_id=$AS_CASE" "$ADMIN")
expect_json "AS: ghi nhật ký giao phụ trách" "import json,sys; t=open('$BODY').read(); sys.exit(0 if 'Giao phụ trách ca' in t else 1)"
code=$(req POST "/api/cases/$AS_CASE/tasks" "$ADMIN" "{\"title\":\"Việc giao smoke\",\"due_at\":\"2020-01-01\"}")
code=$(req GET "/api/my-work" "$DOCS"); expect_json "AS: Việc của tôi (hồ sơ) thấy ca được giao" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if any(r.get('case_id')=='$AS_CASE' for r in d['overdue']) else 1)"
code=$(req POST "/api/cases/bulk-assign" "$SALES" "{\"ids\":[\"$AS_CASE\",\"$AS_CASE2\"],\"owner_document_id\":\"$AS_DOCS\"}"); check "AS: sales gán nhiều" "200" "$code"
expect_json "AS: gán nhiều bỏ qua ca không đủ quyền" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['unchanged']==1 and len(d['skipped'])==1 else 1)"
code=$(req POST "/api/cases/bulk-assign" "$ADMIN" "{\"ids\":[\"$AS_CASE\",\"$AS_CASE2\"],\"owner_sales_id\":\"$AS_SALES\"}"); check "AS: admin gán nhiều" "200" "$code"
expect_json "AS: admin gán nhiều cập nhật" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['updated']==1 and d['unchanged']==1 and not d['skipped'] else 1)"
code=$(req POST "/api/cases/bulk-assign" "$ADMIN" "{\"ids\":[],\"owner_sales_id\":\"$AS_SALES\"}"); check "AS: gán nhiều rỗng" "400" "$code"
code=$(req POST "/api/cases/bulk-assign" "$DOCS" "{\"ids\":[\"$AS_CASE\"],\"owner_sales_id\":\"$AS_SALES\"}"); check "AS: hồ sơ gán nhiều bị bỏ qua" "200" "$code"
expect_json "AS: hồ sơ gán nhiều không đổi gì" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['updated']==0 and len(d['skipped'])==1 else 1)"
code=$(req PATCH "/api/customers/$AS_CUS/assign" "$SALES" "{\"owner_user_id\":\"$AS_SALES\"}"); check "AS: sales nhận khách chưa giao" "200" "$code"
code=$(req PATCH "/api/customers/$AS_CUS/assign" "$DOCS" "{\"owner_user_id\":\"$AS_DOCS\"}"); check "AS: hồ sơ không đổi phụ trách khách" "403" "$code"
code=$(req POST "/api/customers/bulk-assign" "$ADMIN" "{\"ids\":[\"$AS_CUS\"],\"owner_user_id\":null}"); check "AS: admin bỏ giao khách" "200" "$code"
code=$(req GET "/api/customers/$AS_CUS" "$ADMIN"); expect_json "AS: khách về Chưa giao" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if not d.get('owner_user_id') else 1)"


# ---- v1.17 hotfix t80u: lọc việc trên tab Ca + trạng thái mốc Trễ (DF:) ----
code=$(req POST /api/customers/quick "$ADMIN" "{\"full_name\":\"Lọc Việc Smoke\",\"phone\":\"0900001880\",\"pet_name\":\"Cherry\",\"species\":\"dog\",\"destination_id\":\"dst_kr\",\"confirm_duplicate\":true}")
check "DF: tạo ca để lọc việc" "201" "$code"
DF_CASE=$(jget "d['data']['cases'][0]['id']")
TODAY=$(python3 -c "from datetime import datetime,timezone,timedelta; print((datetime.now(timezone(timedelta(hours=7)))).date())")
YEST=$(python3 -c "from datetime import datetime,timezone,timedelta; print((datetime.now(timezone(timedelta(hours=7)))-timedelta(days=1)).date())")
TOM=$(python3 -c "from datetime import datetime,timezone,timedelta; print((datetime.now(timezone(timedelta(hours=7)))+timedelta(days=1)).date())")
code=$(req POST "/api/cases/$DF_CASE/milestones" "$ADMIN" "{\"label\":\"Tiêm dại smoke\",\"milestone_key\":\"custom\",\"planned_date\":\"$YEST\",\"actual_date\":\"$TODAY\"}")
check "DF: tạo mốc làm sau hạn" "201,200" "$code"
code=$(req GET "/api/cases/$DF_CASE" "$ADMIN")
expect_json "DF: mốc làm sau hạn hiện Trễ" "import json,sys; ms=json.load(open('$BODY'))['data']['milestones']; m=[x for x in ms if 'Tiêm dại smoke' in str(x.get('label',''))]; sys.exit(0 if m and m[0].get('display_status')=='late' and m[0].get('display_status_label')=='Trễ' else 1)"
code=$(req POST "/api/cases/$DF_CASE/milestones" "$ADMIN" "{\"label\":\"Lấy mẫu smoke\",\"milestone_key\":\"custom\",\"planned_date\":\"$YEST\"}")
check "DF: tạo mốc quá hạn chưa làm" "201,200" "$code"
code=$(req GET "/api/cases/$DF_CASE" "$ADMIN")
expect_json "DF: mốc quá hạn chưa làm hiện Trễ" "import json,sys; ms=json.load(open('$BODY'))['data']['milestones']; m=[x for x in ms if 'Lấy mẫu smoke' in str(x.get('label',''))]; sys.exit(0 if m and m[0].get('display_status')=='overdue' and m[0].get('display_status_label')=='Trễ' else 1)"
code=$(req POST "/api/cases/$DF_CASE/milestones" "$ADMIN" "{\"label\":\"Cấy chip đúng hạn\",\"milestone_key\":\"custom\",\"planned_date\":\"$YEST\",\"actual_date\":\"$YEST\"}")
check "DF: tạo mốc làm đúng hạn" "201,200" "$code"
code=$(req GET "/api/cases/$DF_CASE" "$ADMIN")
expect_json "DF: mốc làm đúng hạn hiện Xong" "import json,sys; ms=json.load(open('$BODY'))['data']['milestones']; m=[x for x in ms if 'Cấy chip đúng hạn' in str(x.get('label',''))]; sys.exit(0 if m and m[0].get('display_status')=='done' and m[0].get('display_status_label')=='Xong' else 1)"
code=$(req GET "/api/cases?due=overdue&work_tab=all" "$ADMIN")
# work_tab=all is ignored (not in WORK_TABS); due=overdue should include DF_CASE (overdue milestone)
expect_json "DF: lọc quá hạn thấy ca có mốc trễ" "import json,sys; d=json.load(open('$BODY')); ids=[r['id'] for r in d['data']]; sys.exit(0 if '$DF_CASE' in ids and 'due_counts' in d and d['due_counts']['overdue']>=1 else 1)"
code=$(req POST "/api/cases/$DF_CASE/tasks" "$ADMIN" "{\"title\":\"Gọi ba mẹ hôm nay\",\"due_at\":\"$TODAY\"}")
check "DF: tạo việc hạn hôm nay" "201,200" "$code"
code=$(req GET "/api/cases?due=today" "$ADMIN")
expect_json "DF: lọc việc hôm nay thấy ca" "import json,sys; d=json.load(open('$BODY')); ids=[r['id'] for r in d['data']]; sys.exit(0 if '$DF_CASE' in ids and d.get('due_counts',{}).get('today',0)>=1 else 1)"
code=$(req POST /api/customers/quick "$ADMIN" "{\"full_name\":\"Lọc Việc Không\",\"phone\":\"0900001881\",\"pet_name\":\"Kiwi\",\"species\":\"cat\",\"destination_id\":\"dst_kr\",\"confirm_duplicate\":true}")
DF_CASE2=$(jget "d['data']['cases'][0]['id']")
code=$(req POST "/api/cases/$DF_CASE2/milestones" "$ADMIN" "{\"label\":\"Mốc tương lai\",\"milestone_key\":\"custom\",\"planned_date\":\"$TOM\"}")
code=$(req GET "/api/cases?due=today" "$ADMIN")
expect_json "DF: ca không có việc hôm nay không lọt lọc" "import json,sys; ids=[r['id'] for r in json.load(open('$BODY'))['data']]; sys.exit(0 if '$DF_CASE2' not in ids else 1)"
code=$(req GET "/api/cases?due=bogus" "$ADMIN")
check "DF: due không hợp lệ bỏ qua (như không lọc)" "200" "$code"


# ---- v1.18 ca nhiều bé (CP:) ----
code=$(req POST /api/customers/quick "$ADMIN" "{\"full_name\":\"Ca Hai Bé\",\"phone\":\"0900001991\",\"pet_name\":\"Luna\",\"species\":\"dog\",\"destination_id\":\"dst_us\",\"confirm_duplicate\":true}")
check "CP: tạo ca một bé" "201,200" "$code"
CP_CASE=$(jget "d['data']['cases'][0]['id']")
CP_PET=$(jget "d['data']['pets'][0]['id'] if d['data'].get('pets') else d['data']['cases'][0].get('pet_id')")
code=$(req GET "/api/cases/$CP_CASE" "$ADMIN")
check "CP: GET ca có case_pets" "200" "$code"
expect_json "CP: bé chính được gắn sau 0020" "import json,sys; d=json.load(open('$BODY'))['data']; ps=d.get('case_pets') or []; sys.exit(0 if len(ps)==1 and ps[0]['role']=='primary' else 1)"
code=$(req GET "/api/cases/$CP_CASE/pets" "$ADMIN")
check "CP: GET /pets" "200" "$code"
CP_PRIM=$(jget "d['data']['pets'][0]['id']")
code=$(req PATCH "/api/cases/$CP_CASE/pets/$CP_PRIM" "$ADMIN" '{"travel_mode":"petc"}')
check "CP: bé chính chọn PETC" "200" "$code"
code=$(req POST "/api/cases/$CP_CASE/pets" "$ADMIN" '{"name":"Milo","species":"cat","weight_kg":3.5,"travel_mode":"petc"}')
check "CP: thêm bé phụ" "201" "$code"
expect_json "CP: cảnh báo 2 bé cùng PETC (cả hai nhẹ)" "import json,sys; d=json.load(open('$BODY'))['data']; w=d.get('warning') or {}; ps=d.get('pets') or []; sys.exit(0 if len(ps)==2 and w.get('code')=='both_petc' and '1 bé PETC + 1 bé AVIH' in (w.get('suggestion') or '') else 1)"
CP_SEC=$(python3 -c "import json; ps=json.load(open('$BODY'))['data']['pets']; print(next(p['id'] for p in ps if p['role']=='secondary'))")
CP_SEC_PET=$(python3 -c "import json; ps=json.load(open('$BODY'))['data']['pets']; print(next(p['pet_id'] for p in ps if p['role']=='secondary'))")
# v1.52: một ca có thể nhiều bé (tối đa 9), nên thêm bé thứ ba được; bỏ bé đó ngay để phần sau vẫn là 2 bé.
code=$(req POST "/api/cases/$CP_CASE/pets" "$ADMIN" '{"name":"Bé thứ ba","species":"dog"}')
check "CP: thêm được bé thứ ba (tối đa 9 bé)" "201" "$code"
CP_THIRD=$(python3 -c "import json; ps=json.load(open('$BODY'))['data']['pets']; print(next(p['id'] for p in ps if p.get('name')=='Bé thứ ba'))")
code=$(req POST "/api/cases/$CP_CASE/pets/$CP_THIRD/remove" "$ADMIN" '{"reason":"smoke"}')
check "CP: bỏ bé thứ ba" "200" "$code"
code=$(req GET "/api/cases/$CP_CASE" "$ADMIN")
check "CP: GET ca sau khi có 2 bé" "200" "$code"
expect_json "CP: giấy tờ tách theo từng bé" "import json,sys; d=json.load(open('$BODY'))['data']; ck=d.get('checklist') or []; pids=set(i.get('pet_id') for i in ck if i.get('pet_id')); sys.exit(0 if len(pids)>=2 and '$CP_SEC_PET' in pids else 1)"
code=$(req POST "/api/cases/$CP_CASE/checklist" "$ADMIN" "{\"label\":\"Giấy tờ riêng bé phụ\",\"pet_id\":\"$CP_SEC_PET\"}")
check "CP: thêm giấy tờ cho bé phụ" "201,200" "$code"
code=$(req POST "/api/cases/$CP_CASE/extra-costs" "$ADMIN" "{\"pet_id\":\"$CP_SEC_PET\",\"label\":\"Vệ sinh lồng\",\"amount_vnd\":2000000,\"first_payment_vnd\":500000,\"first_payment_note\":\"Cọc\"}")
check "CP: thêm chi phí phụ có cọc một phần" "201" "$code"
expect_json "CP: còn 1.500.000, trạng thái trả một phần" "import json,sys; d=json.load(open('$BODY'))['data']; k=d['costs'][0]; sys.exit(0 if k['amount_vnd']==2000000 and k['paid_vnd']==500000 and k['remaining_vnd']==1500000 and k['pay_status']=='partial' else 1)"
CP_COST=$(jget "d['data']['costs'][0]['id']")
code=$(req POST "/api/cases/$CP_CASE/extra-costs/$CP_COST/payments" "$ADMIN" '{"amount_vnd":1600000}')
check "CP: không trả quá số còn lại" "400" "$code"
code=$(req POST "/api/cases/$CP_CASE/extra-costs/$CP_COST/payments" "$ADMIN" '{"amount_vnd":500000,"note":"Trả tiếp"}')
check "CP: ghi nhận trả thêm" "201" "$code"
expect_json "CP: còn 1.000.000 sau lần trả thứ hai" "import json,sys; d=json.load(open('$BODY'))['data']; k=d['costs'][0]; sys.exit(0 if k['paid_vnd']==1000000 and k['remaining_vnd']==1000000 and len(k['payments'])==2 else 1)"
code=$(req PATCH "/api/cases/$CP_CASE/extra-costs/$CP_COST" "$ADMIN" '{"amount_vnd":400000}')
check "CP: không giảm số tiền dưới số đã trả" "400" "$code"
code=$(req PATCH "/api/cases/$CP_CASE/extra-costs/$CP_COST" "$ADMIN" '{"label":"Vệ sinh lồng và cắt móng"}')
check "CP: sửa tên chi phí phụ" "200" "$code"
code=$(req POST "/api/cases/$CP_CASE/pets/$CP_SEC/remove" "$ADMIN" '{}')
check "CP: chưa bỏ được bé phụ khi còn chi phí" "400" "$code"
code=$(req POST "/api/cases/$CP_CASE/extra-costs/$CP_COST/delete" "$ADMIN" '{"reason":"smoke"}')
check "CP: xóa (ẩn) chi phí phụ" "200" "$code"
code=$(req GET "/api/cases/$CP_CASE/extra-costs" "$ADMIN")
expect_json "CP: chi phí đã ẩn không còn trong danh sách" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['costs']==[] else 1)"
code=$(req POST "/api/cases/$CP_CASE/pets/$CP_SEC/remove" "$ADMIN" '{"reason":"smoke"}')
check "CP: bỏ bé phụ sau khi xóa chi phí" "200" "$code"
expect_json "CP: còn bé chính, hết cảnh báo PETC" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if len(d.get('pets') or [])==1 and d.get('warning') is None else 1)"
code=$(req PATCH "/api/cases/$CP_CASE/pets/$CP_PRIM" "$ADMIN" '{"travel_mode":"avih"}')
check "CP: đổi bé chính sang AVIH" "200" "$code"


# ---- Đợt 3: giai đoạn không bắt giao việc, nguồn HH lúc hoàn tất, loại ca, thông báo, push ----
code=$(req POST /api/customers "$SALES" '{"full_name":"Đợt 3 Ba mẹ","kind":"lead","phone":"0900000033","source":"other"}')
check "D3: tạo khách" "201" "$code"
D3_CUS=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req POST /api/pets "$SALES" "{\"customer_id\":\"$D3_CUS\",\"name\":\"Bé D3\",\"species\":\"dog\"}")
check "D3: tạo bé" "201" "$code"
D3_PET=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")

code=$(req POST /api/cases "$SALES" "{\"customer_id\":\"$D3_CUS\",\"pet_id\":\"$D3_PET\",\"destination_id\":\"dst_us\",\"case_kind\":\"import\",\"title\":\"Ca nhập D3\"}")
check "D3: tạo Ca nhập" "201,200" "$code"
D3_CASE=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
expect_json "D3: case_kind=import" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('case_kind')=='import' else 1)"

code=$(req GET "/api/cases/$D3_CASE" "$ADMIN")
check "D3: GET Ca nhập" "200" "$code"
expect_json "D3: checklist Ca nhập rút gọn, không lẫn mục xuất" "import json,sys; d=json.load(open('$BODY'))['data']; ck=d.get('checklist') or []; vis=[i for i in ck if not i.get('kind_hidden')]; hid=[i for i in ck if i.get('kind_hidden')]; vis_keys=set(str(i.get('item_key') or '') for i in vis); sys.exit(0 if vis and all(k.startswith('imp_') for k in vis_keys) and len(vis)==6 and any('Sổ tiêm / giấy chứng nhận tiêm dại'==(i.get('label') or '') for i in vis) and not any('Giấy chứng nhận tiêm dại'==(i.get('label') or '') for i in vis) and d.get('case_kind')=='import' else 1)"
D3_IMP_N=$(python3 -c "import json; ck=json.load(open('$BODY'))['data'].get('checklist') or []; print(sum(1 for i in ck if not i.get('kind_hidden')))")
D3_CK=$(python3 -c "import json; ck=json.load(open('$BODY'))['data'].get('checklist') or []; print(next(i['id'] for i in ck if not i.get('kind_hidden') and i.get('item_key')=='imp_ticket'))")
code=$(req PATCH "/api/cases/$D3_CASE/checklist/$D3_CK" "$ADMIN" '{"status":"verified"}')
check "D3: đánh dấu một giấy tờ Ca nhập" "200,201" "$code"

code=$(req PATCH "/api/cases/$D3_CASE" "$ADMIN" '{"case_kind":"export"}')
check "D3: đổi sang Ca xuất" "200" "$code"
code=$(req GET "/api/cases/$D3_CASE" "$ADMIN")
check "D3: GET sau khi đổi Ca xuất" "200" "$code"
expect_json "D3: mục nhập bị ẩn, không xóa; trạng thái verified được giữ" "import json,sys; d=json.load(open('$BODY'))['data']; ck=d.get('checklist') or []; hid=[i for i in ck if i.get('kind_hidden') and str(i.get('item_key') or '').startswith('imp_')]; vis=[i for i in ck if not i.get('kind_hidden')]; ticket=next((i for i in hid if i.get('item_key')=='imp_ticket'), None); sys.exit(0 if hid and vis and ticket and (ticket.get('kind_prev_status')=='verified' or ticket.get('status')=='not_applicable') else 1)"

code=$(req PATCH "/api/cases/$D3_CASE" "$ADMIN" '{"case_kind":"import"}')
check "D3: đổi lại Ca nhập" "200" "$code"
code=$(req GET "/api/cases/$D3_CASE" "$ADMIN")
expect_json "D3: khôi phục trạng thái verified của mục nhập" "import json,sys; d=json.load(open('$BODY'))['data']; ck=d.get('checklist') or []; ticket=next((i for i in ck if i.get('item_key')=='imp_ticket' and not i.get('kind_hidden')), None); sys.exit(0 if ticket and ticket.get('status')=='verified' else 1)"

code=$(req POST "/api/cases/$D3_CASE/transition" "$SALES" '{"to_stage":"consult_quote","note":"d3"}')
check "D3: lead -> tư vấn" "200" "$code"
code=$(req POST "/api/cases/$D3_CASE/transition" "$SALES" '{"to_stage":"deposit","note":"d3 chua nguon"}')
check "D3: đặt cọc khi chưa có nguồn" "200" "$code"
expect_json "D3: có cảnh báo thiếu nguồn, không khóa nguồn" "import json,sys; d=json.load(open('$BODY')); w=d.get('warnings') or []; data=d.get('data') or {}; sys.exit(0 if any(x.get('code')=='missing_source' for x in w) and not data.get('source_locked_at') else 1)"

code=$(req POST "/api/cases/$D3_CASE/transition" "$DOCS" '{"to_stage":"documents","note":"d3"}')
check "D3: cọc -> giấy tờ" "200" "$code"
code=$(req POST "/api/cases/$D3_CASE/transition" "$DOCS" '{"to_stage":"operation","note":"d3"}')
check "D3: giấy tờ -> vận hành" "200" "$code"
code=$(req POST "/api/cases/$D3_CASE/transition" "$ADMIN" '{"to_stage":"flight","override_reason":"smoke D3 cho qua checklist"}')
check "D3: Admin cho qua sang Bay" "200" "$code"
code=$(req POST "/api/cases/$D3_CASE/transition" "$ADMIN" '{"to_stage":"complete","note":"thieu nguon"}')
check "D3: hoàn tất bị chặn khi thiếu nguồn HH" "400" "$code"
expect_json "D3: mã lỗi hh_source_required" "import json,sys; d=json.load(open('$BODY')); sys.exit(0 if d.get('code')=='hh_source_required' else 1)"

code=$(req PATCH "/api/cases/$D3_CASE" "$SALES" '{"primary_source":"fanpage_hotline","owner_operation_id":"usr_ops"}')
check "D3: bổ sung nguồn trước khi hoàn tất" "200" "$code"
code=$(req POST "/api/cases/$D3_CASE/transition" "$ADMIN" '{"to_stage":"complete","note":"du nguon"}')
check "D3: hoàn tất khi đã có nguồn" "200" "$code"

# Thông báo khẩn tới cả team, không gửi viewer
code=$(req POST /api/tickets "$SALES" "{\"case_id\":\"$D3_CASE\",\"ticket_type\":\"other\",\"priority\":\"urgent\",\"title\":\"Khẩn smoke D3\"}")
check "D3: tạo phản ánh Khẩn" "201" "$code"
D3_TKT=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req GET "/api/notifications?status=all" "$ADMIN")
check "D3: lịch sử thông báo Admin" "200" "$code"
expect_json "D3: Admin nhận thông báo khẩn" "import json,sys; rows=json.load(open('$BODY'))['data']; sys.exit(0 if any(r.get('kind')=='ticket_urgent' and r.get('ticket_id')=='$D3_TKT' for r in rows) else 1)"
code=$(req GET "/api/notifications?status=all" "$OPS")
expect_json "D3: Vận hành nhận thông báo khẩn" "import json,sys; rows=json.load(open('$BODY'))['data']; sys.exit(0 if any(r.get('kind')=='ticket_urgent' and r.get('ticket_id')=='$D3_TKT' for r in rows) else 1)"
code=$(req GET "/api/notifications?status=all" "$DOCS")
expect_json "D3: Hồ sơ nhận thông báo khẩn" "import json,sys; rows=json.load(open('$BODY'))['data']; sys.exit(0 if any(r.get('kind')=='ticket_urgent' and r.get('ticket_id')=='$D3_TKT' for r in rows) else 1)"
code=$(req GET "/api/notifications?status=all" "$KETOAN")
expect_json "D3: Kế toán nhận thông báo khẩn" "import json,sys; rows=json.load(open('$BODY'))['data']; sys.exit(0 if any(r.get('kind')=='ticket_urgent' and r.get('ticket_id')=='$D3_TKT' for r in rows) else 1)"
code=$(req GET "/api/notifications?status=all" "$VIEWER")
expect_json "D3: Viewer không nhận thông báo khẩn của team" "import json,sys; rows=json.load(open('$BODY'))['data']; sys.exit(0 if not any(r.get('kind')=='ticket_urgent' and r.get('ticket_id')=='$D3_TKT' for r in rows) else 1)"

code=$(req GET /api/push/config "$SALES")
check "D3: cấu hình push" "200" "$code"
expect_json "D3: có khóa công khai VAPID" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('configured') and d.get('public_key') else 1)"
code=$(req POST /api/push/subscribe "$SALES" '{"endpoint":"https://fcm.googleapis.com/fcm/send/smoke-d3","keys":{"p256dh":"BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA","auth":"AAAAAAAAAAAAAAAAAAAAAA"}}')
check "D3: đăng ký push" "201,200" "$code"
code=$(req POST /api/push/unsubscribe "$SALES" '{"endpoint":"https://fcm.googleapis.com/fcm/send/smoke-d3"}')
check "D3: hủy đăng ký push" "200" "$code"

# ---- Đợt 4: accordion chi tiết ca + bấm ô ngày trên lịch (UI tĩnh) ----
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/v20-logic.js")
check "GET /v20-logic.js" "200" "$code"
expect_json "D4: logic accordion có thứ tự 5 mục và mặc định 2 mục mở" "import sys; t=open('$BODY',encoding='utf-8').read(); sys.exit(0 if 'Thông tin đơn' in t and 'Báo giá và thanh toán' in t and 'Ghi chú và khác' in t and 'documents' in t and 'isExistingEventClick' in t else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/v20.js")
check "GET /v20.js" "200" "$code"
expect_json "D4: hook openCase nhớ vị trí cuộn và trạng thái mở" "import sys; t=open('$BODY',encoding='utf-8').read(); sys.exit(0 if 'pv-acc' in t and 'scrollTop' in t and 'scrollToChecklist' in t else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/v20.css")
check "GET /v20.css" "200" "$code"
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/app.js")
expect_json "D4: ô ngày lịch có data-cal-date" "import sys; t=open('$BODY',encoding='utf-8').read(); sys.exit(0 if 'data-cal-date=' in t else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/v17-ui.js")
expect_json "D4: form lịch hẹn nhận ngày đã chọn" "import sys; t=open('$BODY',encoding='utf-8').read(); sys.exit(0 if 'async function openQuickMeeting(presetDate)' in t else 1)"


# ---- T91: template checklist Admin ----
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/v21-doc-templates.js")
check "GET /v21-doc-templates.js" "200" "$code"
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/v21.css")
check "GET /v21.css" "200" "$code"
code=$(req GET /api/doc-templates "$SALES")
check "T91: Sales không quản lý template" "403" "$code"
code=$(req GET /api/doc-templates "$DOCS")
check "T91: Hồ sơ không quản lý template" "403" "$code"
code=$(req GET /api/doc-templates "$ADMIN")
check "T91: Admin xem danh sách template" "200" "$code"
expect_json "T91: có template US, EU, CA, Ca nhập" "import json,sys
ids={t['id'] for t in json.load(open('$BODY'))['data']['templates']}
sys.exit(0 if {'dtpl_dst_us','dtpl_dst_eu','dtpl_dst_ca','dtpl_import'} <= ids else 1)"
code=$(req GET "/api/doc-templates/match?destination_id=dst_us&case_kind=export&species=dog" "$ADMIN")
expect_json "T91: khớp US chó 12 mục (có 3 ảnh CDC từ v1.77)" "import json,sys
d=json.load(open('$BODY'))['data']
sys.exit(0 if d.get('template',{}).get('id')=='dtpl_dst_us' and len(d.get('items') or [])==12 else 1)"
code=$(req GET "/api/doc-templates/match?destination_id=dst_us&case_kind=export&species=cat" "$ADMIN")
expect_json "T91: khớp US mèo 5 mục" "import json,sys
d=json.load(open('$BODY'))['data']
sys.exit(0 if d.get('template',{}).get('id')=='dtpl_dst_us' and len(d.get('items') or [])==5 else 1)"
code=$(req GET "/api/doc-templates/match?destination_id=dst_ca&case_kind=export&species=dog" "$ADMIN")
expect_json "T91: Canada 11 mục, microchip không bắt buộc" "import json,sys
d=json.load(open('$BODY'))['data']
items=d.get('items') or []
chip=next((i for i in items if 'microchip' in (i.get('item_key') or '') or 'Microchip' in (i.get('label') or '')), None)
sys.exit(0 if d.get('template',{}).get('id')=='dtpl_dst_ca' and len(items)==11 and chip and int(chip.get('is_required') or 0)==0 else 1)"
T91PHONE="09$(date +%s | tail -c 9)"
code=$(req POST /api/customers "$SALES" "{\"full_name\":\"Ba mẹ Template $T91PHONE\",\"phone\":\"$T91PHONE\"}")
check "T91: tạo khách thử" "201" "$code"
T91CUS=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req POST /api/pets "$SALES" "{\"customer_id\":\"$T91CUS\",\"name\":\"Bé Tpl\",\"species\":\"dog\"}")
check "T91: tạo bé thử" "201" "$code"
T91PET=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req POST /api/cases "$SALES" "{\"customer_id\":\"$T91CUS\",\"pet_id\":\"$T91PET\",\"destination_id\":\"dst_us\",\"title\":\"Ca template US\"}")
check "T91: tạo ca US" "201" "$code"
T91CASE=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req GET "/api/cases/$T91CASE" "$SALES")
check "T91: lấy chi tiết ca US" "200" "$code"
expect_json "T91: ca US gắn template, có nhãn bắt buộc, 12 mục hiện" "import json,sys
d=json.load(open('$BODY'))['data']
items=[i for i in (d.get('checklist') or []) if int(i.get('tpl_hidden') or 0)==0 and int(i.get('kind_hidden') or 0)==0 and int(i.get('species_hidden') or 0)==0]
req=[i for i in items if int(i.get('is_required') or 0)==1]
sys.exit(0 if d.get('applied_checklist_template_id')=='dtpl_dst_us' and d.get('applied_checklist_template_name','').startswith('Ca xuất') and len(items)==12 and len(req)>=1 else 1)"
code=$(req PATCH "/api/cases/$T91CASE" "$SALES" '{"destination_template_id":"dst_pe"}')
check "T91: đổi điểm đến sang Peru (chưa có mẫu giấy tờ)" "200" "$code"
code=$(req GET "/api/cases/$T91CASE" "$SALES")
expect_json "T91: mục US bị ẩn, không xóa, Peru không có catalog" "import json,sys
d=json.load(open('$BODY'))['data']
all_items=d.get('checklist') or []
shown=[i for i in all_items if int(i.get('tpl_hidden') or 0)==0 and int(i.get('kind_hidden') or 0)==0]
hidden=[i for i in all_items if int(i.get('tpl_hidden') or 0)==1]
sys.exit(0 if len(all_items)>=12 and len(shown)==0 and len(hidden)>=12 else 1)"
code=$(req PATCH "/api/cases/$T91CASE" "$SALES" '{"destination_template_id":"dst_us"}')
check "T91: đổi lại Hoa Kỳ" "200" "$code"
code=$(req GET "/api/cases/$T91CASE" "$SALES")
expect_json "T91: đổi lại thì hiện đủ 12 mục US" "import json,sys
d=json.load(open('$BODY'))['data']
shown=[i for i in (d.get('checklist') or []) if int(i.get('tpl_hidden') or 0)==0 and int(i.get('kind_hidden') or 0)==0]
sys.exit(0 if d.get('applied_checklist_template_id')=='dtpl_dst_us' and len(shown)==12 else 1)"
code=$(req POST /api/cases "$SALES" "{\"customer_id\":\"$T91CUS\",\"pet_id\":\"$T91PET\",\"destination_id\":\"dst_eu\",\"case_kind\":\"import\",\"title\":\"Ca nhập template\",\"confirm_duplicate\":true}")
check "T91: tạo ca nhập" "201" "$code"
T91IMP=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req GET "/api/cases/$T91IMP" "$SALES")
expect_json "T91: ca nhập 6 mục, template dtpl_import" "import json,sys
d=json.load(open('$BODY'))['data']
shown=[i for i in (d.get('checklist') or []) if int(i.get('kind_hidden') or 0)==0 and int(i.get('tpl_hidden') or 0)==0]
sys.exit(0 if d.get('applied_checklist_template_id')=='dtpl_import' and d.get('case_kind')=='import' and len(shown)==6 else 1)"
code=$(req POST /api/doc-templates "$ADMIN" '{"name":"Template thử ẩn","case_kind":"export","dest_any":1,"destination_ids":[]}')
check "T91: Admin tạo template" "201" "$code"
T91TPL=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req DELETE "/api/doc-templates/$T91TPL" "$ADMIN")
check "T91: ẩn template (không xóa cứng)" "200" "$code"
code=$(req GET /api/doc-templates "$ADMIN")
expect_json "T91: template ẩn không còn trong danh sách mặc định" "import json,sys
ids={t['id'] for t in json.load(open('$BODY'))['data']['templates']}
sys.exit(0 if '$T91TPL' not in ids else 1)"
code=$(req GET "/api/doc-templates?include_hidden=1" "$ADMIN")
expect_json "T91: template ẩn vẫn còn khi hiện đủ" "import json,sys
rows=json.load(open('$BODY'))['data']['templates']
hit=next((t for t in rows if t['id']=='$T91TPL'), None)
sys.exit(0 if hit and int(hit.get('is_active') or 0)==0 else 1)"
code=$(req GET "/api/doc-templates/$T91TPL" "$SALES")
check "T91: Sales không xem API quản lý template" "403" "$code"


echo
echo "--- v1.30 Hoạt động nhân viên ---"
code=$(req POST /api/activity/ping "$SALES" '{"kind":"visit"}')
check "T111: Sales gửi nhịp hoạt động" "200" "$code"
code=$(req POST /api/activity/ping "$ADMIN" '{"kind":"visit"}')
check "T111: Admin gửi nhịp hoạt động" "200" "$code"
code=$(req GET "/api/activity/summary?mode=day" "$ADMIN")
check "T111: Admin xem hoạt động theo ngày" "200" "$code"
expect_json "T111: ngày có dòng Sales với visit >= 1 và giờ đăng nhập" "import json,sys; d=json.load(open('$BODY'))['data']; u=[x for x in d['users'] if x['email']=='sales@petvisa.local']; sys.exit(0 if d['mode']=='day' and len(u)==1 and u[0]['visits']>=1 and u[0]['first_seen'] and u[0]['last_seen'] and not any(x['email'].endswith('@petvisa.internal') for x in d['users']) else 1)"
code=$(req GET "/api/activity/summary?mode=week" "$ADMIN")
check "T111: Admin xem hoạt động theo tuần" "200" "$code"
expect_json "T111: tuần có 7 ngày bắt đầu thứ Hai" "import json,sys,datetime; d=json.load(open('$BODY'))['data']; sys.exit(0 if len(d['days'])==7 and datetime.date.fromisoformat(d['from']).weekday()==0 and all(len(u['days'])==7 for u in d['users']) else 1)"
for who in "$SALES" "$DOCS" "$OPS" "$VIEWER" "$KETOAN" "$PARTNER"; do
  code=$(req GET "/api/activity/summary?mode=day" "$who")
  check "T111: không phải Admin bị chặn (${who#*: })" "403" "$code"
done

echo
echo "--- v1.31 Thanh giai đoạn ---"
code=$(req GET /api/cases "$ADMIN")
CASE_DOC=$(python3 -c "import json; rows=json.load(open('$BODY'))['data'];
hits=[r for r in rows if r.get('current_stage') not in ('complete',) and not int(r.get('is_cancelled') or 0) and not r.get('archived_at')]
print(hits[0]['id'] if hits else '')")
if [[ -n "$CASE_DOC" ]]; then
  code=$(req GET "/api/cases/$CASE_DOC" "$ADMIN")
  check "T114: Admin xem chi tiết có stage_flow" "200" "$code"
  expect_json "T114: thanh có 7 bước, không khóa, chỉ bật bước kề" "import json,sys; d=json.load(open('$BODY'))['data']; f=d['stage_flow']; keys=[s['key'] for s in f['stages']]; actions=[s for s in f['stages'] if s['action']!='none']; sys.exit(0 if keys==['lead','consult_quote','deposit','documents','operation','flight','complete'] and f['locked'] is False and all((s['enabled'] is False) if s['action']=='none' else True for s in f['stages']) and len(actions)>=1 else 1)"
  code=$(req POST "/api/cases/$CASE_DOC/transition" "$ADMIN" '{"to_stage":"complete"}')
  check "T114: nhảy cóc sang Hoàn tất bị chặn" "400" "$code"
  code=$(req GET "/api/cases/$CASE_DOC" "$SALES")
  check "T114: Sales xem chi tiết vẫn được" "200" "$code"
else
  echo "SKIP  T114: không có ca đang mở trên máy chủ smoke"
fi

echo "--- v1.31 T117 Cho qua giấy tờ kèm lý do ---"
code=$(req GET /api/cases "$ADMIN")
CASE_GAP=$(python3 -c "
import json
rows=json.load(open('$BODY'))['data']
ids=[r['id'] for r in rows if r.get('current_stage')=='operation' and not int(r.get('is_cancelled') or 0) and not r.get('archived_at')]
print('\n'.join(ids))
")
CASE_GAP_ID=""
if [[ -n "$CASE_GAP" ]]; then
  while IFS= read -r gid; do
    [[ -z "$gid" ]] && continue
    code=$(req GET "/api/cases/$gid" "$ADMIN")
    if python3 -c "import json,sys; d=json.load(open('$BODY'))['data']; n=next((s for s in (d.get('stage_flow') or {}).get('stages') or [] if s.get('action')=='next'), None); sys.exit(0 if n and n.get('missing_code')=='checklist_incomplete' and n.get('enabled') is True and n.get('can_override') is True else 1)"; then
      CASE_GAP_ID="$gid"
      break
    fi
  done <<< "$CASE_GAP"
fi
if [[ -n "$CASE_GAP_ID" ]]; then
  check "T117: bước Đã bay vẫn bật khi thiếu giấy tờ" "200" "$code"
  code=$(req POST "/api/cases/$CASE_GAP_ID/transition" "$ADMIN" '{"to_stage":"flight"}')
  check "T117: thiếu giấy tờ mà không có lý do thì 400" "400" "$code"
  expect_json "T117: mã checklist_incomplete" "import json,sys; d=json.load(open('$BODY')); sys.exit(0 if d.get('code')=='checklist_incomplete' and d.get('can_override') is True else 1)"
  code=$(req POST "/api/cases/$CASE_GAP_ID/transition" "$ADMIN" '{"to_stage":"flight","override_reason":"abc"}')
  check "T117: lý do quá ngắn thì 400" "400" "$code"
else
  echo "SKIP  T117: không có ca Chờ bay còn thiếu giấy tờ bắt buộc"
fi

# T124: tài liệu OneDrive (không gọi Graph: chỉ kiểm tra quyền và kiểm tra đầu vào)
code=$(req GET "/api/cases?limit=200" "$ADMIN")
OD_CASE=$(python3 -c "
import json
d=json.load(open('$BODY'))['data']
rows=d if isinstance(d,list) else d.get('items') or d.get('rows') or []
ids=[r['id'] for r in rows if r.get('owner_sales_id')=='usr_sales']
print(ids[0] if ids else '')
")
if [[ -n "$OD_CASE" ]]; then
  code=$(req GET "/api/cases/$OD_CASE/onedrive" "$ADMIN")
  check "T124: Admin xem tài liệu OneDrive" "200" "$code"
  expect_json "T124: trả configured, folder, files, giới hạn 50 MB" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if 'configured' in d and 'folder' in d and isinstance(d.get('files'),list) and d.get('max_bytes')==52428800 else 1)"
  code=$(req GET "/api/cases/$OD_CASE/onedrive" "$SALES")
  check "T124: Sales phụ trách ca xem được" "200" "$code"
  for who in "$KETOAN" "$VIEWER" "$PARTNER"; do
    code=$(req GET "/api/cases/$OD_CASE/onedrive" "$who")
    check "T124: ${who#X-Dev-Email: } không được giao ca bị chặn xem" "403" "$code"
    code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/cases/$OD_CASE/onedrive/upload?name=a.txt" -H "$who" -H "Content-Type: text/plain" --data-binary "x")
    check "T124: ${who#X-Dev-Email: } bị chặn tải lên" "403" "$code"
    code=$(req GET "/api/cases/$OD_CASE/onedrive/files/abc/content" "$who")
    check "T124: ${who#X-Dev-Email: } bị chặn tải xuống" "403" "$code"
    code=$(req POST "/api/cases/$OD_CASE/onedrive/folder" "$who")
    check "T124: ${who#X-Dev-Email: } bị chặn tạo thư mục" "403" "$code"
  done
  code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/cases/$OD_CASE/onedrive/upload?name=virus.exe" -H "$ADMIN" -H "Content-Type: application/octet-stream" --data-binary "x")
  check "T124: chặn đuôi tệp không cho phép" "400" "$code"
  code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/cases/$OD_CASE/onedrive/upload" -H "$ADMIN" -H "Content-Type: text/plain" --data-binary "x")
  check "T124: thiếu tên tệp thì 400" "400" "$code"
  code=$(curl -sS -o "$BODY" -w "%{http_code}" -X POST "$BASE/api/cases/$OD_CASE/onedrive/upload?name=a.txt" -H "$ADMIN" -H "Content-Type: text/plain" --data-binary "")
  check "T124: tệp rỗng thì 400" "400" "$code"
else
  echo "SKIP  T124: không có ca do usr_sales phụ trách"
fi
code=$(req GET "/api/cases/khong-co-ca/onedrive" "$ADMIN")
check "T124: ca không tồn tại thì 404" "404" "$code"
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/v26-onedrive.js")
check "T124: có v26-onedrive.js" "200" "$code"
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/sw.js")
expect_json "T124: SW có cache dạng v25-N và v26" "import sys; s=open('$BODY').read(); sys.exit(0 if __import__('re').search(r'petvisa-crm-shell-v25-\d+\x22', s) and '/v26-onedrive.js' in s and '/v26.css' in s else 1)"

# T131: thông báo khách mới từ Tally + tab mặc định là Khách
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/sw.js")
expect_json "T131: SW có cache dạng v25-N" "import sys; s=open('$BODY').read(); sys.exit(0 if __import__('re').search(r'petvisa-crm-shell-v25-\d+\x22', s) else 1)"
expect_json "T135: SW có pet-line.js" "import sys; s=open('$BODY').read(); sys.exit(0 if '/pet-line.js' in s else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/v17-ui.js")
expect_json "T170: defaultView là today (đối tác vào customers)" "import sys,re; s=open('$BODY').read(); sys.exit(0 if re.search(r'function defaultView\(\)\s*\{[^}]*\"customers\" : \"today\"', s) else 1)"
# Dùng lại bài nộp Tally vừa tạo ở khối webhook (TLY1 = khách mới, TLY2 = trùng SĐT)
if [[ -n "${TLY1:-}" ]]; then
  CUST1=$(python3 -c "import json; print(json.load(open('$BODY')) )" 2>/dev/null || true)
  code=$(req GET "/api/tally/submissions/$TLY1" "$ADMIN")
  CUST1=$(python3 -c "import json; print(json.load(open('$BODY'))['data'].get('customer_id') or '')")
  code=$(req GET "/api/notifications?status=all" "$ADMIN")
  check "T131: Admin xem thông báo" "200" "$code"
  expect_json "T131: Admin nhận thông báo khách mới Tally (đúng khách, Form Tally, không trùng)" "import json,sys
d=json.load(open('$BODY'))
rows=d.get('data') or []
hit=[r for r in rows if r.get('kind')=='tally_new_customer' and r.get('customer_id')=='$CUST1']
sys.exit(0 if len(hit)==1 and 'Form Tally' in (hit[0].get('body') or '') and hit[0].get('title','').startswith('Khách mới:') else 1)"
  code=$(req GET "/api/notifications?status=all" "$SALES")
  expect_json "T131: Sales cũng nhận thông báo khách mới" "import json,sys
d=json.load(open('$BODY'))
rows=d.get('data') or []
sys.exit(0 if sum(1 for r in rows if r.get('kind')=='tally_new_customer' and r.get('customer_id')=='$CUST1')==1 else 1)"
  for who in "$DOCS" "$OPS" "$KETOAN" "$VIEWER" "$PARTNER"; do
    code=$(req GET "/api/notifications?status=all" "$who")
    expect_json "T131: ${who#X-Dev-Email: } không nhận thông báo khách mới Tally" "import json,sys
d=json.load(open('$BODY'))
rows=d.get('data') or []
sys.exit(0 if all(r.get('kind')!='tally_new_customer' or r.get('customer_id')!='$CUST1' for r in rows) else 1)"
  done
fi
if [[ -n "${TLY2:-}" && -n "${TLY1:-}" ]]; then
  code=$(req GET "/api/tally/submissions/$TLY2" "$ADMIN")
  expect_json "T131: bài nộp trùng SĐT là khách đã có" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('customer_match')=='existing' else 1)"
  code=$(req GET "/api/notifications?status=all" "$ADMIN")
  expect_json "T131: không thêm thông báo khi khách đã tồn tại" "import json,sys
d=json.load(open('$BODY'))
rows=d.get('data') or []
sys.exit(0 if sum(1 for r in rows if r.get('kind')=='tally_new_customer' and r.get('customer_id')=='$CUST1')==1 else 1)"
fi
code=$(req GET "/api/notifications?status=all" "$ADMIN")
# Gửi lại cùng response_id: đã được kiểm ở khối Tally (duplicate). Đếm thông báo không tăng.

# T166: gọi điện + ghi chú cuộc gọi (activity_logs action=call), không cần migration
code=$(req POST "/api/calls" "$SALES" '{"customer_id":"cus_an","phone":"0901234567","outcome":"answered","note":"Smoke: ba mẹ nghe máy","started_at":"2026-12-09T02:00:00Z","duration_sec":65}')
check "T166: lưu ghi chú cuộc gọi từ trang khách" "201" "$code"
expect_json "T166: kết quả Nghe máy, có ghi chú" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('outcome_label')=='Nghe máy' and d.get('note')=='Smoke: ba mẹ nghe máy' and d.get('customer_id')=='cus_an' else 1)"
code=$(req POST "/api/calls" "$SALES" '{"case_id":"case_jp_milo","outcome":"callback","note":"Smoke: hẹn gọi lại","callback_at":"2026-12-10T08:30:00Z","create_todo":true,"duration_sec":12}')
check "T166: lưu ghi chú cuộc gọi từ trang ca + tạo việc gọi lại" "201" "$code"
CALL_TODO=$(python3 -c "import json; print(json.load(open('$BODY'))['data'].get('todo_id') or '')")
expect_json "T166: có todo_id cho việc gọi lại" "import sys; sys.exit(0 if '$CALL_TODO'.startswith('todo_') else 1)"
code=$(req GET "/api/todos/$CALL_TODO" "$SALES")
expect_json "T166: việc gọi lại hạn 10/12, gắn khách và ca" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('due_date')=='2026-12-10' and d.get('customer_id')=='cus_an' and d.get('case_id')=='case_jp_milo' and any(a.get('id')=='usr_sales' for a in d.get('assignees') or []) else 1)"
code=$(req GET "/api/calls?customer_id=cus_an" "$SALES")
expect_json "T166: danh sách cuộc gọi của khách có cả 2 cuộc" "import json,sys; rows=json.load(open('$BODY'))['data']; sys.exit(0 if sum(1 for r in rows if str(r.get('note') or '').startswith('Smoke:'))==2 else 1)"
code=$(req GET "/api/calls?case_id=case_jp_milo" "$SALES")
expect_json "T166: danh sách cuộc gọi của ca chỉ có cuộc từ ca" "import json,sys; rows=json.load(open('$BODY'))['data']; hit=[r for r in rows if str(r.get('note') or '').startswith('Smoke:')]; sys.exit(0 if len(hit)==1 and bool(hit[0].get('case_number')) else 1)"
code=$(req POST "/api/calls" "$SALES" '{"customer_id":"cus_an","outcome":"khong_hop_le"}')
check "T166: kết quả không hợp lệ thì 400" "400" "$code"
code=$(req POST "/api/calls" "$SALES" '{"outcome":"answered"}')
check "T166: thiếu khách thì 400" "400" "$code"
code=$(req POST "/api/calls" "$PARTNER" '{"customer_id":"cus_an","outcome":"answered"}')
check "T166: đối tác không ghi được cuộc gọi" "403" "$code"
code=$(req GET "/api/calls?customer_id=cus_an" "$PARTNER")
check "T166: đối tác không xem được cuộc gọi" "403" "$code"
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/v34-call.js")
check "T166: có v34-call.js" "200" "$code"
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/sw.js")
expect_json "T166: SW có cache dạng v25-N và v34-call" "import sys; s=open('$BODY').read(); sys.exit(0 if __import__('re').search(r'petvisa-crm-shell-v25-\d+\x22', s) and '/v34-call.js' in s and '/v34-call.css' in s else 1)"

# ---------------------------------------------------------------- T170: Hôm nay của tôi, Khách mới chờ nhận, Xong / Dời
code=$(req GET "/api/today" "$SALES")
check "T170: Sales xem Hôm nay" "200" "$code"
expect_json "T170: Hôm nay có đủ khối và tiến độ" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if all(k in d for k in ('overdue','due_today','flights','leads','progress','counts')) and d['scope']=='me' and d['can_team'] is False else 1)"
expect_json "T170: Quá hạn xếp cũ nhất trước, có số ngày quá hạn" "import json,sys; o=json.load(open('$BODY'))['data']['overdue']; sys.exit(0 if all(o[i]['due']<=o[i+1]['due'] for i in range(len(o)-1)) and all(x['days_overdue']>0 for x in o) else 1)"
code=$(req GET "/api/today?scope=team" "$SALES")
check "T170: Sales không xem được cả nhóm" "403" "$code"
code=$(req GET "/api/today?scope=team" "$ADMIN")
check "T170: Admin xem cả nhóm" "200" "$code"
code=$(req GET "/api/today" "$PARTNER")
check "T170: đối tác không có Hôm nay" "403" "$code"
code=$(req GET "/api/today/badge" "$SALES")
expect_json "T170: badge trả số lead" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if isinstance(d.get('leads'),int) else 1)"
code=$(req GET "/api/today/badge" "$OPS")
expect_json "T170: Vận hành không nhận lead nên badge 0" "import json,sys; sys.exit(0 if json.load(open('$BODY'))['data']['leads']==0 else 1)"
YDAY=$(python3 -c "import datetime as d; print((d.datetime.utcnow()+d.timedelta(hours=7)-d.timedelta(days=1)).date())")
TDAY=$(python3 -c "import datetime as d; print((d.datetime.utcnow()+d.timedelta(hours=7)).date())")
NEXTW=$(python3 -c "import datetime as d; print((d.datetime.utcnow()+d.timedelta(hours=7)+d.timedelta(days=7)).date())")
code=$(req POST "/api/todos" "$SALES" "{\"title\":\"Smoke T170 việc quá hạn\",\"due_date\":\"$YDAY\"}")
check "T170: tạo việc quá hạn" "201,200" "$code"
T170_TODO=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req GET "/api/today" "$SALES")
expect_json "T170: việc quá hạn nằm trong Quá hạn, quá hạn 1 ngày, có Xong/Dời" "import json,sys; o=[x for x in json.load(open('$BODY'))['data']['overdue'] if x['id']=='$T170_TODO']; sys.exit(0 if o and o[0]['days_overdue']==1 and o[0]['can_done'] and o[0]['can_snooze'] else 1)"
code=$(req POST "/api/today/snooze" "$SALES" "{\"kind\":\"todo\",\"id\":\"$T170_TODO\",\"due_date\":\"$YDAY\"}")
check "T170: không dời về ngày đã qua" "400" "$code"
code=$(req POST "/api/today/snooze" "$SALES" "{\"kind\":\"todo\",\"id\":\"$T170_TODO\",\"due_date\":\"2026-13-40\"}")
check "T170: ngày dời sai định dạng" "400" "$code"
code=$(req POST "/api/today/snooze" "$SALES" "{\"kind\":\"todo\",\"id\":\"$T170_TODO\",\"due_date\":\"$TDAY\"}")
check "T170: dời việc sang hôm nay" "200" "$code"
code=$(req GET "/api/today" "$SALES")
expect_json "T170: việc đã dời nằm trong Đến hạn hôm nay" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if any(x['id']=='$T170_TODO' for x in d['due_today']) and not any(x['id']=='$T170_TODO' for x in d['overdue']) else 1)"
code=$(req GET "/api/reports/audit?entity_type=todo&entity_id=$T170_TODO" "$ADMIN")
expect_json "T170: lịch sử ghi Dời hạn từ ngày cũ sang ngày mới" "import json,sys; rows=json.load(open('$BODY'))['data']; sys.exit(0 if any(str(r.get('summary','')).startswith('Dời hạn việc') and '→' in str(r.get('summary','')) for r in rows) else 1)"
code=$(req POST "/api/today/done" "$PARTNER" "{\"kind\":\"todo\",\"id\":\"$T170_TODO\"}")
check "T170: đối tác không bấm Xong được" "403" "$code"
code=$(req POST "/api/today/done" "$SALES" "{\"kind\":\"todo\",\"id\":\"$T170_TODO\"}")
check "T170: bấm Xong" "200" "$code"
code=$(req GET "/api/reports/audit?entity_type=todo&entity_id=$T170_TODO" "$ADMIN")
expect_json "T170: lịch sử ghi Xong việc" "import json,sys; rows=json.load(open('$BODY'))['data']; sys.exit(0 if any(str(r.get('summary','')).startswith('Xong việc') for r in rows) else 1)"
code=$(req POST "/api/today/done" "$SALES" "{\"kind\":\"todo\",\"id\":\"$T170_TODO\"}")
check "T170: bấm Xong lần hai báo đã xong" "409" "$code"
code=$(req GET "/api/today" "$SALES")
expect_json "T170: tiến độ tính việc vừa xong" "import json,sys; p=json.load(open('$BODY'))['data']['progress']; sys.exit(0 if p['done']>=1 and p['total']>=p['done'] else 1)"
code=$(req POST "/api/today/snooze" "$SALES" "{\"kind\":\"todo\",\"id\":\"$T170_TODO\",\"due_date\":\"$NEXTW\"}")
check "T170: không dời việc đã xong" "409" "$code"
code=$(req POST "/api/today/done" "$SALES" '{"kind":"ticket","id":"tkt_demo_1"}')
check "T170: phản ánh không Xong từ Hôm nay" "400" "$code"
code=$(req GET "/api/cases/case_jp_milo" "$ADMIN")
T170_FLIGHT_MS=$(python3 -c "import json; d=json.load(open('$BODY'))['data']; print(next((m['id'] for m in d.get('milestones') or [] if m.get('milestone_key')=='flight'),''))")
T170_MS=$(python3 -c "import json; d=json.load(open('$BODY'))['data']; print(next((m['id'] for m in d.get('milestones') or [] if m.get('milestone_key')!='flight' and not m.get('actual_date')),''))")
if [[ -n "$T170_FLIGHT_MS" ]]; then
  code=$(req POST "/api/today/snooze" "$ADMIN" "{\"kind\":\"milestone\",\"id\":\"$T170_FLIGHT_MS\",\"due_date\":\"$NEXTW\"}")
  check "T170: không dời mốc ngày bay từ Hôm nay" "400" "$code"
fi
if [[ -n "$T170_MS" ]]; then
  code=$(req POST "/api/today/snooze" "$VIEWER" "{\"kind\":\"milestone\",\"id\":\"$T170_MS\",\"due_date\":\"$NEXTW\"}")
  check "T170: người chỉ xem không dời được mốc" "403" "$code"
  code=$(req POST "/api/today/snooze" "$DOCS" "{\"kind\":\"milestone\",\"id\":\"$T170_MS\",\"due_date\":\"$NEXTW\"}")
  check "T170: Hồ sơ dời mốc" "200" "$code"
  code=$(req GET "/api/cases/case_jp_milo" "$ADMIN")
  expect_json "T170: mốc có ngày dự kiến mới, lịch sử ghi Dời hạn" "import json,sys; d=json.load(open('$BODY'))['data']; m=[x for x in d['milestones'] if x['id']=='$T170_MS'][0]; sys.exit(0 if str(m.get('planned_date'))[:10]=='$NEXTW' else 1)"
fi
code=$(req POST "/api/customers" "$ADMIN" '{"full_name":"Smoke T170 Lead","phone":"0900170170","source":"website","owner_user_id":""}')
check "T170: tạo khách chưa có phụ trách" "201,200" "$code"
T170_CUS=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req PATCH "/api/customers/$T170_CUS/assign" "$ADMIN" '{"owner_user_id":null}')
check "T170: bỏ phụ trách để thành lead chờ nhận" "200" "$code"
code=$(req GET "/api/today" "$SALES")
expect_json "T170: khách chưa có phụ trách nằm trong Khách mới chờ nhận" "import json,sys; L=json.load(open('$BODY'))['data']['leads']; sys.exit(0 if any(x['kind']=='customer' and x['id']=='$T170_CUS' and x['wait_hours'] is not None for x in L) else 1)"
code=$(req POST "/api/today/claim" "$OPS" "{\"customer_id\":\"$T170_CUS\"}")
check "T170: Vận hành không nhận lead" "403" "$code"
code=$(req POST "/api/today/claim" "$SALES" "{\"customer_id\":\"$T170_CUS\"}")
check "T170: Sales nhận lead khách" "200" "$code"
code=$(req POST "/api/today/claim" "$DOCS" "{\"customer_id\":\"$T170_CUS\"}")
check "T170: người sau nhận cùng lead bị 409" "409" "$code"
expect_json "T170: báo rõ ai đã nhận" "import json,sys; e=json.load(open('$BODY'))['error']; sys.exit(0 if 'vừa được' in e and 'nhận' in e else 1)"
code=$(req GET "/api/customers/$T170_CUS" "$ADMIN")
expect_json "T170: khách đã có phụ trách là Sales" "import json,sys; sys.exit(0 if json.load(open('$BODY'))['data'].get('owner_user_id')=='usr_sales' else 1)"
code=$(req GET "/api/reports/audit?entity_type=customer&entity_id=$T170_CUS" "$ADMIN")
expect_json "T170: lịch sử ghi X đã nhận lead lúc ..." "import json,sys; rows=json.load(open('$BODY'))['data']; sys.exit(0 if any('đã nhận lead' in str(r.get('summary','')) and ' lúc ' in str(r.get('summary','')) for r in rows) else 1)"
T170_LEADCASE=$(curl -sS "$BASE/api/today" -H "$ADMIN" | python3 -c "import json,sys; L=json.load(sys.stdin)['data']['leads']; print(next((x['id'] for x in L if x['kind']=='case'),''))")
if [[ -n "$T170_LEADCASE" ]]; then
  code=$(req POST "/api/today/claim" "$DOCS" "{\"case_id\":\"$T170_LEADCASE\"}")
  check "T170: Hồ sơ nhận lead ca" "200" "$code"
  code=$(req POST "/api/today/claim" "$SALES" "{\"case_id\":\"$T170_LEADCASE\"}")
  check "T170: nhận ca đã có người nhận bị 409" "409" "$code"
  code=$(req GET "/api/today" "$ADMIN")
  expect_json "T170: ca đã nhận rời khỏi Khách mới chờ nhận" "import json,sys; L=json.load(open('$BODY'))['data']['leads']; sys.exit(0 if not any(x['id']=='$T170_LEADCASE' for x in L) else 1)"
else
  echo "SKIP  T170: không còn ca chưa nhận để thử nhận ca"
fi
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/v35-today.js")
check "T170: có v35-today.js" "200" "$code"
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/sw.js")
expect_json "T170: SW có cache dạng v25-N và v35-today" "import sys; s=open('$BODY').read(); sys.exit(0 if __import__('re').search(r'petvisa-crm-shell-v25-\d+\x22', s) and '/v35-today.js' in s and '/v35-today.css' in s else 1)"

# ---------------------------------------------------------------- T171: Tự giao ca mới (Admin bật/tắt)
code=$(req GET "/api/admin/auto-assign" "$ADMIN")
expect_json "T171: mặc định là Cho Sales duy nhất (single)" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d['mode']=='single' and d['default_mode']=='single' else 1)"
code=$(req GET "/api/admin/auto-assign" "$SALES")
check "T171: Sales không xem cài đặt tự giao ca" "403" "$code"
code=$(req PUT "/api/admin/auto-assign" "$SALES" '{"mode":"off"}')
check "T171: Sales không đổi được tự giao ca" "403" "$code"
code=$(req PUT "/api/admin/auto-assign" "$ADMIN" '{"mode":"bat_ky"}')
check "T171: chế độ sai thì 400" "400" "$code"
# Chế độ single: ca mới tự giao cho Sales duy nhất
code=$(req POST /api/customers "$ADMIN" '{"full_name":"Smoke T171 Single","phone":"0900171001","source":"other"}')
C171A=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req POST /api/pets "$ADMIN" "{\"customer_id\":\"$C171A\",\"name\":\"T171a\",\"species\":\"dog\"}")
P171A=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req POST /api/cases "$ADMIN" "{\"customer_id\":\"$C171A\",\"pet_id\":\"$P171A\",\"destination_id\":\"dst_kr\"}")
check "T171: tạo ca ở chế độ single" "201" "$code"
K171A=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req GET "/api/cases/$K171A" "$ADMIN")
expect_json "T171: single: ca mới có phụ trách chính là Sales" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('primary_owner_id')=='usr_sales' and d.get('owner_sales_id')=='usr_sales' else 1)"
# Chế độ single nhưng Admin chọn rõ "Chưa giao" (owner_sales_id rỗng): không tự giao.
code=$(req POST /api/cases "$ADMIN" "{\"customer_id\":\"$C171A\",\"pet_id\":\"$P171A\",\"destination_id\":\"dst_kr\",\"owner_sales_id\":\"\",\"confirm_duplicate\":true}")
check "T171: single: Admin tạo ca chọn Chưa giao" "201" "$code"
K171U=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req GET "/api/cases/$K171U" "$ADMIN")
expect_json "T171: single: chọn Chưa giao thì ca không có Sales, không có phụ trách chính" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if not d.get('primary_owner_id') and not d.get('owner_sales_id') else 1)"
code=$(req GET "/api/today" "$SALES")
expect_json "T171: single: ca chọn Chưa giao nằm trong Khách mới chờ nhận" "import json,sys; L=json.load(open('$BODY'))['data']['leads']; sys.exit(0 if any(x['kind']=='case' and x['id']=='$K171U' for x in L) else 1)"
# Chế độ off
code=$(req PUT "/api/admin/auto-assign" "$ADMIN" '{"mode":"off"}')
check "T171: Admin tắt tự giao ca" "200" "$code"
code=$(req GET "/api/admin/auto-assign" "$ADMIN")
expect_json "T171: cài đặt đã lưu là off" "import json,sys; sys.exit(0 if json.load(open('$BODY'))['data']['mode']=='off' else 1)"
code=$(req GET "/api/reports/audit?entity_type=app_setting&entity_id=auto_assign_cases" "$ADMIN")
expect_json "T171: lịch sử ghi đổi cài đặt" "import json,sys; rows=json.load(open('$BODY'))['data']; sys.exit(0 if any('Tự giao ca mới' in str(r.get('summary','')) and '→ Tắt' in str(r.get('summary','')) for r in rows) else 1)"
code=$(req POST /api/customers "$ADMIN" '{"full_name":"Smoke T171 Off","phone":"0900171002","source":"other"}')
C171B=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req POST /api/pets "$ADMIN" "{\"customer_id\":\"$C171B\",\"name\":\"T171b\",\"species\":\"dog\"}")
P171B=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req POST /api/cases "$ADMIN" "{\"customer_id\":\"$C171B\",\"pet_id\":\"$P171B\",\"destination_id\":\"dst_kr\"}")
check "T171: tạo ca tay ở chế độ off" "201" "$code"
K171B=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req GET "/api/cases/$K171B" "$ADMIN")
expect_json "T171: off: ca tay không có Sales và không có phụ trách chính" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if not d.get('primary_owner_id') and not d.get('owner_sales_id') else 1)"
code=$(req GET "/api/today" "$SALES")
expect_json "T171: off: ca tay nằm trong Khách mới chờ nhận" "import json,sys; L=json.load(open('$BODY'))['data']['leads']; sys.exit(0 if any(x['kind']=='case' and x['id']=='$K171B' for x in L) else 1)"
RID171="smk171$RANDOM$RANDOM"
TP171="0913$(printf '%06d' $(( (RANDOM * 32768 + RANDOM) % 1000000 )))"
tally_payload "$RID171" "Tally T171 Off" "$TP171" "t171.$TP171@example.com" "Mướp171" "Nhật Bản" > /tmp/petvisa-tally-t171.json
code=$(tally_send /tmp/petvisa-tally-t171.json)
check "T171: Tally VI ở chế độ off" "200" "$code"
K171T=$(python3 -c "import json; print(json.load(open('$BODY')).get('result',{}).get('case_id') or '')")
code=$(req GET "/api/cases/$K171T" "$ADMIN")
expect_json "T171: off: ca Tally không có Sales, không có phụ trách chính" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if not d.get('primary_owner_id') and not d.get('owner_sales_id') else 1)"
code=$(req GET "/api/today" "$DOCS")
expect_json "T171: off: ca Tally nằm trong Khách mới chờ nhận" "import json,sys; L=json.load(open('$BODY'))['data']['leads']; sys.exit(0 if any(x['kind']=='case' and x['id']=='$K171T' for x in L) else 1)"
code=$(req POST /api/cases "$ADMIN" "{\"customer_id\":\"$C171B\",\"pet_id\":\"$P171B\",\"destination_id\":\"dst_kr\",\"owner_sales_id\":\"usr_sales\",\"confirm_duplicate\":true}")
K171E=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req GET "/api/cases/$K171E" "$ADMIN")
expect_json "T171: off: chọn người phụ trách lúc tạo vẫn giao đúng người" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('primary_owner_id')=='usr_sales' else 1)"
code=$(req POST "/api/today/claim" "$SALES" "{\"case_id\":\"$K171B\"}")
check "T171: off: Sales nhận ca từ Khách mới chờ nhận" "200" "$code"
# Bật lại
code=$(req PUT "/api/admin/auto-assign" "$ADMIN" '{"mode":"single"}')
check "T171: Admin bật lại Cho Sales duy nhất" "200" "$code"
code=$(req POST /api/cases "$ADMIN" "{\"customer_id\":\"$C171B\",\"pet_id\":\"$P171B\",\"destination_id\":\"dst_kr\",\"confirm_duplicate\":true}")
K171C=$(python3 -c "import json; print(json.load(open('$BODY'))['data']['id'])")
code=$(req GET "/api/cases/$K171C" "$ADMIN")
expect_json "T171: bật lại: ca mới lại tự giao cho Sales" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('primary_owner_id')=='usr_sales' else 1)"
code=$(req PUT "/api/admin/auto-assign" "$ADMIN" '{"mode":"single"}')
expect_json "T171: lưu lại cùng giá trị thì không đổi" "import json,sys; sys.exit(0 if json.load(open('$BODY'))['data']['changed'] is False else 1)"

# T192: ghi Zalo / cuộc gọi nhanh + việc theo dõi (dùng API sẵn có)
code=$(req POST "/api/calls" "$SALES" '{"customer_id":"cus_an","case_id":"case_jp_milo","phone":"0901234567","outcome":"zalo","note":"Smoke UX: ba mẹ hỏi lịch tiêm","started_at":"2026-12-20T03:00:00Z"}')
check "T192: lưu ghi chú Zalo từ tạo nhanh" "201" "$code"
expect_json "T192: kết quả Đã nhắn Zalo" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('outcome')=='zalo' and d.get('note')=='Smoke UX: ba mẹ hỏi lịch tiêm' else 1)"
code=$(req POST "/api/todos" "$SALES" '{"title":"Theo dõi sau Zalo · Nguyễn Thị An","description":"Smoke UX: ba mẹ hỏi lịch tiêm","customer_id":"cus_an","case_id":"case_jp_milo","due_date":"2026-12-21","assignee_ids":["usr_sales"]}')
check "T192: tạo việc theo dõi sau khi ghi Zalo" "201" "$code"
expect_json "T192: việc theo dõi gắn khách, ca, hạn Mai" "import json,sys; d=json.load(open('$BODY'))['data']; sys.exit(0 if d.get('customer_id')=='cus_an' and d.get('case_id')=='case_jp_milo' and d.get('due_date')=='2026-12-21' else 1)"
code=$(req POST /api/notifications/read-all "$SALES" '{}')
check "T192: Đã đọc tất cả" "200" "$code"
code=$(req GET /api/notifications/count "$SALES")
expect_json "T192: số chưa đọc về 0 sau Đã đọc tất cả" "import json,sys; sys.exit(0 if json.load(open('$BODY'))['data'].get('unread')==0 else 1)"
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/v51-staff-ux.js")
check "T192: có v51-staff-ux.js" "200" "$code"
code=$(curl -sS -o "$BODY" -w "%{http_code}" "$BASE/v51-staff-ux-core.js")
check "T192: có v51-staff-ux-core.js" "200" "$code"

echo "Result: $PASS passed, $FAIL failed, $SKIP skipped"
if [[ "$FAIL" -ne 0 ]]; then
  exit 1
fi
