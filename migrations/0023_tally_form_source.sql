-- Dual Tally forms (EN pexZzZ + VN MeZzyE): lưu nguồn form trên bài nộp và trên ca.
-- Additive only. Không đụng dữ liệu cũ; form_source / intake_source để trống cho bản ghi đã có.
ALTER TABLE tally_submissions ADD COLUMN form_source TEXT;
ALTER TABLE cases ADD COLUMN intake_source TEXT;
CREATE INDEX IF NOT EXISTS idx_tally_form_source ON tally_submissions (form_source);
CREATE INDEX IF NOT EXISTS idx_cases_intake_source ON cases (intake_source);
