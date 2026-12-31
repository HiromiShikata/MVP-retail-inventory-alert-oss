CREATE TABLE user_totp(user_id TEXT PRIMARY KEY, secret TEXT NOT NULL, enabled_at TEXT, last_counter INTEGER, failed_attempts INTEGER NOT NULL DEFAULT 0, locked_until TEXT);
CREATE TABLE user_recovery_codes(user_id TEXT NOT NULL, code_hash TEXT NOT NULL, used_at TEXT, PRIMARY KEY(user_id, code_hash));
CREATE TABLE login_challenges(token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL);
ALTER TABLE tenants ADD COLUMN two_factor_required INTEGER NOT NULL DEFAULT 0;
