import { describe, expect, it, vi } from "vitest";
import { MemoryAuthDeps } from "../server/adapter/memory/auth";
import { MemoryTwoFactorRepository } from "../server/adapter/memory/twoFactor";
import { hashPassword } from "../server/domain/passwordHash";
import {
  createTotpSecret,
  totpCodeAtCounter,
  totpCounterAt,
} from "../server/domain/totp";
import { handleRequest } from "./handler";

const request = (path: string, init?: RequestInit) =>
  new Request(`https://test.local${path}`, init);

const context = async (saasEnabled: boolean) => {
  const auth = new MemoryAuthDeps();
  await auth.users.upsert({
    id: "staff",
    displayName: "担当者",
    passwordHash: await hashPassword("secret"),
    disabled: false,
    tenantId: "tenant-a",
  });
  const twoFactor = new MemoryTwoFactorRepository();
  return {
    auth: Object.assign(auth, { twoFactor }),
    rateLimits: { disabledForLocalDevelopment: true },
    assets: { fetch: async () => new Response("asset") },
    now: () => new Date("2026-12-20T00:00:00.000Z"),
    saasEnabled,
  };
};

vi.mock("../server/domain/passwordHash", async () => (await import("../server/domain/passwordHash.testSupport")).fastPasswordHashModule);

describe("two-factor authentication handler", () => {
  it.each([false, undefined])(
    "keeps login and me unchanged when SAAS_ENABLED is %s",
    async (saasEnabled) => {
      const current = await context(saasEnabled === true);
      const login = await handleRequest(
        request("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ userId: "staff", password: "secret" }),
          headers: { "content-type": "application/json" },
        }),
        current,
      );
      expect(login.status).toBe(200);
      expect(await login.json()).toEqual({
        userId: "staff",
        displayName: "担当者",
      });
      expect(login.headers.has("set-cookie")).toBe(true);
      const cookie = login.headers.get("set-cookie")!.split(";")[0];
      const me = await handleRequest(
        request("/api/auth/me", { headers: { cookie } }),
        current,
      );
      expect(await me.json()).not.toHaveProperty("twoFactorAvailable");
    },
  );

  it("fails closed when SaaS is enabled without two-factor dependencies", async () => {
    const current = await context(true);
    delete (current.auth as { twoFactor?: MemoryTwoFactorRepository })
      .twoFactor;
    const response = await handleRequest(
      request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ userId: "staff", password: "secret" }),
        headers: { "content-type": "application/json" },
      }),
      current,
    );
    expect(response.status).toBe(500);
  });

  it("returns a server error and reports a repository failure during login challenge creation", async () => {
    const current = await context(true);
    const secret = createTotpSecret();
    await current.auth.twoFactor.savePendingEnrollment("staff", secret);
    await current.auth.twoFactor.enableEnrollment(
      "staff",
      "2026-12-19T00:00:00.000Z",
      [],
    );
    current.auth.twoFactor.createChallenge = async () => {
      throw new Error("two-factor repository unavailable");
    };
    const errors: unknown[] = [];
    const response = await handleRequest(
      request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ userId: "staff", password: "secret" }),
        headers: { "content-type": "application/json" },
      }),
      { ...current, logApiError: (entry) => errors.push(entry) },
    );
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: "サーバーでエラーが発生しました。時間をおいて再度お試しください",
    });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      level: "error",
      method: "POST",
      path: "/api/auth/login",
      message: "two-factor repository unavailable",
    });
  });

  it("returns a server error and reports a repository failure during challenge verification", async () => {
    const current = await context(true);
    const secret = createTotpSecret();
    await current.auth.twoFactor.savePendingEnrollment("staff", secret);
    await current.auth.twoFactor.enableEnrollment(
      "staff",
      "2026-12-19T00:00:00.000Z",
      [],
    );
    const login = await handleRequest(
      request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ userId: "staff", password: "secret" }),
        headers: { "content-type": "application/json" },
      }),
      current,
    );
    const { challengeToken } = (await login.json()) as {
      challengeToken: string;
    };
    current.auth.twoFactor.getChallenge = async () => {
      throw new Error("two-factor challenge lookup failed");
    };
    const errors: unknown[] = [];
    const response = await handleRequest(
      request("/api/auth/login/verify", {
        method: "POST",
        body: JSON.stringify({ challengeToken, code: "123456" }),
        headers: { "content-type": "application/json" },
      }),
      { ...current, logApiError: (entry) => errors.push(entry) },
    );
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: "サーバーでエラーが発生しました。時間をおいて再度お試しください",
    });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      level: "error",
      method: "POST",
      path: "/api/auth/login/verify",
      message: "two-factor challenge lookup failed",
    });
  });

  it("keeps malformed challenge input as a 400 response", async () => {
    const current = await context(true);
    const response = await handleRequest(
      request("/api/auth/login/verify", {
        method: "POST",
        body: "not-json",
        headers: { "content-type": "application/json" },
      }),
      current,
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "不正なリクエストです" });
  });

  it("keeps challenge endpoints disabled when SaaS is off", async () => {
    const current = await context(false);
    const response = await handleRequest(
      request("/api/auth/login/verify", {
        method: "POST",
        body: JSON.stringify({ challengeToken: "token", code: "123456" }),
        headers: { "content-type": "application/json" },
      }),
      current,
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "ログインが必要です" });
  });

  it("requires verification for an enrolled user and consumes the challenge once", async () => {
    const current = await context(true);
    const secret = createTotpSecret();
    await current.auth.twoFactor.savePendingEnrollment("staff", secret);
    await current.auth.twoFactor.enableEnrollment(
      "staff",
      "2026-12-19T00:00:00.000Z",
      [],
    );
    const login = await handleRequest(
      request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ userId: "staff", password: "secret" }),
        headers: { "content-type": "application/json" },
      }),
      current,
    );
    const challenge = (await login.json()) as { challengeToken: string };
    expect(challenge).toMatchObject({ twoFactor: "verify" });
    const challengeToken = challenge.challengeToken;
    const code = await totpCodeAtCounter(
      secret,
      totpCounterAt(new Date("2026-12-20T00:00:00.000Z").getTime()),
    );
    const verify = await handleRequest(
      request("/api/auth/login/verify", {
        method: "POST",
        body: JSON.stringify({ challengeToken, code }),
        headers: { "content-type": "application/json" },
      }),
      current,
    );
    expect(verify.status).toBe(200);
    const replay = await handleRequest(
      request("/api/auth/login/verify", {
        method: "POST",
        body: JSON.stringify({ challengeToken, code }),
        headers: { "content-type": "application/json" },
      }),
      current,
    );
    expect(replay.status).toBe(410);
  });

  it.each([
    ["malformed body", "not-json", 400],
    ["missing fields", JSON.stringify({ userId: "staff" }), 400],
    [
      "wrong password",
      JSON.stringify({ userId: "staff", password: "wrong" }),
      401,
    ],
  ])(
    "returns the contract status for %s",
    async (_label, body, expectedStatus) => {
      const current = await context(true);
      const response = await handleRequest(
        request("/api/auth/login", {
          method: "POST",
          body,
          headers: { "content-type": "application/json" },
        }),
        current,
      );
      expect(response.status).toBe(expectedStatus);
    },
  );

  it("does not set a session cookie at the first two-factor step", async () => {
    const current = await context(true);
    const secret = createTotpSecret();
    await current.auth.twoFactor.savePendingEnrollment("staff", secret);
    await current.auth.twoFactor.enableEnrollment(
      "staff",
      "2026-12-19T00:00:00.000Z",
      [],
    );
    const response = await handleRequest(
      request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ userId: "staff", password: "secret" }),
        headers: { "content-type": "application/json" },
      }),
      current,
    );
    expect(response.status).toBe(200);
    expect(response.headers.has("set-cookie")).toBe(false);
  });

  it("enrolls a tenant-required user and returns ten recovery codes", async () => {
    const current = await context(true);
    await current.auth.twoFactor.setRequiredForTenant("tenant-a", true);
    const login = await handleRequest(
      request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ userId: "staff", password: "secret" }),
        headers: { "content-type": "application/json" },
      }),
      current,
    );
    const challenge = (await login.json()) as {
      challengeToken: string;
      secret: string;
    };
    expect(challenge).toMatchObject({ twoFactor: "enroll" });
    expect(login.headers.has("set-cookie")).toBe(false);
    const enroll = await handleRequest(
      request("/api/auth/login/enroll", {
        method: "POST",
        body: JSON.stringify({
          challengeToken: challenge.challengeToken,
          code: await totpCodeAtCounter(
            challenge.secret,
            totpCounterAt(new Date("2026-12-20T00:00:00.000Z").getTime()),
          ),
        }),
        headers: { "content-type": "application/json" },
      }),
      current,
    );
    const enrolled = (await enroll.json()) as { recoveryCodes: string[] };
    expect(enroll.status).toBe(200);
    expect(enrolled.recoveryCodes).toHaveLength(10);
    expect(enroll.headers.has("set-cookie")).toBe(true);

    const secondLogin = await handleRequest(
      request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ userId: "staff", password: "secret" }),
        headers: { "content-type": "application/json" },
      }),
      current,
    );
    const secondChallenge = (await secondLogin.json()) as {
      challengeToken: string;
    };
    const recoveryLogin = await handleRequest(
      request("/api/auth/login/verify", {
        method: "POST",
        body: JSON.stringify({
          challengeToken: secondChallenge.challengeToken,
          code: enrolled.recoveryCodes[0],
        }),
        headers: { "content-type": "application/json" },
      }),
      current,
    );
    expect(recoveryLogin.status).toBe(200);
    const secondUse = await handleRequest(
      request("/api/auth/login/verify", {
        method: "POST",
        body: JSON.stringify({
          challengeToken: secondChallenge.challengeToken,
          code: enrolled.recoveryCodes[0],
        }),
        headers: { "content-type": "application/json" },
      }),
      current,
    );
    expect(secondUse.status).toBe(410);
  });
});
