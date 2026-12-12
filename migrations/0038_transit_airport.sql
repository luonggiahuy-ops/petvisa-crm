-- Petvisa CRM v1.68 (0038): sân bay quá cảnh của ca. Bảng riêng (bảng cases đã gần giới hạn 100 cột của D1).
-- Chỉ THÊM bảng, không đụng dữ liệu cũ.
CREATE TABLE IF NOT EXISTS case_transit (
  case_id TEXT PRIMARY KEY REFERENCES cases(id) ON DELETE CASCADE,
  transit_airport TEXT,
  updated_at TEXT NOT NULL
);
