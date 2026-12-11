-- v1.55: danh xưng của khách (MR / MS) để hiện trên thẻ ca: "MS. Trần Thị Thanh Thu".
-- Chỉ THÊM cột. Để trống thì giao diện đoán theo chữ đầu tên ("Anh", "Chị", "Mr", "Ms"...).
ALTER TABLE customers ADD COLUMN salutation TEXT CHECK (salutation IS NULL OR salutation IN ('mr', 'ms'));
