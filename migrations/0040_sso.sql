ALTER TABLE users ADD COLUMN email TEXT;
CREATE TABLE tenant_sso(tenant_id TEXT PRIMARY KEY, issuer TEXT NOT NULL, client_id TEXT NOT NULL, client_secret_encrypted TEXT NOT NULL, allowed_domains TEXT NOT NULL, required INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
CREATE TABLE sso_login_states(state_hash TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, nonce TEXT NOT NULL, code_verifier TEXT NOT NULL, expires_at TEXT NOT NULL);
ALTER TABLE login_challenges ADD COLUMN sso_issued INTEGER NOT NULL DEFAULT 0;
