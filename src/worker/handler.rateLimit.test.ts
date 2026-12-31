import { describe, expect, it } from "vitest";
import { MemoryAuthDeps } from "../server/adapter/memory/auth";
import { MemoryTwoFactorRepository } from "../server/adapter/memory/twoFactor";
import { handleTwoFactorAccountApi } from "../server/adapter/http/twoFactor";
import { allowLoginAttempt, allowTwoFactorPassword, RateLimitUnavailableError, type AuthRateLimits, type RateLimitBinding } from "../server/adapter/http/rateLimit";
import { hashPassword } from "../server/domain/passwordHash";
import { handleRequest } from "./handler";

const countingLimiter = (limit: number) => {
  const counts = new Map<string, number>();
  const keys: string[] = [];
  const binding: RateLimitBinding = {
    limit: async ({ key }) => {
      keys.push(key);
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return { success: next <= limit };
    },
  };
  return { binding, keys };
};

const passwordHash = await hashPassword("secret");

const loginContext = async (rateLimits?: AuthRateLimits) => {
  const auth = new MemoryAuthDeps();
  for (const id of ["staff", ...Array.from({ length: 60 }, (_, i) => `user-${i}`)]) {
    await auth.users.upsert({
      id,
      displayName: id,
      passwordHash,
      disabled: false,
      tenantId: "tenant-a",
    });
  }
  return {
    auth: Object.assign(auth, { twoFactor: new MemoryTwoFactorRepository() }),
    assets: { fetch: async () => new Response("asset") },
    now: () => new Date("2026-12-20T00:00:00.000Z"),
    saasEnabled: false,
    rateLimits,
  };
};

const loginRequest = (body: string, headers: Record<string, string> = {}) =>
  new Request("https://test.local/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.10", ...headers },
    body,
  });

const streamedRequest = (path: string, size: number) => {
  const bytes = new TextEncoder().encode("x".repeat(size));
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
  return new Request(`https://test.local${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: stream,
    duplex: "half",
  } as RequestInit);
};

describe("login attempt limit", () => {
  it("allows exactly 10 attempts per IP and user pair per minute", async () => {
    const ipUser = countingLimiter(10);
    const ip = countingLimiter(60);
    const limits = { loginIpUser: ipUser.binding, loginIp: ip.binding };
    const results: boolean[] = [];
    for (let i = 0; i < 11; i++) results.push(await allowLoginAttempt(limits, loginRequest("{}"), "staff"));
    expect(results).toEqual([...Array(10).fill(true), false]);
  });

  it("answers 429 before the password check when the IP and user pair limit is used up", async () => {
    const context = await loginContext({ loginIpUser: countingLimiter(0).binding, loginIp: countingLimiter(60).binding });
    const limited = await handleRequest(loginRequest(JSON.stringify({ userId: "staff", password: "secret" })), context);
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ error: expect.any(String) });
  });

  it("refuses the 61st login attempt from one IP across different users", async () => {
    const ipUser = countingLimiter(1000);
    const ip = countingLimiter(60);
    const limits = { loginIpUser: ipUser.binding, loginIp: ip.binding };
    for (let i = 0; i < 60; i++) {
      expect(await allowLoginAttempt(limits, loginRequest("{}"), `unknown-user-${i}`)).toBe(true);
    }
    expect(await allowLoginAttempt(limits, loginRequest("{}"), "unknown-user-60")).toBe(false);
  });

  it("answers 503 without checking the password when no limiter binding is configured, and logs the refusal", async () => {
    const logged: unknown[] = [];
    const base = await loginContext(undefined);
    const context = { ...base, logApiError: (entry: unknown) => logged.push(entry) };
    const response = await handleRequest(loginRequest(JSON.stringify({ userId: "staff", password: "secret" })), context);
    expect(response.status).toBe(503);
    expect(logged.length).toBeGreaterThanOrEqual(1);
  });

  it("lets every login through when the local development setting is on and no binding exists", async () => {
    const limits = { disabledForLocalDevelopment: true };
    const results: boolean[] = [];
    for (let i = 0; i < 11; i++) results.push(await allowLoginAttempt(limits, loginRequest("{}"), "staff"));
    expect(results).toEqual(Array(11).fill(true));
  });

  it("logs in normally with the local development setting on", async () => {
    const context = await loginContext({ disabledForLocalDevelopment: true });
    const response = await handleRequest(loginRequest(JSON.stringify({ userId: "staff", password: "secret" })), context);
    expect(response.status).toBe(200);
  });
});

describe("rate limit configuration", () => {
  it("answers 503 and does not check the password when no binding exists", async () => {
    const base = await loginContext(undefined);
    const context = { ...base, rateLimits: {} };
    const response = await handleRequest(loginRequest(JSON.stringify({ userId: "staff", password: "secret" })), context);
    expect(response.status).toBe(503);
  });

  it("reports a malformed login body instead of dropping the error silently", async () => {
    const logged: unknown[] = [];
    const base = await loginContext({ loginIpUser: countingLimiter(10).binding, loginIp: countingLimiter(60).binding });
    const context = { ...base, logApiError: (entry: unknown) => logged.push(entry) };
    const response = await handleRequest(loginRequest("{not json"), context);
    expect(response.status).not.toBe(429);
    expect(logged.length).toBeGreaterThanOrEqual(1);
  });
});

describe("request body size limit", () => {
  it("answers 413 for a login body whose declared length is over 16 KiB", async () => {
    const context = await loginContext(undefined);
    const padding = "x".repeat(16 * 1024);
    const response = await handleRequest(loginRequest(JSON.stringify({ userId: "staff", password: "secret", padding })), context);
    expect(response.status).toBe(413);
  });

  it("answers 413 for a login body without a declared length that reads over 16 KiB", async () => {
    const context = await loginContext(undefined);
    const response = await handleRequest(streamedRequest("/api/auth/login", 16 * 1024 + 1), context);
    expect(response.status).toBe(413);
  });

  it("answers 413 for another API body over 10 MiB without a declared length", async () => {
    const context = await loginContext(undefined);
    const response = await handleRequest(streamedRequest("/api/imports", 10 * 1024 * 1024 + 1), context);
    expect(response.status).toBe(413);
  });

  it("accepts a login body of exactly 16 KiB", async () => {
    const context = await loginContext({ disabledForLocalDevelopment: true });
    const base = JSON.stringify({ userId: "staff", password: "secret", padding: "" });
    const padding = "x".repeat(16 * 1024 - base.length);
    const body = JSON.stringify({ userId: "staff", password: "secret", padding });
    expect(new TextEncoder().encode(body).length).toBe(16 * 1024);
    const response = await handleRequest(loginRequest(body), context);
    expect(response.status).toBe(200);
  });
});

describe("two-factor password re-check limit", () => {
  const endpoints: [string, string, string][] = [
    ["setup", "POST", "/api/two-factor/setup"],
    ["disable", "DELETE", "/api/two-factor"],
    ["recovery-codes", "POST", "/api/two-factor/recovery-codes"],
  ];
  for (const [name, method, path] of endpoints) {
    it(`answers 429 before the password check on ${name} when the user's limit is already used up`, async () => {
      const context = await loginContext(undefined);
      const user = (await context.auth.users.get("staff"))!;
      const exhausted = countingLimiter(0);
      const sessionContext = {
        auth: context.auth,
        now: context.now,
        saasEnabled: true,
        sessionUser: user,
        loginSession: async () => new Response("session"),
        loginSessionToken: async () => "token",
        sessionCookie: () => "cookie",
        rateLimit: exhausted.binding,
      };
      const limited = await handleTwoFactorAccountApi(
        new Request(`https://test.local${path}`, {
          method,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ password: "wrong" }),
        }),
        sessionContext,
      );
      expect(limited?.status).toBe(429);
    });
  }

  it("allows exactly 10 password re-checks per user per minute", async () => {
    const limiter = countingLimiter(10);
    const results: boolean[] = [];
    for (let i = 0; i < 11; i++) results.push(await allowTwoFactorPassword(limiter.binding, "staff"));
    expect(results).toEqual([...Array(10).fill(true), false]);
  });
});

describe("two-factor password re-check without a limiter binding", () => {
  const endpoints: [string, string, string][] = [
    ["setup", "POST", "/api/two-factor/setup"],
    ["disable", "DELETE", "/api/two-factor"],
    ["recovery-codes", "POST", "/api/two-factor/recovery-codes"],
  ];
  for (const [name, method, path] of endpoints) {
    it(`throws RateLimitUnavailableError before the password check on ${name}`, async () => {
      const context = await loginContext(undefined);
      const user = (await context.auth.users.get("staff"))!;
      const sessionContext = {
        auth: context.auth,
        now: context.now,
        saasEnabled: true,
        sessionUser: user,
        loginSession: async () => new Response("session"),
        loginSessionToken: async () => "token",
        sessionCookie: () => "cookie",
        rateLimit: undefined,
      };
      const request = new Request(`https://test.local${path}`, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: "wrong" }),
      });
      await expect(handleTwoFactorAccountApi(request, sessionContext)).rejects.toBeInstanceOf(RateLimitUnavailableError);
    });
  }
});

describe("two-factor password re-check over HTTP without a limiter binding", () => {
  const endpoints: [string, string, string][] = [
    ["setup", "POST", "/api/two-factor/setup"],
    ["disable", "DELETE", "/api/two-factor"],
    ["recovery-codes", "POST", "/api/two-factor/recovery-codes"],
  ];
  for (const [name, method, path] of endpoints) {
    it(`answers 503 on ${name} without checking the password`, async () => {
      const base = await loginContext(undefined);
      const open = { ...base, saasEnabled: true, rateLimits: { disabledForLocalDevelopment: true } };
      const login = await handleRequest(loginRequest(JSON.stringify({ userId: "staff", password: "secret" })), open);
      expect(login.status).toBe(200);
      const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
      const strict = { ...base, saasEnabled: true, rateLimits: {} };
      const response = await handleRequest(
        new Request(`https://test.local${path}`, {
          method,
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({ password: "wrong" }),
        }),
        strict,
      );
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: expect.any(String) });
    });
  }
});
