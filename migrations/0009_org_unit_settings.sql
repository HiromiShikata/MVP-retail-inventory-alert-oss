CREATE TABLE IF NOT EXISTS org_unit_settings(tenant_id TEXT NOT NULL, org_unit_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(org_unit_id, key));
