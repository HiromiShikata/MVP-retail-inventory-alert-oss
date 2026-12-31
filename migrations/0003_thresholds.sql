CREATE TABLE IF NOT EXISTS store_department_thresholds(store_id TEXT NOT NULL, department TEXT NOT NULL, threshold INTEGER NOT NULL, PRIMARY KEY(store_id, department));
INSERT OR IGNORE INTO store_department_thresholds(store_id, department, threshold)
SELECT sd.store_id, sd.department, CASE sd.department WHEN 'book' THEN 120 WHEN 'magazine' THEN 120 WHEN 'stationery' THEN 90 WHEN 'goods' THEN 120 WHEN 'trading-card' THEN 30 WHEN 'game' THEN 60 WHEN 'hobby' THEN 90 WHEN 'cd' THEN 180 WHEN 'gashapon' THEN 60 ELSE 60 END FROM store_departments sd;
