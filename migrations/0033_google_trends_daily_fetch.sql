CREATE TABLE IF NOT EXISTS google_trends_request(task_id TEXT PRIMARY KEY, search_term TEXT NOT NULL, requested_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS google_trends_fetch_failure(search_term TEXT PRIMARY KEY, failed_at TEXT NOT NULL, reason TEXT NOT NULL);
