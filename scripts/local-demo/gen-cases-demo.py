"""CHỈ DÙNG LOCAL (--persist-to thư mục demo). Không chạy trên production.
Sinh dữ liệu mẫu cho màn Ca: ba mẹ, bé, ca ở nhiều giai đoạn, ngày bay, checklist, việc."""
import random, datetime, json, subprocess, sys
random.seed(18)
today = datetime.date(2026, 12, 1)
now = "2026-12-01T03:00:00Z"
def iso(d): return d.isoformat()
def q(v): return "NULL" if v is None else "'" + str(v).replace("'", "''") + "'"
out = []
out.append(f"INSERT OR IGNORE INTO users (id,email,full_name,role,is_active,created_at,updated_at) VALUES ('usr_sales_mai','mai.sales@petvisa.local','Trần Ngọc Mai','sales',1,{q(now)},{q(now)});")
out.append(f"INSERT OR IGNORE INTO users (id,email,full_name,role,is_active,created_at,updated_at) VALUES ('usr_sales_khoa','khoa.sales@petvisa.local','Phạm Minh Khoa','sales',1,{q(now)},{q(now)});")
sales = ["usr_sales", "usr_sales_mai", "usr_sales_khoa", None]
owners = ["Nguyễn Thu Hà","Lê Hoàng Nam","Trần Bảo Ngọc","Phạm Quốc Huy","Võ Thanh Tâm","Đặng Minh Thư","Bùi Gia Bảo","Hoàng Lan Anh","Đỗ Khánh Linh","Ngô Đức Thịnh","Dương Mỹ Tiên","Lý Thành Công","Mai Phương Thảo","Huỳnh Tấn Phát","Phan Ngọc Diệp","Vũ Hải Đăng","Trịnh Kim Ngân","Châu Gia Hân","Tạ Quang Vinh","Lâm Bích Trâm","Cao Nhật Minh","Hồ Thị Yến","Kiều Anh Tuấn","Quách Tú Uyên","Tôn Nữ Vy","Lưu Đình Khôi","Mạc Thu Trang","Sơn Bảo Châu"]
pets = [("Mochi","cat"),("Bơ","dog"),("Sushi","cat"),("Lucky","dog"),("Miu","cat"),("Kem","dog"),("Đậu","dog"),("Na","cat"),("Coca","dog"),("Bông","dog"),("Mít","cat"),("Gấu","dog"),("Su","cat"),("Tofu","dog"),("Milo","dog"),("Luna","cat"),("Xoài","dog"),("Bin","dog"),("Mây","cat"),("Rocky","dog"),("Cốm","cat"),("Pudding","dog"),("Tiêu","cat"),("Nấm","dog"),("Bắp","dog"),("Kiwi","cat"),("Mun","cat"),("Simba","dog")]
dests = [("dst_us","US"),("dst_us","US"),("dst_eu","EU"),("dst_eu","EU"),("dst_ca","CA"),("dst_jp","JP"),("dst_au","AU")]
stages = ["lead","consult_quote","consult_quote","deposit","deposit","documents","documents","documents","documents","operation","operation","flight","complete","complete"]
ck = json.loads(subprocess.check_output(["npx","wrangler","d1","execute","petvisa-crm","--local","--persist-to",sys.argv[1],"--json","--command","select id,destination_template_id,item_key,label,customer_provides,is_required,sort_order from destination_checklist_items"], cwd="/workspace/petvisa-crm", stderr=subprocess.DEVNULL))[0]["results"]
bydest = {}
for r in ck: bydest.setdefault(r["destination_template_id"], []).append(r)
ms_labels = [("vaccine","Tiêm phòng dại"),("titer","Xét nghiệm kháng thể"),("health_cert","Khám sức khoẻ, cấp giấy"),("endorsement","Chi cục xác nhận"),("booking","Chốt chỗ cho bé"),("flight","Ngày bay")]
task_titles = ["Gọi ba mẹ nhắc gửi hộ chiếu","Hẹn bé tiêm phòng dại","Gửi mẫu xét nghiệm kháng thể","Xin xác nhận Chi cục","Chốt lồng vận chuyển","Nhắc ba mẹ chuyển khoản phần còn lại","Đặt lịch khám sức khoẻ","Gửi bộ hồ sơ cho hãng bay"]
for i in range(28):
    n = i + 1
    cid, pid, csid = f"cus_demo{n:02d}", f"pet_demo{n:02d}", f"cas_demo{n:02d}"
    name = owners[i]; pname, sp = pets[i]
    phone = f"09{random.randint(10000000, 99999999)}"
    st = stages[i % len(stages)]
    dst, cc = dests[i % len(dests)]
    s_id = sales[i % 4] if i % 7 else "usr_sales_mai"
    upd = datetime.datetime(2026, 12, 1, 9, 0) - datetime.timedelta(hours=random.randint(1, 24 * 20))
    offs = [None, 3, 6, 10, 18, 25, 40, 75, -5, None, 5, 14]
    off = offs[i % len(offs)]
    if st == "complete": off = -random.randint(3, 40)
    if st in ("operation", "flight") and (off is None or off < 0): off = random.choice([2, 4, 9])
    travel = iso(today + datetime.timedelta(days=off)) if off is not None else None
    out.append(f"INSERT OR IGNORE INTO customers (id,full_name,phone,zalo_id,status,created_at,updated_at) VALUES ({q(cid)},{q(name)},{q(phone)},NULL,'active',{q(now)},{q(now)});")
    out.append(f"INSERT OR IGNORE INTO pets (id,customer_id,name,species,created_at,updated_at) VALUES ({q(pid)},{q(cid)},{q(pname)},{q(sp)},{q(now)},{q(now)});")
    out.append(f"INSERT OR IGNORE INTO pet_owners (id,pet_id,customer_id,relation,is_primary,created_at,updated_at) VALUES ({q('pow_demo%02d'%n)},{q(pid)},{q(cid)},'primary',1,{q(now)},{q(now)});")
    out.append(f"INSERT OR IGNORE INTO cases (id,case_number,customer_id,pet_id,destination_country_code,destination_template_id,service_type,current_stage,owner_sales_id,owner_document_id,travel_date,currency,created_at,updated_at) VALUES ({q(csid)},{q('PV-2026-%04d'%(300+n))},{q(cid)},{q(pid)},{q(cc)},{q(dst)},'relocation',{q(st)},{q(s_id)},'usr_docs',{q(travel)},'VND',{q(now)},{q(upd.strftime('%Y-%m-%dT%H:%M:%SZ'))});")
    items = bydest.get(dst, [])
    prog = {"lead":0.0,"consult_quote":0.1,"deposit":0.3,"documents":0.55,"operation":0.85,"flight":1,"complete":1}[st]
    for k, it in enumerate(items):
        r = random.random()
        status = "verified" if r < prog else ("received" if r < prog + 0.15 else "missing")
        due = None
        if status != "verified" and travel and k % 3 == 0: due = random.choice([7, 14, 30])
        out.append(f"INSERT OR IGNORE INTO case_checklist_items (id,case_id,template_item_id,item_key,label,customer_provides,is_required,status,sort_order,due_days_before_flight,created_at,updated_at) VALUES ({q('cci_demo%02d_%02d'%(n,k))},{q(csid)},{q(it['id'])},{q(it['item_key'])},{q(it['label'])},{it['customer_provides']},{it['is_required']},{q(status)},{it['sort_order']},{'NULL' if due is None else due},{q(now)},{q(now)});")
    if st != "complete":
        mk, ml = ms_labels[i % len(ms_labels)]
        pd = today + datetime.timedelta(days=random.choice([-4, -1, 0, 2, 5, 9]))
        out.append(f"INSERT OR IGNORE INTO case_milestones (id,case_id,milestone_key,label,planned_date,sort_order,created_at,updated_at) VALUES ({q('cms_demo%02d'%n)},{q(csid)},'custom',{q(ml)},{q(iso(pd))},10,{q(now)},{q(now)});")
        if i % 2 == 0:
            due = today + datetime.timedelta(days=random.choice([-2, 0, 1, 3, 6]))
            out.append(f"INSERT OR IGNORE INTO tasks (id,case_id,title,task_type,status,due_at,created_at,updated_at) VALUES ({q('tsk_demo%02d'%n)},{q(csid)},{q(task_titles[i % len(task_titles)])},'other','open',{q(iso(due))},{q(now)},{q(now)});")
open("/tmp/pv-demo-cases.sql", "w").write("\n".join(out) + "\n")
print(len(out), "lines")
