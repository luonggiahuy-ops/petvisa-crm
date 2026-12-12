-- v1.83: ca có chặng bay nhưng ngày bay của ca còn trống → lấy ngày khởi hành của chặng đầu tiên;
-- mốc "Ngày bay" (chưa bay, chưa có ngày) đi theo. Không ghi đè ngày bay đã có.
CREATE TABLE IF NOT EXISTS travel_date_fill_v183 (case_id TEXT, new_date TEXT, created_at TEXT);
INSERT INTO travel_date_fill_v183 (case_id, new_date, created_at)
SELECT cs.id, (SELECT MIN(substr(f.depart_date, 1, 10)) FROM flight_segments f WHERE f.case_id = cs.id AND length(IFNULL(f.depart_date, '')) >= 10),
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
FROM cases cs
WHERE IFNULL(cs.travel_date, '') = ''
  AND EXISTS (SELECT 1 FROM flight_segments f WHERE f.case_id = cs.id AND length(IFNULL(f.depart_date, '')) >= 10);
UPDATE cases SET travel_date = (SELECT new_date FROM travel_date_fill_v183 t WHERE t.case_id = cases.id),
       updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE id IN (SELECT case_id FROM travel_date_fill_v183);
UPDATE case_milestones SET planned_date = (SELECT new_date FROM travel_date_fill_v183 t WHERE t.case_id = case_milestones.case_id),
       updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE milestone_key = 'flight' AND IFNULL(actual_date, '') = '' AND IFNULL(planned_date, '') = ''
  AND case_id IN (SELECT case_id FROM travel_date_fill_v183);
