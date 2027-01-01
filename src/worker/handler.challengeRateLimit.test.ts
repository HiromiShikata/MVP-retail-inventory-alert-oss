import { describe, expect, it } from "vitest";
import { MemoryAuthDeps } from "../server/adapter/memory/auth";
import { MemoryTwoFactorRepository } from "../server/adapter/memory/twoFactor";
import { TOO_MANY_ATTEMPTS_MESSAGE, type AuthRateLimits, type RateLimitBinding } from "../server/adapter/http/rateLimit";
import { hashPassword } from "../server/domain/passwordHash";
import { createTotpSecret, totpCodeAtCounter, totpCounterAt } from "../server/domain/totp";
import { handleRequest } from "./handler";

const now = new Date("2026-12-20T00:00:00.000Z");
const unlimited: AuthRateLimits = { disabledForLocalDevelopment: true };

const countingLimiter = (limit: number) => {
  const counts = new Map<string, number>();
  const binding: RateLimitBinding = {
    limit: async ({ key }) => {
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return { success: next <= limit };
    },
  };
  return binding;
};

const exhaustedLimits = (): AuthRateLimits => ({
  loginIpUser: countingLimiter(0),
  loginIp: countingLimiter(60),
});

const request = (path: string, body: unknown) =>
  new Request(`https://test.local${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.10" },
    body: JSON.stringify(body),
  });

const enrolledUser = async () => {
  const auth = new MemoryAuthDeps();
  await auth.users.upsert({
    id: "staff",
    displayName: "担当者",
    passwordHash: await hashPassword("secret"),
    disabled: false,
    tenantId: "tenant-a",
  });
  const twoFactor = new MemoryTwoFactorRepository();
  const secret = createTotpSecret();
  await twoFactor.savePendingEnrollment("staff", secret);
  await twoFactor.enableEnrollment("staff", "2026-12-19T00:00:00.000Z", []);
  return { auth: Object.assign(auth, { twoFactor }), secret };
};

const contextWith = (base: Awaited<ReturnType<typeof enrolledUser>>, rateLimits: AuthRateLimits | undefined) => ({
  auth: base.auth,
  assets: { fetch: async () => new Response("asset") },
  now: () => now,
  saasEnabled: true,
  rateLimits,
});

const issueVerifyChallenge = async (base: Awaited<ReturnType<typeof enrolledUser>>) => {
  const login = await handleRequest(request("/api/auth/login", { userId: "staff", password: "secret" }), contextWith(base, unlimited));
  const body = (await login.json()) as { twoFactor: string; challengeToken: string };
  expect(body.twoFactor).toBe("verify");
  return body.challengeToken;
};

const currentCode = (secret: string) => totpCodeAtCounter(secret, totpCounterAt(now.getTime()));

describe("two-factor challenge attempt limit", () => {
  it("answers 429 before the code check on verify when the limit is used up, and keeps the challenge unconsumed", async () => {
    const base = await enrolledUser();
    const challengeToken = await issueVerifyChallenge(base);
    const code = await currentCode(base.secret);
    const limited = await handleRequest(
      request("/api/auth/login/verify", { challengeToken, code }),
      contextWith(base, exhaustedLimits()),
    );
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ error: TOO_MANY_ATTEMPTS_MESSAGE });
    const later = await handleRequest(
      request("/api/auth/login/verify", { challengeToken, code }),
      contextWith(base, unlimited),
    );
    expect(later.status).toBe(200);
  });

  it("answers 429 before the code check on enroll when the limit is used up", async () => {
    const auth = new MemoryAuthDeps();
    await auth.users.upsert({
      id: "staff",
      displayName: "担当者",
      passwordHash: await hashPassword("secret"),
      disabled: false,
      tenantId: "tenant-a",
    });
    const twoFactor = new MemoryTwoFactorRepository();
    await twoFactor.setRequiredForTenant("tenant-a", true);
    const base = { auth: Object.assign(auth, { twoFactor }), secret: createTotpSecret() };
    const login = await handleRequest(request("/api/auth/login", { userId: "staff", password: "secret" }), contextWith(base, unlimited));
    const challenge = (await login.json()) as { twoFactor: string; challengeToken: string };
    expect(challenge.twoFactor).toBe("enroll");
    const limited = await handleRequest(
      request("/api/auth/login/enroll", { challengeToken: challenge.challengeToken, code: "000000" }),
      contextWith(base, exhaustedLimits()),
    );
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ error: TOO_MANY_ATTEMPTS_MESSAGE });
  });

  it("allows 10 verify attempts per IP and user per minute, then refuses the 11th before counting it", async () => {
    const base = await enrolledUser();
    const challengeToken = await issueVerifyChallenge(base);
    const limits: AuthRateLimits = { loginIpUser: countingLimiter(10), loginIp: countingLimiter(60) };
    const statuses: number[] = [];
    let last: unknown = null;
    for (let i = 0; i < 11; i++) {
      const response = await handleRequest(
        request("/api/auth/login/verify", { challengeToken, code: "000000" }),
        contextWith(base, limits),
      );
      statuses.push(response.status);
      last = await response.clone().json();
    }
    expect(statuses).toEqual([...Array(10).fill(400), 429]);
    expect(last).toEqual({ error: TOO_MANY_ATTEMPTS_MESSAGE });
  });

  it("answers 503 without checking the code when no limiter binding is configured", async () => {
    const base = await enrolledUser();
    const challengeToken = await issueVerifyChallenge(base);
    const code = await currentCode(base.secret);
    const unavailable = await handleRequest(
      request("/api/auth/login/verify", { challengeToken, code }),
      contextWith(base, {}),
    );
    expect(unavailable.status).toBe(503);
    const later = await handleRequest(
      request("/api/auth/login/verify", { challengeToken, code }),
      contextWith(base, unlimited),
    );
    expect(later.status).toBe(200);
  });
});
