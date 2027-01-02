import { describe, expect, it } from "vitest";
import {
  completeSsoLogin,
  getTenantSso,
  saveTenantSso,
  startSsoLogin,
} from "./sso";
import type { OidcClient, SsoRepository, TenantSsoConfig } from "./sso";
import type { User } from "./ports";

const config: TenantSsoConfig = {
  tenantId: "tenant-a",
  issuer: "https://idp.example.com",
  clientId: "client",
  encryptedClientSecret: "encrypted-secret",
  allowedDomains: ["example.com"],
  required: true,
};
const user: User = {
  id: "u1",
  displayName: "Alice",
  passwordHash: "hash",
  disabled: false,
  tenantId: "tenant-a",
  email: "Alice@Example.com",
};
class FakeSso implements SsoRepository {
  configs = new Map<string, TenantSsoConfig>();
  states = new Map<
    string,
    { tenantId: string; nonce: string; codeVerifier: string; expiresAt: string }
  >();
  async getConfig(id: string) {
    return this.configs.get(id);
  }
  async saveConfig(value: TenantSsoConfig) {
    this.configs.set(value.tenantId, value);
  }
  async deleteConfig(id: string) {
    this.configs.delete(id);
  }
  async findTenantIdsByDomain(domain: string) {
    return [...this.configs.values()]
      .filter((value) => value.allowedDomains.includes(domain))
      .map((value) => value.tenantId);
  }
  async createLoginState(
    hash: string,
    value: {
      tenantId: string;
      nonce: string;
      codeVerifier: string;
      expiresAt: string;
    },
  ) {
    this.states.set(hash, value);
  }
  async takeLoginState(hash: string) {
    const value = this.states.get(hash);
    this.states.delete(hash);
    return value;
  }
}
const oidc: OidcClient = {
  discover: async () => ({
    issuer: config.issuer,
    authorizationEndpoint: "https://idp.example.com/auth",
    tokenEndpoint: "https://idp.example.com/token",
    jwksUri: "https://idp.example.com/jwks",
  }),
  exchangeCode: async () => ({ idToken: "signed" }),
  verifyIdTokenSignature: async () => ({
    iss: config.issuer,
    aud: config.clientId,
    exp: 2_000_000_001,
    nonce: "nonce",
    email: user.email,
    email_verified: true,
  }),
};
const deps = (sso: FakeSso) => ({
  sso,
  oidc,
  cipher: {
    encrypt: async (plaintext: string) => `encrypted:${plaintext}`,
    decrypt: async (ciphertext: string) => ciphertext.replace("encrypted:", ""),
  },
  now: () => new Date("2033-05-18T03:33:20.000Z"),
  users: {
    get: async (id: string) => (id === user.id ? user : undefined),
    upsert: async () => undefined,
    findByTenantAndEmail: async (tenantId: string, email: string) =>
      tenantId === user.tenantId &&
      email.toLowerCase() === user.email?.toLowerCase()
        ? [user]
        : [],
  },
});

describe("SSO usecases", () => {
  it("saves and reads a secret-free tenant view while retaining an omitted secret", async () => {
    const sso = new FakeSso();
    const first = await saveTenantSso(deps(sso), {
      ...config,
      clientSecret: "secret",
    });
    const second = await saveTenantSso(deps(sso), {
      ...config,
      clientSecret: "",
    });
    expect(first).toEqual({
      tenantId: "tenant-a",
      issuer: config.issuer,
      clientId: "client",
      allowedDomains: ["example.com"],
      required: true,
      hasClientSecret: true,
    });
    expect(second).toEqual(first);
    expect(await getTenantSso(deps(sso), "tenant-a")).toEqual(first);
    expect(JSON.stringify(second)).not.toContain("secret");
    expect(sso.configs.get("tenant-a")?.encryptedClientSecret).toBe(
      "encrypted:secret",
    );
  });

  it("rejects a new secret without an encryption cipher and stores nothing", async () => {
    const sso = new FakeSso();
    await expect(
      saveTenantSso(
        { ...deps(sso), cipher: null },
        { ...config, clientSecret: "secret" },
      ),
    ).rejects.toThrow("SSOの暗号化鍵が設定されていません");
    expect(sso.configs.size).toBe(0);
  });

  it("fails the callback with token when the stored secret cannot be decrypted", async () => {
    const sso = new FakeSso();
    await sso.saveConfig(config);
    const current = {
      ...deps(sso),
      cipher: {
        encrypt: async (plaintext: string) => plaintext,
        decrypt: async () => {
          throw new Error("decrypt failed");
        },
      },
    };
    await startSsoLogin(current, {
      email: user.email!,
      redirectUri: "https://app.example.com/api/sso/callback",
      stateToken: "state",
      nonceToken: "nonce",
      codeVerifier: "verifier",
    });
    await expect(
      completeSsoLogin(current, {
        code: "code",
        state: "state",
        redirectUri: "https://app.example.com/api/sso/callback",
      }),
    ).resolves.toEqual({ kind: "failed", reason: "token" });
  });

  it("does not sign in a super-admin through tenant SSO", async () => {
    const sso = new FakeSso();
    await sso.saveConfig(config);
    const superAdmin = { ...user, roleId: "super-admin" };
    const current = {
      ...deps(sso),
      users: {
        ...deps(sso).users,
        findByTenantAndEmail: async () => [superAdmin],
      },
    };
    await startSsoLogin(current, {
      email: user.email!,
      redirectUri: "https://app.example.com/api/sso/callback",
      stateToken: "state",
      nonceToken: "nonce",
      codeVerifier: "verifier",
    });
    await expect(
      completeSsoLogin(current, {
        code: "code",
        state: "state",
        redirectUri: "https://app.example.com/api/sso/callback",
      }),
    ).resolves.toEqual({ kind: "failed", reason: "no-user" });
  });

  it("requires a new client secret when changing the issuer", async () => {
    const sso = new FakeSso();
    await saveTenantSso(deps(sso), { ...config, clientSecret: "secret" });
    await expect(
      saveTenantSso(deps(sso), {
        ...config,
        issuer: "https://other.example.com",
        clientSecret: "",
      }),
    ).rejects.toThrow("発行者を変更する場合はClient secretを入力してください");
  });

  it("creates a PKCE authorization URL and consumes state on callback", async () => {
    const sso = new FakeSso();
    await sso.saveConfig(config);
    const current = deps(sso);
    const started = await startSsoLogin(current, {
      email: "Alice@Example.com",
      redirectUri: "https://app.example.com/api/sso/callback",
      stateToken: "state",
      nonceToken: "nonce",
      codeVerifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
    });
    expect(started?.redirectUrl).toContain("client_id=client");
    expect(started?.redirectUrl).toContain(
      "code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
    expect(started?.redirectUrl).toContain("scope=openid+email");
    expect(
      await completeSsoLogin(current, {
        code: "code",
        state: "state",
        redirectUri: "https://app.example.com/api/sso/callback",
      }),
    ).toEqual({ kind: "ok", user });
    expect(
      await completeSsoLogin(current, {
        code: "code",
        state: "state",
        redirectUri: "https://app.example.com/api/sso/callback",
      }),
    ).toEqual({ kind: "failed", reason: "state" });
  });

  it.each([
    ["unknown@example.net", null],
    ["Alice@Other.com", null],
  ])("does not start SSO for %s", async (email, expected) => {
    const sso = new FakeSso();
    await sso.saveConfig(config);
    expect(
      await startSsoLogin(deps(sso), {
        email,
        redirectUri: "https://app/callback",
        stateToken: "s",
        nonceToken: "n",
        codeVerifier: "v",
      }),
    ).toBe(expected);
  });
});
