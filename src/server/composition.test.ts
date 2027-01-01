import { describe, expect, it } from "vitest";
import { createSsoDeps } from "./composition";
import { saveTenantSso, type SsoRepository } from "./usecases/sso";

const repository = (): SsoRepository => ({
  getConfig: async () => undefined,
  saveConfig: async () => undefined,
  deleteConfig: async () => undefined,
  findTenantIdsByDomain: async () => [],
  createLoginState: async () => undefined,
  takeLoginState: async () => undefined,
});

describe("SSO composition", () => {
  it("keeps the worker available with a malformed encryption key", async () => {
    const deps = createSsoDeps({
      DB: {} as D1Database,
      ASSETS: { fetch: async () => new Response() },
      SSO_SECRET_ENCRYPTION_KEY: "malformed-key",
    });

    expect(deps.secretCipher).toBeNull();
    await expect(
      saveTenantSso(
        {
          sso: repository(),
          oidc: deps.oidc,
          cipher: deps.secretCipher,
          users: { get: async () => undefined },
          now: () => new Date("2033-05-18T03:33:20.000Z"),
        },
        {
          tenantId: "tenant-a",
          issuer: "https://idp.example.com",
          clientId: "client",
          clientSecret: "secret",
          allowedDomains: ["example.com"],
          required: true,
        },
      ),
    ).rejects.toThrow("SSOの暗号化鍵が設定されていません");
  });
});
