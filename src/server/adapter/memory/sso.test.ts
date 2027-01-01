import { describe, expect, it } from "vitest";
import { MemoryAuthDeps } from "./auth";
import { MemorySsoRepository } from "./sso";

describe("memory SSO repositories", () => {
  it("round-trips optional user email and consumes login state once", async () => {
    const auth = new MemoryAuthDeps();
    await auth.users.upsert({
      id: "u1",
      displayName: "Alice",
      passwordHash: "hash",
      disabled: false,
      tenantId: "t1",
      email: "Alice@Example.com",
    });
    expect((await auth.users.get("u1"))?.email).toBe("Alice@Example.com");
    const repo = new MemorySsoRepository();
    await repo.createLoginState("hash", {
      tenantId: "t1",
      nonce: "n",
      codeVerifier: "v",
      expiresAt: "2033-01-01T00:00:00.000Z",
    });
    expect(await repo.takeLoginState("hash")).toMatchObject({
      tenantId: "t1",
      nonce: "n",
    });
    expect(await repo.takeLoginState("hash")).toBeUndefined();
  });

  it("returns an expired login state for the usecase to reject", async () => {
    const repo = new MemorySsoRepository();
    await repo.createLoginState("expired", {
      tenantId: "t1",
      nonce: "n",
      codeVerifier: "v",
      expiresAt: "2000-01-01T00:00:00.000Z",
    });
    expect(await repo.takeLoginState("expired")).toMatchObject({
      tenantId: "t1",
      nonce: "n",
    });
  });

  it.each([
    ["example.com", ["t1"]],
    ["other.com", []],
  ])("finds tenants for domain %s", async (domain, expected) => {
    const repo = new MemorySsoRepository();
    await repo.saveConfig({
      tenantId: "t1",
      issuer: "https://idp.example",
      clientId: "c",
      encryptedClientSecret: "encrypted-s",
      allowedDomains: ["example.com"],
      required: false,
    });
    expect(await repo.findTenantIdsByDomain(domain)).toEqual(expected);
  });
});
