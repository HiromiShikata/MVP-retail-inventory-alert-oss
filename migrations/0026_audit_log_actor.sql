ALTER TABLE action_log ADD COLUMN actor_user_id TEXT;
ALTER TABLE action_log ADD COLUMN actor_name TEXT;
INSERT OR IGNORE INTO role_permissions(role_id,permission_id) VALUES ('owner','audit-log-viewing');
