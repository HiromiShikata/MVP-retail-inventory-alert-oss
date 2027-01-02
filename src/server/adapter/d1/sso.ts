import type { SsoRepository, TenantSsoConfig } from "../../usecases/sso";
type ConfigRow = {
  tenantId: string;
  issuer: string;
  clientId: string;
  encryptedClientSecret: string;
  allowedDomains: string;
  required: number;
};
export class D1SsoRepository implements SsoRepository {
  constructor(private readonly db: D1Database) {}
  private config(row: ConfigRow): TenantSsoConfig {
    return {
      tenantId: row.tenantId,
      issuer: row.issuer,
      clientId: row.clientId,
      encryptedClientSecret: row.encryptedClientSecret,
      allowedDomains: JSON.parse(row.allowedDomains) as string[],
      required: row.required === 1,
    };
  }
  async getConfig(tenantId: string) {
    const row = await this.db
      .prepare(
        "SELECT tenant_id tenantId, issuer, client_id clientId, client_secret_encrypted encryptedClientSecret, allowed_domains allowedDomains, required FROM tenant_sso WHERE tenant_id=?",
      )
      .bind(tenantId)
      .first<ConfigRow>();
    return row ? this.config(row) : undefined;
  }
  async saveConfig(config: TenantSsoConfig) {
    await this.db
      .prepare(
        "INSERT INTO tenant_sso (tenant_id,issuer,client_id,client_secret_encrypted,allowed_domains,required,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(tenant_id) DO UPDATE SET issuer=excluded.issuer,client_id=excluded.client_id,client_secret_encrypted=excluded.client_secret_encrypted,allowed_domains=excluded.allowed_domains,required=excluded.required,updated_at=excluded.updated_at",
      )
      .bind(
        config.tenantId,
        config.issuer,
        config.clientId,
        config.encryptedClientSecret,
        JSON.stringify(config.allowedDomains),
        config.required ? 1 : 0,
        new Date().toISOString(),
      )
      .run();
  }
  async deleteConfig(tenantId: string) {
    await this.db
      .prepare("DELETE FROM tenant_sso WHERE tenant_id=?")
      .bind(tenantId)
      .run();
  }
  async findTenantIdsByDomain(domain: string) {
    const rows = (
      await this.db
        .prepare(
          "SELECT tenant_id tenantId, issuer, client_id clientId, client_secret_encrypted encryptedClientSecret, allowed_domains allowedDomains, required FROM tenant_sso",
        )
        .all<ConfigRow>()
    ).results;
    return rows
      .filter((row) =>
        this.config(row).allowedDomains.some(
          (item) => item.toLowerCase() === domain.toLowerCase(),
        ),
      )
      .map((row) => row.tenantId);
  }
  async createLoginState(
    stateHash: string,
    state: {
      tenantId: string;
      nonce: string;
      codeVerifier: string;
      expiresAt: string;
    },
  ) {
    await this.db
      .prepare("DELETE FROM sso_login_states WHERE expires_at <= ?")
      .bind(new Date().toISOString())
      .run();
    await this.db
      .prepare(
        "INSERT INTO sso_login_states (state_hash,tenant_id,nonce,code_verifier,expires_at) VALUES (?,?,?,?,?)",
      )
      .bind(
        stateHash,
        state.tenantId,
        state.nonce,
        state.codeVerifier,
        state.expiresAt,
      )
      .run();
  }
  async takeLoginState(stateHash: string) {
    const row = await this.db
      .prepare(
        "DELETE FROM sso_login_states WHERE state_hash=? RETURNING tenant_id tenantId, nonce, code_verifier codeVerifier, expires_at expiresAt",
      )
      .bind(stateHash)
      .first<{
        tenantId: string;
        nonce: string;
        codeVerifier: string;
        expiresAt: string;
      }>();
    return row ?? undefined;
  }
}
