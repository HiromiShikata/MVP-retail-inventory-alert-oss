import type { TenantSsoConfig, SsoRepository } from "../../usecases/sso";
export class MemorySsoRepository implements SsoRepository {
  private configs = new Map<string, TenantSsoConfig>();
  private states = new Map<
    string,
    { tenantId: string; nonce: string; codeVerifier: string; expiresAt: string }
  >();
  async getConfig(id: string) {
    return this.configs.get(id);
  }
  async saveConfig(config: TenantSsoConfig) {
    this.configs.set(config.tenantId, config);
  }
  async deleteConfig(id: string) {
    this.configs.delete(id);
  }
  async findTenantIdsByDomain(domain: string) {
    const normalized = domain.toLowerCase();
    return [...this.configs.values()]
      .filter((config) =>
        config.allowedDomains.some((item) => item.toLowerCase() === normalized),
      )
      .map((config) => config.tenantId);
  }
  async createLoginState(
    hash: string,
    state: {
      tenantId: string;
      nonce: string;
      codeVerifier: string;
      expiresAt: string;
    },
  ) {
    const now = Date.now();
    for (const [hash, existing] of this.states)
      if (new Date(existing.expiresAt).getTime() <= now) this.states.delete(hash);
    this.states.set(hash, state);
  }
  async takeLoginState(hash: string) {
    const state = this.states.get(hash);
    this.states.delete(hash);
    return state;
  }
}
