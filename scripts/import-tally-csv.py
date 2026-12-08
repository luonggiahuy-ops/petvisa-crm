#!/usr/bin/env python3
"""Nhập bài nộp Tally (CSV xuất từ Tally) vào CRM Petvisa.

Tái sử dụng logic webhook hiện có: ghi vào tally_submissions rồi gọi
POST /api/tally/submissions/:id/reprocess (cùng processSubmission / tạo ca
như bài nộp live). Không xóa và không ghi đè trường đã có dữ liệu.

Chỉ chạy trên D1 local (bản sao prod). Đưa lên prod cần anh Huy duyệt.

Ví dụ (local, sau khi đã nạp bản sao prod vào persist-to):

  python3 scripts/import-tally-csv.py apply \\
    --db /workspace/petvisa-crm-tally-import-state/v3/d1/miniflare-D1DatabaseObject/b0338d1b92ce37719b03dfb59c7d06a5b7102e366e468e3c51952069bad77a35.sqlite \\
    --base-url http://127.0.0.1:8789 \\
    --files /workspace/petvisa-crm-tally-import-state/csv/tally-vi.csv \\
             /workspace/petvisa-crm-tally-import-state/csv/tally-en.csv \\
    --report /workspace/petvisa-crm-backups/tally-import-local-report.json

Sau khi duyệt, tạo SQL chỉ gồm dòng mới / điền chỗ trống:

  python3 scripts/import-tally-csv.py diff-sql \\
    --before /workspace/petvisa-crm-backups/prod-before-tally-import-20261201-1657.sqlite \\
    --after  <sqlite local sau nhập> \\
    --out    /workspace/petvisa-crm-backups/prod-tally-csv-import.sql

  npx wrangler d1 execute petvisa-crm --remote --file=/workspace/petvisa-crm-backups/prod-tally-csv-import.sql -y
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import re
import sqlite3
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlparse

CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

VN_FORM_ID = "MeZzyE"
VN_FORM_NAME = "Pet Visa – Đăng ký tư vấn vận chuyển thú cưng"
EN_FORM_NAME = "Pet Visa – Pet travel consultation (EN)"

PLACEHOLDER_NAMES = {
    "chua co",
    "chưa có",
    "n/a",
    "na",
    "khong ro",
    "không rõ",
    "unknown",
    "tbd",
    "chua biet",
    "chưa biết",
    "khong ro (pet cua khach)",
    "không rõ (pet của khách)",
}

# Nhãn tiếng Anh (form EN) → nhãn tiếng Việt (cùng mapping Tally hiện có).
EN_TO_VN = {
    "Your full name": "Họ và tên của bạn",
    "Email (Optional)": "Email (Không bắt buộc)",
    "Phone number (Zalo / WhatsApp / Viber)": "Số điện thoại (Zalo / WhatsApp / Viber)",
    "How would you like Pet Visa to contact you?": "Bạn muốn Pet Visa liên hệ qua đâu?",
    "Other contact channel": "Kênh liên hệ khác",
    "Where are you taking your pet?": "Bạn cần đưa bé đi đâu?",
    "Which date are you choosing?": "Bạn chọn ngày nào?",
    "Which date are you choosing? (Date not confirmed, just estimating the time frame)":
        "Bạn chọn ngày nào? (Chưa chốt ngày, chỉ tính khoảng thời gian)",
    "Expected flight date": "Ngày bay dự kiến",
    "Expected time frame": "Khoảng thời gian dự kiến",
    "Number of pets": "Số lượng bé",
    "Information about the remaining pets": "Thông tin các bé còn lại",
    "Destination country": "Nước đến",
    "Destination airport (if known)": "Sân bay đến (nếu đã biết)",
    "Which airport are you flying from?": "Bay đi từ sân bay nào?",
    "Departure country": "Nước đi",
    "Departure airport (if known)": "Sân bay đi (nếu đã biết)",
    "Which airport are you flying to in Vietnam?": "Bay về sân bay nào ở Việt Nam?",
    "Which province/city are you travelling from and to?": "Đi từ tỉnh/thành nào đến tỉnh/thành nào?",
    "Is there a transit / stopover point?": "Có điểm quá cảnh / trung chuyển không?",
    "Transit point (city / airport)": "Điểm quá cảnh (thành phố / sân bay)",
    "Are you flying with your pet?": "Bạn có bay cùng bé không?",
    "How will your pet travel?": "Hình thức vận chuyển bé",
    "Pet's name": "Tên bé",
    "Species?": "Bé là loài?",
    "What species?": "Loài gì?",
    "Breed?": "Bé thuộc giống?",
    "Estimated weight (kg)": "Cân nặng ước tính (kg)",
    "Age or date of birth": "Tuổi hoặc ngày sinh",
    "Does your pet have a microchip?": "Bé đã có microchip chưa?",
    "Microchip number (15 digits)": "Số microchip (15 số)",
    "Is your pet vaccinated against rabies?": "Bé đã có sổ tiêm vaccine chưa?",
    "Has your pet done the rabies antibody titre test (RNATT)?": "Bé đã xét nghiệm kháng thể dại (RNATT) chưa?",
    "Pet's name (2nd pet)": "Tên bé (bé 2)",
    "Species? (2nd pet)": "Bé là loài? (bé 2)",
    "Breed? (2nd pet)": "Bé thuộc giống? (bé 2)",
    "Estimated weight (kg) (2nd pet)": "Cân nặng ước tính (kg) (bé 2)",
    "Age or date of birth (2nd pet)": "Tuổi hoặc ngày sinh (bé 2)",
    "Does your pet have a microchip? (pet 2)": "Bé đã có microchip chưa? (bé 2)",
    "Microchip number (15 digits) (pet 2)": "Số microchip (15 số) (bé 2)",
    "Does pet 2 have a vaccination record?": "Bé đã có sổ tiêm vaccine chưa? (bé 2)",
    "Vaccination record photo (pet 2)": "Ảnh sổ vaccine (bé 2)",
    "Has pet 2 had a rabies antibody test (RNATT)?": "Bé đã xét nghiệm kháng thể dại (RNATT) chưa? (bé 2)",
    "RNATT test results (2nd pet)": "Kết quả xét nghiệm RNATT (bé 2)",
    "Pet 1 vaccination record photo": "Ảnh sổ vaccine (các trang có tem dại)",
    "Pet 1 RNATT test results": "Kết quả xét nghiệm RNATT",
    "Pet 2 vaccination record photo": "Ảnh sổ vaccine (bé 2)",
    "Pet 2 RNATT test results": "Kết quả xét nghiệm RNATT (bé 2)",
    "What other support do you need from Pet Visa?": "Bạn cần Pet Visa hỗ trợ thêm gì?",
    "What other support do you need from Pet Visa? (Export documents)":
        "Bạn cần Pet Visa hỗ trợ thêm gì? (Thủ tục giấy tờ xuất cảnh)",
    "What other support do you need from Pet Visa? (Import documents for Vietnam)":
        "Bạn cần Pet Visa hỗ trợ thêm gì? (Thủ tục nhập cảnh Việt Nam)",
    "What other support do you need from Pet Visa? (Flight booking / arrangement)":
        "Bạn cần Pet Visa hỗ trợ thêm gì? (Đặt vé / sắp xếp chuyến bay)",
    "What other support do you need from Pet Visa? (Airport drop-off for my pet)":
        "Bạn cần Pet Visa hỗ trợ thêm gì? (Tiễn bé tại sân bay)",
    "What other support do you need from Pet Visa? (Home pick-up)":
        "Bạn cần Pet Visa hỗ trợ thêm gì? (Đón bé tại nhà)",
    "What other support do you need from Pet Visa? (Door-to-door delivery at destination)":
        "Bạn cần Pet Visa hỗ trợ thêm gì? (Giao bé tận nơi tại điểm đến)",
    "What other support do you need from Pet Visa? (Not sure, I need advice)":
        "Bạn cần Pet Visa hỗ trợ thêm gì? (Chưa biết, cần Pet Visa tư vấn)",
    "What other support do you need from Pet Visa? (Other)":
        "Bạn cần Pet Visa hỗ trợ thêm gì? (Khác)",
    "How did you hear about Pet Visa?": "Bạn biết đến Pet Visa từ đâu?",
    "Additional notes (Do you want to send any message to Pet Visa?)":
        "Ghi chú thêm (Bạn có muốn nhắn gửi điều gì cho Pet Visa không?)",
    "Confirmation": "Xác nhận",
    "Confirmation (I confirm that the above information is accurate)":
        "Xác nhận (Tôi xác nhận thông tin trên là đúng sự thật)",
}

# key Tally của form MeZzyE (khớp bài nộp live) — gán khi nhãn trùng.
MEZZY_KEYS = {
    "Họ và tên của bạn": ("question_WeEELe", "INPUT_TEXT"),
    "Email (Không bắt buộc)": ("question_61jjgA", "INPUT_EMAIL"),
    "Số điện thoại (Zalo / WhatsApp / Viber)": ("question_Yo04aB", "INPUT_TEXT"),
    "Bạn muốn Pet Visa liên hệ qua đâu?": ("question_z0yYog", "MULTIPLE_CHOICE"),
    "Kênh liên hệ khác": ("question_x0MJ8y", "INPUT_TEXT"),
    "Bạn cần đưa bé đi đâu?": ("question_7JLLya", "MULTIPLE_CHOICE"),
    "Sân bay đến (nếu đã biết)": ("question_8Jaxe5", "INPUT_TEXT"),
    "Sân bay đi (nếu đã biết)": ("question_z0yYeR", "INPUT_TEXT"),
    "Có điểm quá cảnh / trung chuyển không?": ("question_gQWLy4", "MULTIPLE_CHOICE"),
    "Điểm quá cảnh (thành phố / sân bay)": ("question_y0exKx", "INPUT_TEXT"),
    "Bạn có bay cùng bé không?": ("question_l0e6rk", "MULTIPLE_CHOICE"),
    "Hình thức vận chuyển bé": ("question_JV8LaR", "MULTIPLE_CHOICE"),
    "Bạn chọn ngày nào?": ("question_A622Ey", "CHECKBOXES"),
    "Bạn chọn ngày nào? (Chưa chốt ngày, chỉ tính khoảng thời gian)": (
        "question_A622Ey_4a3e198f-4d83-4edf-bff0-3fab655a7bfd",
        "CHECKBOXES",
    ),
    "Ngày bay dự kiến": ("question_b2jjo6", "INPUT_DATE"),
    "Khoảng thời gian dự kiến": ("question_BLddre", "MULTIPLE_CHOICE"),
    "Số lượng bé": ("question_k0ee2r", "MULTIPLE_CHOICE"),
    "Thông tin các bé còn lại": ("question_2baAYV", "TEXTAREA"),
    "Nước đến": ("question_v0eelg", "INPUT_TEXT"),
    "Bay đi từ sân bay nào?": ("question_0bBOPy", "MULTIPLE_CHOICE"),
    "Nước đi": ("question_KP559g", "INPUT_TEXT"),
    "Bay về sân bay nào ở Việt Nam?": ("question_5ljx2o", "MULTIPLE_CHOICE"),
    "Đi từ tỉnh/thành nào đến tỉnh/thành nào?": ("question_LE77ey", "INPUT_TEXT"),
    "Tên bé": ("question_p0yyQ1", "INPUT_TEXT"),
    "Bé là loài?": ("question_1bddLg", "MULTIPLE_CHOICE"),
    "Loài gì?": ("question_V9QPza", "INPUT_TEXT"),
    "Bé thuộc giống?": ("question_MrNNWl", "INPUT_TEXT"),
    "Cân nặng ước tính (kg)": ("question_JVppQr", "INPUT_NUMBER"),
    "Tuổi hoặc ngày sinh": ("question_gQddEP", "INPUT_TEXT"),
    "Bé đã có microchip chưa?": ("question_r02LqN", "MULTIPLE_CHOICE"),
    "Số microchip (15 số)": ("question_41PvEX", "INPUT_TEXT"),
    "Bé đã có sổ tiêm vaccine chưa?": ("question_XRJJpP", "MULTIPLE_CHOICE"),
    "Ảnh sổ vaccine (các trang có tem dại)": ("question_8JaaXl", "FILE_UPLOAD"),
    "Bé đã xét nghiệm kháng thể dại (RNATT) chưa?": ("question_0bBBK9", "MULTIPLE_CHOICE"),
    "Kết quả xét nghiệm RNATT": ("question_z0yykk", "FILE_UPLOAD"),
    "Tên bé (bé 2)": ("question_Go9Rak", "INPUT_TEXT"),
    "Bé là loài? (bé 2)": ("question_Oj47Kg", "MULTIPLE_CHOICE"),
    "Bé thuộc giống? (bé 2)": ("question_V9QzXy", "INPUT_TEXT"),
    "Cân nặng ước tính (kg) (bé 2)": ("question_P21zLe", "INPUT_NUMBER"),
    "Tuổi hoặc ngày sinh (bé 2)": ("question_EBdxer", "INPUT_TEXT"),
    "Bé đã có microchip chưa? (bé 2)": ("question_j0GWga", "MULTIPLE_CHOICE"),
    "Số microchip (15 số) (bé 2)": ("question_2bOvVj", "INPUT_TEXT"),
    "Bé đã có sổ tiêm vaccine chưa? (bé 2)": ("question_41JKRY", "MULTIPLE_CHOICE"),
    "Bé đã xét nghiệm kháng thể dại (RNATT) chưa? (bé 2)": ("question_j06lX4", "MULTIPLE_CHOICE"),
    "Ảnh sổ vaccine (bé 2)": ("question_LE7O2j", "FILE_UPLOAD"),
    "Kết quả xét nghiệm RNATT (bé 2)": ("question_5ljxDQ", "FILE_UPLOAD"),
    "Ảnh bé": ("question_5ljjJN", "FILE_UPLOAD"),
    "Bạn cần Pet Visa hỗ trợ thêm gì?": ("question_XROEVY", "CHECKBOXES"),
    "Bạn cần Pet Visa hỗ trợ thêm gì? (Thủ tục giấy tờ xuất cảnh)": (
        "question_XROEVY_ffc60636-1443-4f3e-a3b7-d0809fec8172",
        "CHECKBOXES",
    ),
    "Bạn cần Pet Visa hỗ trợ thêm gì? (Thủ tục nhập cảnh Việt Nam)": (
        "question_XROEVY_7fb480b0-bd40-41a6-9215-b82dd4534702",
        "CHECKBOXES",
    ),
    "Bạn cần Pet Visa hỗ trợ thêm gì? (Đặt vé / sắp xếp chuyến bay)": (
        "question_XROEVY_8ef3f8c5-077e-4353-ae41-ca19182eefb4",
        "CHECKBOXES",
    ),
    "Bạn cần Pet Visa hỗ trợ thêm gì? (Tiễn bé tại sân bay)": (
        "question_XROEVY_ee6d7f13-08e1-439e-b325-e0dbb7f0c88c",
        "CHECKBOXES",
    ),
    "Bạn cần Pet Visa hỗ trợ thêm gì? (Đón bé tại nhà)": (
        "question_XROEVY_d26d8110-f18e-46b0-9556-62b6d2f2a18a",
        "CHECKBOXES",
    ),
    "Bạn cần Pet Visa hỗ trợ thêm gì? (Giao bé tận nơi tại điểm đến)": (
        "question_XROEVY_cd6d8c89-127c-4977-a675-6229297b693c",
        "CHECKBOXES",
    ),
    "Bạn cần Pet Visa hỗ trợ thêm gì? (Chưa biết, cần Pet Visa tư vấn)": (
        "question_XROEVY_e8e1ee3c-1605-46de-bc51-8c5be51f64e4",
        "CHECKBOXES",
    ),
    "Bạn cần Pet Visa hỗ trợ thêm gì? (Khác)": (
        "question_XROEVY_a7fb2edc-b95f-4539-be0b-118e7be105fe",
        "CHECKBOXES",
    ),
    "Bạn biết đến Pet Visa từ đâu?": ("question_8JjGvP", "MULTIPLE_CHOICE"),
    "Ghi chú thêm (Bạn có muốn nhắn gửi điều gì cho Pet Visa không?)": ("question_dZaaOr", "TEXTAREA"),
    "Xác nhận": ("question_Yo001N", "CHECKBOXES"),
    "Xác nhận (Tôi xác nhận thông tin trên là đúng sự thật)": (
        "question_Yo001N_4d092c0d-f1a0-47fb-aa97-0655399fd271",
        "CHECKBOXES",
    ),
}

FILE_LABEL_HINTS = (
    "ảnh",
    "photo",
    "file",
    "sổ vaccine",
    "rnatt",
    "upload",
)

# Bảng không đưa vào SQL prod (không phải kết quả nhập, hoặc do luồng local).
DIFF_SKIP_TABLES = {
    "d1_migrations",
    "sqlite_sequence",
    "rate_limits",
    "backup_parts",
    "backup_runs",
    "notification_runs",
    "sqlite_stat1",
    "sqlite_stat4",
}

DEV_EMAIL_DEFAULT = "huy.luong@petvisa.vn"
REVIEW_NOTE = "Nhập từ CSV Tally"


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def new_id(prefix: str) -> str:
    t = int(time.time() * 1000)
    time_part = ""
    for _ in range(10):
        time_part = CROCKFORD[t % 32] + time_part
        t //= 32
    acc = int.from_bytes(os.urandom(16), "big")
    rand_part = ""
    for _ in range(16):
        rand_part = CROCKFORD[acc % 32] + rand_part
        acc //= 32
    return f"{prefix}_{(time_part + rand_part).lower()}"


def norm_name(v: Any) -> str:
    s = str(v or "").strip().lower()
    s = re.sub(r"\s+", " ", s)
    # bỏ dấu để so placeholder
    s = (
        s.encode("utf-8")
        .decode("utf-8")
    )
    trans = str.maketrans("áàảãạăắằẳẵặâấầẩẫậéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵđ",
                          "aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd")
    s2 = s.translate(str.maketrans(
        "ÁÀẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬÉÈẺẼẸÊẾỀỂỄỆÍÌỈĨỊÓÒỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÚÙỦŨỤƯỨỪỬỮỰÝỲỶỸỴĐ",
        "áàảãạăắằẳẵặâấầẩẫậéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵđ",
    )).translate(trans)
    return s2


def is_placeholder_name(name: str) -> bool:
    n = norm_name(name)
    if not n:
        return True
    if n in PLACEHOLDER_NAMES:
        return True
    if n.startswith("khong ro") or n.startswith("chua co"):
        return True
    return False


def submitted_at_iso(raw: str) -> str:
    s = (raw or "").strip()
    if not s:
        return now_iso()
    s = s.replace(" ", "T")
    if re.match(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$", s):
        return s + "Z"
    if s.endswith("Z") or re.search(r"[+-]\d{2}:\d{2}$", s):
        return s
    return s + "Z" if "T" in s else now_iso()


def looks_like_url(v: str) -> bool:
    return "https://" in v or "http://" in v


def parse_file_value(raw: str) -> list[dict[str, str]]:
    urls = re.findall(r"https?://\S+", raw or "")
    out = []
    for u in urls:
        u = u.rstrip(".,;)")
        path = urlparse(u).path
        name = unquote(path.rsplit("/", 1)[-1] or "tally-file")
        out.append({"name": name, "url": u})
    return out


def coerce_value(label: str, raw: str, typ: str) -> Any:
    s = (raw or "").strip()
    if typ == "FILE_UPLOAD" or (looks_like_url(s) and any(h in label.lower() for h in FILE_LABEL_HINTS)):
        files = parse_file_value(s)
        return files if files else None
    if typ == "INPUT_NUMBER":
        try:
            n = float(s.replace(",", ".").split()[0])
            return int(n) if n == int(n) else n
        except (ValueError, IndexError):
            return s or None
    if typ == "CHECKBOXES" and s.lower() in ("true", "false", "1", "0", "yes", "no"):
        return s.lower() in ("true", "1", "yes")
    if typ == "INPUT_DATE" and s:
        return s[:10] if re.match(r"^\d{4}-\d{2}-\d{2}", s) else s
    return s if s else None


def rewrite_en_suffix(label: str) -> str:
    s = label
    s = re.sub(r"\(\s*2nd\s+pet\s*\)\s*$", "(bé 2)", s, flags=re.I)
    s = re.sub(r"\(\s*3rd\s+pet\s*\)\s*$", "(bé 3)", s, flags=re.I)
    s = re.sub(r"\(\s*(\d+)(?:st|nd|rd|th)\s+pet\s*\)\s*$", r"(bé \1)", s, flags=re.I)
    s = re.sub(r"\(\s*pet\s*(\d+)\s*\)\s*$", r"(bé \1)", s, flags=re.I)
    return s


def field_key_type(label: str) -> tuple[str, str]:
    if label in MEZZY_KEYS:
        return MEZZY_KEYS[label]
    # file fallback
    low = label.lower()
    if any(h in low for h in ("ảnh", "photo", "sổ vaccine", "rnatt")) and "chưa" not in low and "has " not in low and "already" not in low:
        if "http" in low or "ảnh" in low or "photo" in low or "kết quả" in low:
            return (f"csv_{re.sub(r'[^a-z0-9]+', '_', norm_name(label)).strip('_')}", "FILE_UPLOAD")
    return (f"csv_{re.sub(r'[^a-z0-9]+', '_', norm_name(label)).strip('_')}", "INPUT_TEXT")


def detect_locale(headers: list[str]) -> str:
    if "Họ và tên của bạn" in headers or "Tên bé" in headers:
        return "vi"
    return "en"


def read_csv_rows(path: Path) -> tuple[str, list[dict[str, str]]]:
    import io as _io
    text = path.read_text(encoding="utf-8-sig")
    # Dùng StringIO để giữ newline bên trong ô có dấu ngoặc kép.
    rows = list(csv.DictReader(_io.StringIO(text)))
    locale = detect_locale(list(rows[0].keys()) if rows else [])
    return locale, rows


def get_row(row: dict[str, str], *names: str) -> str:
    for n in names:
        if n in row and str(row[n] or "").strip():
            return str(row[n]).strip()
    # after EN->VN we still look at original keys
    return ""


def split_pet_names(raw: str) -> list[str]:
    s = (raw or "").strip()
    if not s:
        return []
    parts = re.split(r"\s*[,;/]\s*|\s+và\s+|\s+and\s+", s, flags=re.I)
    names = [re.sub(r"\s+", " ", p).strip(" -") for p in parts if p.strip()]
    return [n for n in names if n]


def parse_extra_weights(extra: str) -> dict[str, str]:
    """'Mi và Mao : 4.5kg\\nMiu : 5.5kg' -> {mi: 4.5, mao: 4.5, miu: 5.5}"""
    out: dict[str, str] = {}
    if not extra:
        return out
    for line in re.split(r"[\n;]+", extra):
        m = re.search(r"(.+?)[:：]\s*([\d.,]+)", line)
        if not m:
            continue
        w = m.group(2).replace(",", ".")
        names = split_pet_names(m.group(1))
        for n in names:
            out[norm_name(n)] = w
    return out


def apply_special_pet_rules(fields: list[dict[str, Any]], issues: list[str]) -> list[dict[str, Any]]:
    """Tách nhiều tên trong 'Tên bé', ẩn tên placeholder, điền cân nặng từ ghi chú."""
    by_label = {f["label"]: f for f in fields}

    def val(label: str) -> str:
        v = (by_label.get(label) or {}).get("value")
        return "" if v is None else str(v)

    def set_val(label: str, value: Any, typ: str | None = None) -> None:
        if label in by_label:
            by_label[label]["value"] = value
            return
        key, default_typ = field_key_type(label)
        fields.append({"key": key, "label": label, "type": typ or default_typ, "value": value})
        by_label[label] = fields[-1]

    name1 = val("Tên bé")
    name2 = val("Tên bé (bé 2)")
    extra = val("Thông tin các bé còn lại")
    try:
        npets = int(float(str(val("Số lượng bé") or "0").split()[0]))
    except ValueError:
        npets = 0

    # Placeholder
    for lab in ("Tên bé", "Tên bé (bé 2)"):
        n = val(lab)
        if n and is_placeholder_name(n):
            issues.append(f"Bỏ qua tên bé placeholder {n!r} ở {lab}")
            set_val(lab, None)

    name1 = val("Tên bé")
    name2 = val("Tên bé (bé 2)")

    # Tách "Mi, Miu, Mao" khi chưa có cột bé 2/3
    if name1 and not name2 and (npets >= 2 or "," in name1 or " và " in name1.lower()):
        names = split_pet_names(name1)
        if len(names) >= 2:
            issues.append(f"Tách {name1!r} thành {len(names)} bé: {', '.join(names)}")
            weights = parse_extra_weights(extra)
            species = val("Bé là loài?")
            breed = val("Bé thuộc giống?")
            age = val("Tuổi hoặc ngày sinh")
            chip = val("Số microchip (15 số)")
            w1 = val("Cân nặng ước tính (kg)")
            set_val("Tên bé", names[0])
            if weights.get(norm_name(names[0])):
                set_val("Cân nặng ước tính (kg)", weights[norm_name(names[0])], "INPUT_NUMBER")
            elif w1:
                set_val("Cân nặng ước tính (kg)", w1, "INPUT_NUMBER")
            for i, n in enumerate(names[1:], start=2):
                set_val(f"Tên bé (bé {i})", n)
                if species:
                    set_val(f"Bé là loài? (bé {i})", species, "MULTIPLE_CHOICE")
                if breed:
                    set_val(f"Bé thuộc giống? (bé {i})", breed)
                if age:
                    set_val(f"Tuổi hoặc ngày sinh (bé {i})", age)
                w = weights.get(norm_name(n))
                if w:
                    set_val(f"Cân nặng ước tính (kg) (bé {i})", w, "INPUT_NUMBER")
            # chip chỉ gắn bé 1 nếu có
            if chip and len(names) > 1:
                issues.append("Số microchip (nếu có) chỉ gắn cho bé 1 khi tách tên")

    # Fallback điểm đến: khi "Nước đến" trống, dùng "Bạn cần đưa bé đi đâu?"
    dest = val("Nước đến")
    trip = val("Bạn cần đưa bé đi đâu?")
    if not dest and trip:
        set_val("Nước đến", trip)
        issues.append(f"Nước đến trống, dùng 'Bạn cần đưa bé đi đâu?' = {trip!r}")
    return fields


def row_to_payload(row: dict[str, str], locale: str, issues: list[str]) -> dict[str, Any]:
    response_id = (row.get("Submission ID") or "").strip()
    submitted = submitted_at_iso(row.get("Submitted at") or "")
    fields: list[dict[str, Any]] = []
    used_keys: set[str] = set()

    for raw_label, raw_val in row.items():
        if raw_label in ("Submission ID", "Respondent ID", "Submitted at"):
            continue
        if raw_val is None or str(raw_val).strip() == "":
            continue
        label = raw_label
        if locale == "en":
            label = EN_TO_VN.get(raw_label, rewrite_en_suffix(raw_label))
            if label == raw_label:
                label = rewrite_en_suffix(EN_TO_VN.get(rewrite_en_suffix(raw_label), raw_label))
        key, typ = field_key_type(label)
        if key in used_keys:
            key = f"{key}_{len(used_keys)}"
        used_keys.add(key)
        value = coerce_value(label, str(raw_val), typ)
        if typ != "FILE_UPLOAD" and looks_like_url(str(raw_val)) and any(
            h in label.lower() for h in ("ảnh", "photo", "sổ vaccine", "kết quả", "rnatt")
        ):
            typ = "FILE_UPLOAD"
            value = parse_file_value(str(raw_val))
        fields.append({"key": key, "label": label, "type": typ, "value": value})

    apply_special_pet_rules(fields, issues)

    form_id = VN_FORM_ID if locale == "vi" else None
    form_name = VN_FORM_NAME if locale == "vi" else EN_FORM_NAME
    return {
        "eventId": f"csv-import-{response_id}",
        "eventType": "FORM_RESPONSE",
        "createdAt": submitted,
        "data": {
            "responseId": response_id,
            "submissionId": response_id,
            "respondentId": (row.get("Respondent ID") or "").strip() or None,
            "formId": form_id,
            "formName": form_name,
            "createdAt": submitted,
            "fields": fields,
            "importSource": "tally-csv",
        },
    }


def connect(db_path: Path) -> sqlite3.Connection:
    con = sqlite3.connect(str(db_path))
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys=OFF")
    con.execute("PRAGMA busy_timeout=8000")
    return con


def existing_response_ids(con: sqlite3.Connection) -> set[str]:
    return {r[0] for r in con.execute("SELECT response_id FROM tally_submissions") if r[0]}


def insert_submission(con: sqlite3.Connection, payload: dict[str, Any]) -> str:
    sid = new_id("tly")
    now = now_iso()
    data = payload["data"]
    con.execute(
        """
        INSERT INTO tally_submissions (
          id, event_id, response_id, form_id, form_name, submitted_at, raw_json,
          status, review_note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'new', ?, ?, ?)
        """,
        (
            sid,
            payload.get("eventId"),
            data["responseId"],
            data.get("formId"),
            data.get("formName"),
            data.get("createdAt") or now,
            json.dumps(payload, ensure_ascii=False),
            REVIEW_NOTE,
            now,
            now,
        ),
    )
    return sid


def http_json(url: str, method: str = "GET", body: Any = None, email: str = DEV_EMAIL_DEFAULT) -> dict[str, Any]:
    data = None if body is None else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        method=method,
        headers={
            "Content-Type": "application/json",
            "X-Dev-Email": email,
            "Accept": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw else {"ok": True}
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "replace")
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError:
            parsed = {"error": raw[:500]}
        parsed["_http"] = e.code
        return parsed


def extract_file_links(payload: dict[str, Any]) -> list[dict[str, str]]:
    out = []
    for f in payload.get("data", {}).get("fields") or []:
        if f.get("type") != "FILE_UPLOAD":
            continue
        val = f.get("value") or []
        if not isinstance(val, list):
            continue
        for item in val:
            if isinstance(item, dict) and item.get("url"):
                out.append({
                    "label": f"{f.get('label')}: {item.get('name') or 'tally-file'}",
                    "url": item["url"],
                    "file_name": item.get("name") or "tally-file",
                    "pet_index": pet_index_from_label(f.get("label") or ""),
                })
    return out


def pet_index_from_label(label: str) -> int:
    m = re.search(r"\(\s*bé\s*(\d+)\s*\)\s*$", label, re.I)
    return int(m.group(1)) if m else 1


def insert_file_links(con: sqlite3.Connection, submission_id: str) -> int:
    sub = con.execute(
        "SELECT pet_id, case_id, raw_json FROM tally_submissions WHERE id = ?",
        (submission_id,),
    ).fetchone()
    if not sub:
        return 0
    payload = json.loads(sub["raw_json"])
    existing = {
        r[0]
        for r in con.execute(
            "SELECT url FROM attachments WHERE tally_submission_id = ?",
            (submission_id,),
        )
        if r[0]
    }
    # Map pet index -> pet id from result_json if present
    pet_by_index: dict[int, str] = {}
    row2 = con.execute(
        "SELECT result_json FROM tally_submissions WHERE id = ?",
        (submission_id,),
    ).fetchone()
    if row2 and row2["result_json"]:
        result = json.loads(row2["result_json"])
        for p in result.get("pets") or []:
            if p.get("index") and p.get("pet_id"):
                pet_by_index[int(p["index"])] = p["pet_id"]
    n = 0
    now = now_iso()
    for f in extract_file_links(payload):
        if f["url"] in existing:
            continue
        pet_id = pet_by_index.get(f["pet_index"]) or sub["pet_id"]
        con.execute(
            """
            INSERT INTO attachments (
              id, kind, case_id, pet_id, tally_submission_id, label, url,
              file_name, source, uploaded_by, created_at
            ) VALUES (?, 'link', ?, ?, ?, ?, ?, ?, 'tally', 'usr_system', ?)
            """,
            (
                new_id("att"),
                sub["case_id"],
                pet_id,
                submission_id,
                f["label"],
                f["url"],
                f["file_name"],
                now,
            ),
        )
        existing.add(f["url"])
        n += 1
    return n


def fill_customer_blanks(con: sqlite3.Connection, customer_id: str, payload: dict[str, Any]) -> list[str]:
    """Chỉ điền trường đang trống từ bài nộp. Không ghi đè."""
    mapped_name = mapped_phone = mapped_email = ""
    for f in payload.get("data", {}).get("fields") or []:
        lab, val = f.get("label"), f.get("value")
        if val is None or str(val).strip() == "":
            continue
        if lab == "Họ và tên của bạn":
            mapped_name = str(val).strip()
        elif lab == "Số điện thoại (Zalo / WhatsApp / Viber)":
            mapped_phone = str(val).strip()
        elif lab == "Email (Không bắt buộc)":
            mapped_email = str(val).strip()
    cur = con.execute(
        "SELECT full_name, phone, email, source_detail FROM customers WHERE id = ?",
        (customer_id,),
    ).fetchone()
    if not cur:
        return []
    changes = []
    sets = []
    params: list[Any] = []
    if mapped_name and not (cur["full_name"] or "").strip():
        sets.append("full_name = ?")
        params.append(mapped_name)
        changes.append("full_name")
    if mapped_phone and not (cur["phone"] or "").strip():
        sets.append("phone = ?")
        params.append(mapped_phone)
        changes.append("phone")
    if mapped_email and not (cur["email"] or "").strip():
        sets.append("email = ?")
        params.append(mapped_email)
        changes.append("email")
    # source_detail: chỉ ghi đè nếu đang trống hoặc là dòng Tally gốc của chính lần nhập này
    detail = f"Tally import (CSV): {payload['data'].get('formName')} ({payload['data'].get('responseId')})"
    prev = cur["source_detail"] or ""
    if not prev:
        sets.append("source_detail = ?")
        params.append(detail)
        changes.append("source_detail")
    elif prev.startswith("Tally:") and payload["data"].get("responseId", "") in prev:
        # khách mới vừa tạo bởi processSubmission trong lần này
        sets.append("source_detail = ?")
        params.append(detail)
        changes.append("source_detail")
    if sets:
        sets.append("updated_at = ?")
        params.append(now_iso())
        params.append(customer_id)
        con.execute(f"UPDATE customers SET {', '.join(sets)} WHERE id = ?", params)
    return changes


def cmd_inspect(files: list[Path]) -> None:
    for path in files:
        locale, rows = read_csv_rows(path)
        dates = [r.get("Submitted at") or "" for r in rows]
        ids = [r.get("Submission ID") or "" for r in rows]
        print("=" * 60)
        print(f"file: {path}")
        print(f"form: {'tiếng Việt (MeZzyE)' if locale=='vi' else 'tiếng Anh'}")
        print(f"rows: {len(rows)}")
        print(f"dates: {min(dates) if dates else '-'} -> {max(dates) if dates else '-'}")
        print(f"submission ids: {', '.join(ids)}")



def cmd_reprocess_pending(args: argparse.Namespace, con: sqlite3.Connection) -> int:
    rows = list(con.execute(
        """
        SELECT id, response_id, raw_json, customer_id, result_json
        FROM tally_submissions
        WHERE review_note = ? AND (result_json IS NULL OR result_json = '')
        ORDER BY submitted_at, created_at
        """,
        (REVIEW_NOTE,),
    ))
    report: dict[str, Any] = {
        "started_at": now_iso(),
        "mode": "reprocess-pending",
        "db": args.db,
        "skipped_existing": [],
        "imported": [],
        "errors": [],
        "issues": [],
        "counts": {},
    }
    before = snapshot_counts(con)
    base = args.base_url.rstrip("/")
    try:
        health = http_json(f"{base}/health", email=args.dev_email)
    except Exception as e:
        print(f"Không gọi được {base}/health: {e}", file=sys.stderr)
        return 3
    print(f"health: {health}  pending={len(rows)}", flush=True)
    planned = []
    for row in rows:
        payload = json.loads(row["raw_json"])
        planned.append({
            "tally_id": row["id"],
            "payload": payload,
            "issues": [],
            "brief": {"response_id": row["response_id"], "form": payload.get("data", {}).get("formName")},
        })
        try:
            result = http_json(
                f"{base}/api/tally/submissions/{row['id']}/reprocess",
                method="POST",
                body={},
                email=args.dev_email,
            )
        except Exception as e:
            report["errors"].append({"response_id": row["response_id"], "tally_id": row["id"], "reason": str(e)})
            continue
        if result.get("_http") and result.get("_http") >= 400 and not result.get("ok"):
            report["errors"].append({
                "response_id": row["response_id"],
                "tally_id": row["id"],
                "reason": result.get("error") or result,
            })
            continue
        data = result.get("data") or result
        proc = data.get("result") if isinstance(data, dict) else None
        report["imported"].append({
            "response_id": row["response_id"],
            "tally_id": row["id"],
            "brief": planned[-1]["brief"],
            "issues": [],
            "result": proc,
            "warnings": (proc or {}).get("warnings") if isinstance(proc, dict) else None,
        })
        planned[-1]["result"] = proc

    n_links = 0
    fill_changes = []
    for item in planned:
        sid = item.get("tally_id")
        if not sid:
            continue
        n_links += insert_file_links(con, sid)
        sub = con.execute(
            "SELECT customer_id FROM tally_submissions WHERE id = ?",
            (sid,),
        ).fetchone()
        if sub and sub["customer_id"]:
            ch = fill_customer_blanks(con, sub["customer_id"], item["payload"])
            if ch:
                fill_changes.append({"tally_id": sid, "customer_id": sub["customer_id"], "fields": ch})
    con.commit()
    after = snapshot_counts(con)
    report["counts_before"] = before
    report["counts_after"] = after
    created_c = existing_c = created_p = existing_p = created_k = existing_k = 0
    unmatched_dest = []
    for rec in report["imported"]:
        proc = rec.get("result") or {}
        if not isinstance(proc, dict):
            continue
        if proc.get("customer_match") == "created":
            created_c += 1
        elif proc.get("customer_match") == "existing":
            existing_c += 1
        for p in proc.get("pets") or []:
            if p.get("pet_match") == "created":
                created_p += 1
            elif p.get("pet_match") == "existing":
                existing_p += 1
            if p.get("case_match") == "created":
                created_k += 1
            elif p.get("case_match") == "existing":
                existing_k += 1
        for w in proc.get("warnings") or []:
            if "điểm đến" in w.lower() or "destination" in w.lower():
                unmatched_dest.append({"response_id": rec["response_id"], "warning": w, "brief": rec["brief"]})
    report["counts"] = {
        "csv_rows": None,
        "skipped_already_in_tally": 0,
        "inserted_submissions": len(rows),
        "errors": len(report["errors"]),
        "new_customers": after["customers"] - before["customers"],
        "new_pets": after["pets"] - before["pets"],
        "new_cases": after["cases"] - before["cases"],
        "new_pet_owners": after["pet_owners"] - before["pet_owners"],
        "new_tally_submissions": after["tally_submissions"] - before["tally_submissions"],
        "file_links_added": n_links,
        "fill_blank_updates": fill_changes,
        "customers_created_by_process": created_c,
        "customers_matched_existing": existing_c,
        "pets_created_by_process": created_p,
        "pets_matched_existing": existing_p,
        "cases_created_by_process": created_k,
        "cases_matched_existing": existing_k,
        "unmatched_destinations": unmatched_dest,
    }
    report["finished_at"] = now_iso()
    write_report(args.report, report)
    print_summary(report)
    con.close()
    return 0 if not report["errors"] else 1


def cmd_apply(args: argparse.Namespace) -> int:
    db_path = Path(args.db)
    if not db_path.exists():
        print(f"Không thấy DB {db_path}", file=sys.stderr)
        return 2
    files = [Path(p) for p in args.files]
    con = connect(db_path)
    already = existing_response_ids(con)
    if args.reprocess_pending:
        return cmd_reprocess_pending(args, con)
    report: dict[str, Any] = {
        "started_at": now_iso(),
        "db": str(db_path),
        "files": [str(p) for p in files],
        "skipped_existing": [],
        "imported": [],
        "errors": [],
        "issues": [],
        "counts": {},
    }

    before = snapshot_counts(con)

    planned: list[dict[str, Any]] = []
    for path in files:
        locale, rows = read_csv_rows(path)
        for row in rows:
            rid = (row.get("Submission ID") or "").strip()
            issues: list[str] = []
            if not rid:
                report["errors"].append({"file": str(path), "reason": "Thiếu Submission ID", "row": row_brief(row, locale)})
                continue
            if rid in already:
                report["skipped_existing"].append({
                    "response_id": rid,
                    "reason": "Đã có trong tally_submissions",
                    "brief": row_brief(row, locale),
                })
                continue
            payload = row_to_payload(row, locale, issues)
            planned.append({
                "locale": locale,
                "file": str(path),
                "payload": payload,
                "issues": issues,
                "brief": row_brief(row, locale),
            })
            already.add(rid)  # tránh trùng trong chính các file CSV

    if args.dry_run_build_only:
        report["planned"] = [
            {
                "response_id": p["payload"]["data"]["responseId"],
                "form": p["payload"]["data"]["formName"],
                "issues": p["issues"],
                "brief": p["brief"],
                "field_count": len(p["payload"]["data"]["fields"]),
            }
            for p in planned
        ]
        write_report(args.report, report)
        print(json.dumps({k: report[k] for k in report if k != "planned"}, ensure_ascii=False, indent=2))
        print(f"Sẽ nhập {len(planned)} bài, bỏ qua {len(report['skipped_existing'])} bài đã có.")
        return 0

    # Insert all new submissions first (so wrangler sees them after a short settle).
    for item in planned:
        try:
            sid = insert_submission(con, item["payload"])
            item["tally_id"] = sid
        except Exception as e:
            report["errors"].append({
                "response_id": item["payload"]["data"]["responseId"],
                "reason": f"Không ghi tally_submissions: {e}",
                "brief": item["brief"],
            })
            item["tally_id"] = None
    con.commit()
    if args.insert_only:
        report["counts"] = {
            "csv_rows": sum(len(read_csv_rows(Path(p))[1]) for p in files),
            "skipped_already_in_tally": len(report["skipped_existing"]),
            "inserted_submissions": sum(1 for p in planned if p.get("tally_id")),
            "errors": len(report["errors"]),
        }
        report["pending"] = [
            {"tally_id": p.get("tally_id"), "response_id": p["payload"]["data"]["responseId"],
             "issues": p["issues"], "brief": p["brief"]}
            for p in planned if p.get("tally_id")
        ]
        write_report(args.report, report)
        print(f"Đã ghi {report['counts']['inserted_submissions']} bài vào tally_submissions. Chưa xử lý.")
        con.close()
        return 0 if not report["errors"] else 1

    base = args.base_url.rstrip("/")
    # health check
    try:
        health = http_json(f"{base}/health", email=args.dev_email)
    except Exception as e:
        print(f"Không gọi được {base}/health: {e}", file=sys.stderr)
        return 3
    print(f"health: {health}", flush=True)

    for item in planned:
        sid = item.get("tally_id")
        if not sid:
            continue
        rid = item["payload"]["data"]["responseId"]
        try:
            result = http_json(
                f"{base}/api/tally/submissions/{sid}/reprocess",
                method="POST",
                body={},
                email=args.dev_email,
            )
        except Exception as e:
            report["errors"].append({"response_id": rid, "tally_id": sid, "reason": str(e), "brief": item["brief"]})
            continue
        if result.get("_http") and result.get("_http") >= 400 and not result.get("ok"):
            report["errors"].append({
                "response_id": rid,
                "tally_id": sid,
                "reason": result.get("error") or result,
                "brief": item["brief"],
            })
            continue
        data = result.get("data") or result.get("result") or result
        # The API returns the submission, which has result
        proc = data.get("result") if isinstance(data, dict) else None
        if not proc and isinstance(result, dict) and "customer_id" in result:
            proc = result
        item["result"] = proc
        item["api"] = {k: data.get(k) for k in ("status", "customer_id", "pet_id", "case_id", "customer_match", "error") if isinstance(data, dict)}
        report["imported"].append({
            "response_id": rid,
            "tally_id": sid,
            "brief": item["brief"],
            "issues": item["issues"],
            "result": proc,
            "warnings": (proc or {}).get("warnings") if isinstance(proc, dict) else None,
        })

    # Post-process on DB
    n_links = 0
    fill_changes = []
    for item in planned:
        sid = item.get("tally_id")
        if not sid:
            continue
        n_links += insert_file_links(con, sid)
        sub = con.execute(
            "SELECT customer_id, customer_match FROM tally_submissions WHERE id = ?",
            (sid,),
        ).fetchone()
        if sub and sub["customer_id"]:
            ch = fill_customer_blanks(con, sub["customer_id"], item["payload"])
            if ch:
                fill_changes.append({"tally_id": sid, "customer_id": sub["customer_id"], "fields": ch})
    con.commit()

    after = snapshot_counts(con)
    report["counts_before"] = before
    report["counts_after"] = after
    report["counts"] = {
        "csv_rows": sum(len(read_csv_rows(Path(p))[1]) for p in files),
        "skipped_already_in_tally": len(report["skipped_existing"]),
        "inserted_submissions": sum(1 for p in planned if p.get("tally_id")),
        "errors": len(report["errors"]),
        "new_customers": after["customers"] - before["customers"],
        "new_pets": after["pets"] - before["pets"],
        "new_cases": after["cases"] - before["cases"],
        "new_pet_owners": after["pet_owners"] - before["pet_owners"],
        "new_tally_submissions": after["tally_submissions"] - before["tally_submissions"],
        "file_links_added": n_links,
        "fill_blank_updates": fill_changes,
    }
    # Classify created vs existing from results
    created_c = existing_c = created_p = existing_p = created_k = existing_k = 0
    unmatched_dest = []
    for rec in report["imported"]:
        proc = rec.get("result") or {}
        if not isinstance(proc, dict):
            continue
        if proc.get("customer_match") == "created":
            created_c += 1
        elif proc.get("customer_match") == "existing":
            existing_c += 1
        for p in proc.get("pets") or []:
            if p.get("pet_match") == "created":
                created_p += 1
            elif p.get("pet_match") == "existing":
                existing_p += 1
            if p.get("case_match") == "created":
                created_k += 1
            elif p.get("case_match") == "existing":
                existing_k += 1
        for w in proc.get("warnings") or []:
            if "điểm đến" in w.lower() or "diem den" in w.lower() or "destination" in w.lower():
                unmatched_dest.append({"response_id": rec["response_id"], "warning": w, "brief": rec["brief"]})
    report["counts"].update({
        "customers_created_by_process": created_c,
        "customers_matched_existing": existing_c,
        "pets_created_by_process": created_p,
        "pets_matched_existing": existing_p,
        "cases_created_by_process": created_k,
        "cases_matched_existing": existing_k,
        "unmatched_destinations": unmatched_dest,
    })
    report["finished_at"] = now_iso()
    write_report(args.report, report)
    print_summary(report)
    con.close()
    return 0 if not report["errors"] else 1


def row_brief(row: dict[str, str], locale: str) -> dict[str, str]:
    if locale == "vi":
        return {
            "name": (row.get("Họ và tên của bạn") or "").strip(),
            "phone": (row.get("Số điện thoại (Zalo / WhatsApp / Viber)") or "").strip(),
            "email": (row.get("Email (Không bắt buộc)") or "").strip(),
            "dest": (row.get("Nước đến") or row.get("Bạn cần đưa bé đi đâu?") or "").strip(),
            "pets": ", ".join(filter(None, [
                (row.get("Tên bé") or "").strip(),
                (row.get("Tên bé (bé 2)") or "").strip(),
            ])),
            "submitted_at": (row.get("Submitted at") or "").strip(),
        }
    return {
        "name": (row.get("Your full name") or "").strip(),
        "phone": (row.get("Phone number (Zalo / WhatsApp / Viber)") or "").strip(),
        "email": (row.get("Email (Optional)") or "").strip(),
        "dest": (row.get("Destination country") or row.get("Where are you taking your pet?") or "").strip(),
        "pets": ", ".join(filter(None, [
            (row.get("Pet's name") or "").strip(),
            (row.get("Pet's name (2nd pet)") or "").strip(),
        ])),
        "submitted_at": (row.get("Submitted at") or "").strip(),
    }


def snapshot_counts(con: sqlite3.Connection) -> dict[str, int]:
    out = {}
    for t in ("customers", "pets", "pet_owners", "cases", "tally_submissions",
              "attachments", "activity_logs", "case_milestones", "case_checklist_items",
              "case_stage_history"):
        try:
            out[t] = con.execute(f'SELECT count(*) FROM "{t}"').fetchone()[0]
        except sqlite3.Error:
            out[t] = -1
    return out


def write_report(path: str | None, report: dict[str, Any]) -> None:
    if not path:
        return
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Đã ghi báo cáo: {p}")


def print_summary(report: dict[str, Any]) -> None:
    c = report.get("counts") or {}
    print("\n===== TÓM TẮT NHẬP TALLY CSV (local) =====")
    print(f"Số dòng CSV: {c.get('csv_rows')}")
    print(f"Bỏ qua (đã có trong tally_submissions): {c.get('skipped_already_in_tally')}")
    print(f"Bài nộp mới: {c.get('inserted_submissions')}")
    print(f"Khách mới: {c.get('new_customers')} (process created={c.get('customers_created_by_process')}, khớp sẵn={c.get('customers_matched_existing')})")
    print(f"Bé mới: {c.get('new_pets')} (created={c.get('pets_created_by_process')}, khớp sẵn={c.get('pets_matched_existing')})")
    print(f"Ca mới: {c.get('new_cases')} (created={c.get('cases_created_by_process')}, khớp sẵn={c.get('cases_matched_existing')})")
    print(f"File (link Tally): {c.get('file_links_added')}")
    print(f"Lỗi: {c.get('errors')}")
    dests = c.get("unmatched_destinations") or []
    if dests:
        print(f"Chưa khớp điểm đến ({len(dests)}):")
        for d in dests:
            print(f"  - {d['response_id']}: {d['warning']} | {d['brief'].get('name')} / {d['brief'].get('dest')}")
    if report.get("errors"):
        print("Lỗi chi tiết:")
        for e in report["errors"]:
            print(f"  - {e}")


def sql_literal(v: Any) -> str:
    if v is None:
        return "NULL"
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return str(v)
    s = str(v).replace("'", "''")
    return "'" + s + "'"


def table_pk(con: sqlite3.Connection, table: str) -> list[str]:
    cols = list(con.execute(f'PRAGMA table_info("{table}")'))
    pks = [c[1] for c in cols if c[5]]
    return pks or [c[1] for c in cols]


def cmd_diff_sql(args: argparse.Namespace) -> int:
    before = connect(Path(args.before))
    after = connect(Path(args.after))
    tables = [r[0] for r in after.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY 1"
    )]
    chunks: list[str] = [
        "-- SQL nhập CSV Tally cho D1 prod (chỉ INSERT dòng mới + UPDATE điền chỗ trống).",
        "-- Tạo từ bản sao local. Không xóa dữ liệu. Chạy sau khi anh Huy duyệt.",
        "-- Lệnh: npx wrangler d1 execute petvisa-crm --remote --file=prod-tally-csv-import.sql -y",
        "PRAGMA defer_foreign_keys=TRUE;",
        "",
    ]
    summary = []
    for table in tables:
        if table in DIFF_SKIP_TABLES:
            continue
        pks = table_pk(after, table)
        cols = [c[1] for c in after.execute(f'PRAGMA table_info("{table}")')]
        before_rows = {
            tuple(r[k] for k in pks): r
            for r in before.execute(f'SELECT * FROM "{table}"')
        }
        after_rows = list(after.execute(f'SELECT * FROM "{table}"'))
        inserts = []
        updates = []
        for r in after_rows:
            key = tuple(r[k] for k in pks)
            if key not in before_rows:
                inserts.append(r)
            else:
                old = before_rows[key]
                changed = [c for c in cols if old[c] != r[c]]
                if changed:
                    updates.append((r, old, changed))
        if inserts:
            summary.append(f"{table}: +{len(inserts)} insert")
            chunks.append(f"-- {table}: {len(inserts)} INSERT")
            for r in inserts:
                vals = ", ".join(sql_literal(r[c]) for c in cols)
                colsql = ", ".join(f'"{c}"' for c in cols)
                chunks.append(f'INSERT INTO "{table}" ({colsql}) VALUES({vals});')
            chunks.append("")
        if updates:
            # Chỉ cho phép update một số bảng do nhập (điền trống / ghi chú / gắn id).
            allowed = {
                "customers": None,  # any changed cols, but we'll emit only changed
                "pets": None,
                "cases": None,
                "tally_submissions": None,
                "attachments": None,
                "pet_owners": None,
            }
            if table not in allowed:
                # Bỏ qua thay đổi ngoài phạm vi nhập (ví dụ 0018 đổi nhãn Canada).
                summary.append(f"{table}: {len(updates)} update BỎ QUA (không thuộc nhập CSV)")
                continue
            summary.append(f"{table}: {len(updates)} update")
            chunks.append(f"-- {table}: {len(updates)} UPDATE (chỉ cột đổi)")
            for r, old, changed in updates:
                # Không đụng updated_at-only noise is still emitted; fine.
                assigns = []
                for c in changed:
                    # Không ghi đè bằng NULL nếu cũ đã có giá trị (phòng hờ)
                    if r[c] is None and old[c] is not None:
                        continue
                    assigns.append(f'"{c}" = {sql_literal(r[c])}')
                if not assigns:
                    continue
                where = " AND ".join(f'"{k}" = {sql_literal(r[k])}' for k in pks)
                chunks.append(f'UPDATE "{table}" SET {", ".join(assigns)} WHERE {where};')
            chunks.append("")
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    text = "\n".join(chunks) + "\n-- Tóm tắt:\n" + "\n".join(f"-- {s}" for s in summary) + "\n"
    out.write_text(text, encoding="utf-8")
    print(f"Đã ghi {out} ({out.stat().st_size} bytes)")
    for s in summary:
        print(" ", s)
    return 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Nhập CSV Tally vào CRM Petvisa (local).")
    sub = p.add_subparsers(dest="cmd", required=True)

    p_ins = sub.add_parser("inspect", help="Xem nhanh các file CSV")
    p_ins.add_argument("--files", nargs="+", required=True)

    p_app = sub.add_parser("apply", help="Ghi bài nộp vào DB local rồi gọi reprocess")
    p_app.add_argument("--db", required=True)
    p_app.add_argument("--base-url", required=True, help="URL wrangler dev, ví dụ http://127.0.0.1:8789")
    p_app.add_argument("--files", nargs="+", required=True)
    p_app.add_argument("--dev-email", default=DEV_EMAIL_DEFAULT)
    p_app.add_argument("--report", default="")
    p_app.add_argument("--dry-run-build-only", action="store_true", help="Chỉ dựng payload, không ghi DB")
    p_app.add_argument("--insert-only", action="store_true", help="Chỉ ghi tally_submissions, chưa gọi API")
    p_app.add_argument("--reprocess-pending", action="store_true",
                       help="Chỉ gọi reprocess các bài review_note nhập CSV chưa có result_json")

    p_dif = sub.add_parser("diff-sql", help="Tạo SQL prod từ hai bản sqlite (trước/sau)")
    p_dif.add_argument("--before", required=True)
    p_dif.add_argument("--after", required=True)
    p_dif.add_argument("--out", required=True)

    args = p.parse_args(argv)
    if args.cmd == "inspect":
        cmd_inspect([Path(x) for x in args.files])
        return 0
    if args.cmd == "apply":
        return cmd_apply(args)
    if args.cmd == "diff-sql":
        return cmd_diff_sql(args)
    return 2


if __name__ == "__main__":
    sys.exit(main())
