import { describe, expect, it, vi } from "vitest";
import { MemoryAuthDeps } from "../server/adapter/memory/auth";
import { MemorySsoRepository } from "../server/adapter/memory/sso";
import {
  createTotpSecret,
  totpCodeAtCounter,
  totpCounterAt,
} from "../server/domain/totp";
import { MemoryTwoFactorRepository } from "../server/adapter/memory/twoFactor";
import { hashPassword } from "../server/domain/passwordHash";
import { handleRequest, type ApiErrorLogEntry } from "./handler";

const request = (path: string, init?: RequestInit) =>
  new Request(`https://test.local${path}`, init);
const passwordHashPromise = hashPassword("secret");
const context = async (saasEnabled: boolean) => {
  const auth = new MemoryAuthDeps();
  const passwordHash = await passwordHashPromise;
  await auth.users.upsert({
    id: "owner",
    displayName: "Owner",
    passwordHash,
    disabled: false,
    tenantId: "tenant-a",
    roleId: "owner",
    email: "owner@example.com",
  });
  await auth.users.upsert({
    id: "super-admin",
    displayName: "Super admin",
    passwordHash,
    disabled: false,
    tenantId: "tenant-a",
    roleId: "super-admin",
    email: "admin@example.com",
  });
  await auth.users.upsert({
    id: "staff",
    displayName: "Staff",
    passwordHash,
    disabled: false,
    tenantId: "tenant-a",
    roleId: "staff",
    email: "staff@example.com",
  });
  return {
    auth,
    sso: new MemorySsoRepository(),
    oidc: {
      discover: async () => ({
        issuer: "https://idp.example",
        authorizationEndpoint: "https://idp.example/auth",
        tokenEndpoint: "https://idp.example/token",
        jwksUri: "https://idp.example/jwks",
      }),
      exchangeCode: async () => ({ idToken: "token" }),
      verifyIdTokenSignature: async () => ({}),
    },
    assets: { fetch: async () => new Response("asset") },
    secretCipher: {
      encrypt: async (value: string) => `encrypted:${value}`,
      decrypt: async (value: string) => value.replace("encrypted:", ""),
    },
    rateLimits: { disabledForLocalDevelopment: true },
    now: () => new Date("2033-05-18T03:33:20.000Z"),
    saasEnabled,
  };
};

const ssoConfig = {
  tenantId: "tenant-a",
  issuer: "https://idp.example",
  clientId: "client",
  encryptedClientSecret: "encrypted-secret",
  allowedDomains: ["example.com"],
  required: true,
};

const passwordLogin = (userId: string, password = "secret") =>
  request("/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ userId, password }),
  });

const expectSsoPasswordLoginRejected = async (
  current: Awaited<ReturnType<typeof context>>,
  userId: string,
) => {
  let sessionsCreated = 0;
  const createSession = current.auth.sessions.create;
  current.auth.sessions.create = async (...args) => {
    sessionsCreated += 1;
    await createSession(...args);
  };
  const response = await handleRequest(passwordLogin(userId), current);
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({
    error: "このテナントはSSOでログインしてください",
  });
  expect(response.headers.has("set-cookie")).toBe(false);
  expect(sessionsCreated).toBe(0);
};

const callbackForSsoUser = async (
  current: Awaited<ReturnType<typeof context>> & {
    logApiError?: (entry: ApiErrorLogEntry) => void;
  },
) => {
  const started = await handleRequest(
    request("/api/sso/start", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@example.com" }),
    }),
    current,
  );
  const stateCookie = started.headers.get("set-cookie")?.split(";")[0] ?? "";
  const startedBody = (await started.json()) as { redirectUrl: string };
  const redirectUrl = new URL(startedBody.redirectUrl);
  const state = redirectUrl.searchParams.get("state");
  const nonce = redirectUrl.searchParams.get("nonce");
  current.oidc.verifyIdTokenSignature = async () => ({
    iss: ssoConfig.issuer,
    aud: ssoConfig.clientId,
    exp: 2_000_000_001,
    nonce,
    email: "owner@example.com",
    email_verified: true,
  });
  const callback = await handleRequest(
    request(`/api/sso/callback?code=authorization-code&state=${state}`, {
      headers: { cookie: stateCookie },
    }),
    current,
  );
  return { callback, stateCookie };
};

describe("SSO HTTP routes", () => {
  it.each([false, undefined])(
    "returns 404 for SSO routes when SAAS_ENABLED is %s",
    async (saasEnabled) => {
      const current = await context(saasEnabled === true);
      const response = await handleRequest(request("/api/sso/status"), {
        ...current,
        saasEnabled,
      });
      expect(response.status).toBe(404);
    },
  );

  it("protects tenant settings, omits the client secret, and supports the owner", async () => {
    const current = await context(true);
    const denied = await handleRequest(
      request("/api/tenant-sso", {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          "x-tenant-id": "tenant-a",
        },
        body: JSON.stringify({
          issuer: "https://idp.example",
          clientId: "client",
          clientSecret: "secret",
          allowedDomains: ["example.com"],
          required: true,
        }),
      }),
      current,
    );
    expect(denied.status).toBe(403);
    const login = await handleRequest(
      request("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId: "owner", password: "secret" }),
      }),
      current,
    );
    const cookie = login.headers.get("set-cookie")?.split(";")[0] ?? "";
    const saved = await handleRequest(
      request("/api/tenant-sso", {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          "x-tenant-id": "tenant-a",
          cookie,
        },
        body: JSON.stringify({
          issuer: "https://idp.example",
          clientId: "client",
          clientSecret: "secret",
          allowedDomains: ["example.com"],
          required: true,
        }),
      }),
      current,
    );
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({
      tenantId: "tenant-a",
      issuer: "https://idp.example",
      clientId: "client",
      allowedDomains: ["example.com"],
      required: true,
      hasClientSecret: true,
    });
  });

  it("binds the login state to an HttpOnly cookie and expires it on a mismatched callback", async () => {
    const current = await context(true);
    await current.sso.saveConfig(ssoConfig);
    let providerCalls = 0;
    current.oidc.discover = async () => {
      providerCalls += 1;
      return {
        issuer: "https://idp.example",
        authorizationEndpoint: "https://idp.example/auth",
        tokenEndpoint: "https://idp.example/token",
        jwksUri: "https://idp.example/jwks",
      };
    };
    const started = await handleRequest(
      request("/api/sso/start", {
        method: "POST",
        body: JSON.stringify({ email: "owner@example.com" }),
        headers: { "content-type": "application/json" },
      }),
      current,
    );
    expect(started.status).toBe(200);
    const stateCookie = started.headers.get("set-cookie");
    expect(stateCookie).not.toBeNull();
    expect(stateCookie!).toMatch(
      /^sso_state=[^;]+; HttpOnly; Secure; SameSite=Lax; Path=\/api\/sso; Max-Age=600$/,
    );
    providerCalls = 0;
    const callback = await handleRequest(
      request("/api/sso/callback?code=code&state=wrong", {
        headers: { cookie: stateCookie?.split(";")[0] ?? "" },
      }),
      current,
    );
    expect(callback.headers.get("location")).toBe("/?ssoError=state");
    expect(callback.headers.get("set-cookie")).toMatch(
      /^sso_state=; HttpOnly; Secure; SameSite=Lax; Path=\/api\/sso; Max-Age=0$/,
    );
    expect(providerCalls).toBe(0);
  });

  it("audits successful settings changes without storing the secret or ciphertext", async () => {
    const current = await context(true);
    const rows: unknown[][] = [];
    const cipher = {
      encrypt: async (value: string) => `encrypted:${value}`,
      decrypt: async (value: string) => value.replace("encrypted:", ""),
    };
    const owner = await handleRequest(passwordLogin("owner"), current);
    const sessionCookie = owner.headers.get("set-cookie")?.split(";")[0] ?? "";
    const response = await handleRequest(
      request("/api/tenant-sso", {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          "x-tenant-id": "tenant-a",
          cookie: sessionCookie,
        },
        body: JSON.stringify({
          issuer: "https://idp.example",
          clientId: "client",
          clientSecret: "secret",
          allowedDomains: ["example.com"],
          required: true,
        }),
      }),
      {
        ...current,
        secretCipher: cipher,
        depsForTenant: () =>
          ({
            actions: {
              append: async (...values: unknown[]) => rows.push(values),
            },
          }) as never,
      },
    );
    expect(response.status).toBe(200);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.[0]).toBe("sso-settings");
    expect(rows[0]?.[1]).toBe("tenant-a");
    expect(JSON.stringify(rows[0])).not.toContain("secret");
    expect(rows[0]?.[3]).toMatchObject({ clientSecretChanged: true });
  });

  it("rejects a valid password before issuing a two-factor challenge when SSO is required", async () => {
    const current = await context(true);
    await current.sso.saveConfig(ssoConfig);
    await expectSsoPasswordLoginRejected(current, "owner");
  });

  it.each([
    [false, 1],
    [true, 2],
  ])("derives password hashes according to the SAAS_ENABLED login flow when SAAS_ENABLED is %s", async (saasEnabled, expectedDerivations) => {
    const current = await context(saasEnabled);
    const deriveBits = vi.spyOn(crypto.subtle, "deriveBits");
    try {
      const response = await handleRequest(passwordLogin("owner"), current);
      expect(response.status).toBe(200);
      expect(deriveBits).toHaveBeenCalledTimes(expectedDerivations);
    } finally {
      deriveBits.mockRestore();
    }
  });

  it("allows owner and staff password login when SAAS_ENABLED is off despite required SSO", async () => {
    const current = await context(false);
    await current.sso.saveConfig(ssoConfig);

    for (const userId of ["owner", "staff"]) {
      const response = await handleRequest(passwordLogin(userId), current);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ userId });
      expect(response.headers.has("set-cookie")).toBe(true);
    }
  });

  it("rejects tenant-required two-factor login without exposing a challenge or creating a session", async () => {
    const current = await context(true);
    await current.auth.twoFactor.setRequiredForTenant("tenant-a", true);
    await current.sso.saveConfig(ssoConfig);
    await expectSsoPasswordLoginRejected(current, "owner");
  });

  it("rejects enrolled-user two-factor login without exposing a challenge or creating a session", async () => {
    const current = await context(true);
    const secret = createTotpSecret();
    await current.auth.twoFactor.savePendingEnrollment("owner", secret);
    await current.auth.twoFactor.enableEnrollment(
      "owner",
      "2033-05-17T00:00:00.000Z",
      [],
    );
    await current.sso.saveConfig(ssoConfig);
    await expectSsoPasswordLoginRejected(current, "owner");
  });

  it("redirects an enrolled SSO user to two-factor verification without creating a session", async () => {
    const current = await context(true);
    const secret = createTotpSecret();
    await current.auth.twoFactor.savePendingEnrollment("owner", secret);
    await current.auth.twoFactor.enableEnrollment(
      "owner",
      "2033-05-17T00:00:00.000Z",
      [],
    );
    await current.sso.saveConfig(ssoConfig);
    const sessionsCreated = vi.spyOn(current.auth.sessions, "create");
    const { callback, stateCookie } = await callbackForSsoUser(current);
    expect(callback.status).toBe(302);
    const location = callback.headers.get("location") ?? "";
    expect(location.startsWith("/#ssoTwoFactor=")).toBe(true);
    expect(JSON.parse(decodeURIComponent(location.split("=")[1] ?? ""))).toMatchObject({
      twoFactor: "verify",
      challengeToken: expect.any(String),
    });
    expect(sessionsCreated).not.toHaveBeenCalled();
    expect(callback.headers.get("set-cookie")).toMatch(
      /^sso_state=; HttpOnly; Secure; SameSite=Lax; Path=\/api\/sso; Max-Age=0$/,
    );
    expect(stateCookie).not.toBe("");
  });

  it("redirects a tenant-required SSO user to two-factor enrollment without creating a session", async () => {
    const current = await context(true);
    await current.auth.twoFactor.setRequiredForTenant("tenant-a", true);
    await current.sso.saveConfig(ssoConfig);
    const sessionsCreated = vi.spyOn(current.auth.sessions, "create");
    const { callback } = await callbackForSsoUser(current);
    expect(callback.status).toBe(302);
    const location = callback.headers.get("location") ?? "";
    const body = JSON.parse(decodeURIComponent(location.split("=")[1] ?? ""));
    expect(body).toMatchObject({
      twoFactor: "enroll",
      challengeToken: expect.any(String),
      secret: expect.any(String),
      otpauthUri: expect.any(String),
    });
    expect(sessionsCreated).not.toHaveBeenCalled();
    expect(callback.headers.get("set-cookie")).toMatch(
      /^sso_state=; HttpOnly; Secure; SameSite=Lax; Path=\/api\/sso; Max-Age=0$/,
    );
  });

  it("completes an SSO-issued two-factor challenge and records one login audit entry", async () => {
    const current = await context(true);
    const secret = createTotpSecret();
    await current.auth.twoFactor.savePendingEnrollment("owner", secret);
    await current.auth.twoFactor.enableEnrollment(
      "owner",
      "2033-05-17T00:00:00.000Z",
      [],
    );
    await current.sso.saveConfig(ssoConfig);
    const rows: unknown[][] = [];
    const withAudit = {
      ...current,
      depsForTenant: () => ({
        actions: { append: async (...values: unknown[]) => rows.push(values) },
      }),
    };
    const { callback } = await callbackForSsoUser(withAudit);
    const location = callback.headers.get("location") ?? "";
    const { challengeToken } = JSON.parse(
      decodeURIComponent(location.split("=")[1] ?? ""),
    ) as { challengeToken: string };
    const verify = await handleRequest(
      request("/api/auth/login/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          challengeToken,
          code: await totpCodeAtCounter(
            secret,
            totpCounterAt(current.now().getTime()),
          ),
        }),
      }),
      withAudit,
    );
    expect(verify.status).toBe(200);
    expect(verify.headers.has("set-cookie")).toBe(true);
    expect(rows.filter((row) => row[0] === "login")).toHaveLength(1);
  });

  it("does not create a session and logs a callback error when two-factor challenge creation fails", async () => {
    const current = await context(true);
    const secret = createTotpSecret();
    await current.auth.twoFactor.savePendingEnrollment("owner", secret);
    await current.auth.twoFactor.enableEnrollment(
      "owner",
      "2033-05-17T00:00:00.000Z",
      [],
    );
    await current.sso.saveConfig(ssoConfig);
    current.auth.twoFactor.createChallenge = async () => {
      throw new Error("two-factor repository unavailable");
    };
    const logged: unknown[] = [];
    const sessionsCreated = vi.spyOn(current.auth.sessions, "create");
    const { callback } = await callbackForSsoUser({
      ...current,
      logApiError: (entry) => logged.push(entry),
    });
    expect(callback.status).toBe(302);
    expect(callback.headers.get("location")).not.toContain("ssoTwoFactor");
    expect(callback.headers.get("set-cookie")).not.toContain("session=");
    expect(sessionsCreated).not.toHaveBeenCalled();
    expect(logged).toHaveLength(1);
    expect(JSON.stringify(logged)).toContain("two-factor repository unavailable");
  });

  it("does not reveal required SSO for an invalid password", async () => {
    const current = await context(true);
    await current.sso.saveConfig(ssoConfig);
    const response = await handleRequest(
      passwordLogin("owner", "wrong"),
      current,
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: "IDまたはパスワードが正しくありません",
    });
  });

  it.each(["/api/auth/login/verify", "/api/auth/login/enroll"])(
    "rejects a challenge issued before SSO became required at %s",
    async (path) => {
      const current = await context(true);
      const twoFactor = current.auth.twoFactor as MemoryTwoFactorRepository;
      await twoFactor.setRequiredForTenant("tenant-a", path.endsWith("enroll"));
      if (path.endsWith("verify")) {
        const secret = createTotpSecret();
        await twoFactor.savePendingEnrollment("owner", secret);
        await twoFactor.enableEnrollment(
          "owner",
          "2033-05-17T00:00:00.000Z",
          [],
        );
      }
      const login = await handleRequest(passwordLogin("owner"), current);
      const challenge = (await login.json()) as {
        challengeToken: string;
        secret?: string;
      };
      await current.sso.saveConfig(ssoConfig);
      let sessionsCreated = 0;
      const createSession = current.auth.sessions.create;
      current.auth.sessions.create = async (...args) => {
        sessionsCreated += 1;
        await createSession(...args);
      };
      const response = await handleRequest(
        request(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            challengeToken: challenge.challengeToken,
            code: "123456",
          }),
        }),
        current,
      );
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: "このテナントはSSOでログインしてください",
      });
      expect(response.headers.has("set-cookie")).toBe(false);
      expect(sessionsCreated).toBe(0);
    },
  );

  it("keeps two-factor enrollment for the super-admin when SSO is required", async () => {
    const current = await context(true);
    await current.auth.twoFactor.setRequiredForTenant("tenant-a", true);
    await current.sso.saveConfig(ssoConfig);
    const response = await handleRequest(passwordLogin("super-admin"), current);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ twoFactor: "enroll" });
    expect(response.headers.has("set-cookie")).toBe(false);
  });

  it("redirects and logs a callback failure without exposing callback secrets", async () => {
    const current = await context(true);
    await current.sso.saveConfig(ssoConfig);
    const logged: unknown[] = [];
    current.oidc.exchangeCode = async () => {
      throw new Error("token exchange failed client-secret-value authorization-code");
    };
    const started = await handleRequest(
      request("/api/sso/start", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "owner@example.com" }),
      }),
      current,
    );
    const stateCookie = started.headers.get("set-cookie")?.split(";")[0] ?? "";
    const startedBody = (await started.clone().json()) as { redirectUrl: string };
    const state = new URL(startedBody.redirectUrl).searchParams.get("state");
    const callback = await handleRequest(
      request(`/api/sso/callback?code=authorization-code&state=${state}`, { headers: { cookie: stateCookie } }),
      { ...current, logApiError: (entry) => logged.push(entry) },
    );
    expect(callback.status).toBe(302);
    expect(callback.headers.get("location")).toBe("/?ssoError=token");
    expect(logged).toHaveLength(1);
    expect(JSON.stringify(logged)).not.toContain("client-secret-value");
    expect(JSON.stringify(logged)).not.toContain("authorization-code");
    expect(stateCookie).not.toBe("");
  });

  it("returns a generic 500 and logs a repository failure while saving settings", async () => {
    const current = await context(true);
    const owner = await handleRequest(passwordLogin("owner"), current);
    const cookie = owner.headers.get("set-cookie")?.split(";")[0] ?? "";
    const logged: unknown[] = [];
    current.sso.saveConfig = async () => {
      throw new Error("internal repository details");
    };
    const response = await handleRequest(
      request("/api/tenant-sso", {
        method: "PUT",
        headers: { "content-type": "application/json", "x-tenant-id": "tenant-a", cookie },
        body: JSON.stringify({ issuer: "https://idp.example", clientId: "client", clientSecret: "secret", allowedDomains: ["example.com"], required: true }),
      }),
      { ...current, logApiError: (entry) => logged.push(entry) },
    );
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "サーバーでエラーが発生しました。時間をおいて再度お試しください" });
    expect(JSON.stringify(response)).not.toContain("internal repository details");
    expect(logged).toHaveLength(1);
    expect(JSON.stringify(logged)).toContain("internal repository details");
  });

  it("rate limits SSO start by client IP", async () => {
    const current = await context(true);
    await current.sso.saveConfig(ssoConfig);
    const response = await handleRequest(
      request("/api/sso/start", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.10" },
        body: JSON.stringify({ email: "owner@example.com" }),
      }),
      { ...current, rateLimits: { loginIp: { limit: async () => ({ success: false }) }, disabledForLocalDevelopment: false } },
    );
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "試行回数が多すぎます。しばらくしてから再度お試しください" });
  });

  it("returns 503 and logs when SSO start has no IP limiter binding", async () => {
    const current = await context(true);
    await current.sso.saveConfig(ssoConfig);
    const logged: unknown[] = [];
    const response = await handleRequest(
      request("/api/sso/start", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.10" },
        body: JSON.stringify({ email: "owner@example.com" }),
      }),
      { ...current, rateLimits: { disabledForLocalDevelopment: false }, logApiError: (entry) => logged.push(entry) },
    );
    expect(response.status).toBe(503);
    expect(logged).toHaveLength(1);
  });

  it("rejects an encrypted client secret on a new tenant SSO configuration", async () => {
    const current = await context(true);
    const owner = await handleRequest(passwordLogin("owner"), current);
    const sessionCookie = owner.headers.get("set-cookie")?.split(";")[0] ?? "";
    const response = await handleRequest(
      request("/api/tenant-sso", {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          "x-tenant-id": "tenant-a",
          cookie: sessionCookie,
        },
        body: JSON.stringify({
          issuer: "https://idp.example",
          clientId: "client",
          encryptedClientSecret: "encrypted-secret",
          allowedDomains: ["example.com"],
          required: true,
        }),
      }),
      current,
    );
    expect(response.status).toBe(400);
    expect(await current.sso.getConfig("tenant-a")).toBeUndefined();
  });

  it("keeps two-factor verification for a tenant without required SSO", async () => {
    const current = await context(true);
    const secret = createTotpSecret();
    await current.auth.twoFactor.savePendingEnrollment("owner", secret);
    await current.auth.twoFactor.enableEnrollment(
      "owner",
      "2033-05-17T00:00:00.000Z",
      [],
    );
    const response = await handleRequest(passwordLogin("owner"), current);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ twoFactor: "verify" });
    expect(response.headers.has("set-cookie")).toBe(false);
  });
});
