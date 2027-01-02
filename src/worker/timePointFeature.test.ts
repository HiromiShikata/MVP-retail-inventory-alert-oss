/** @vitest-environment node */
import { describe, expect, it, vi } from "vitest";
import { MemoryAuthDeps } from "../server/adapter/memory/auth";
import { hashPassword } from "../server/domain/passwordHash";
import { handleRequest } from "./handler";

const request = (path: string, init?: RequestInit) =>
  new Request(`https://test.local${path}`, init);

const context = async (timePointEnabled: boolean) => {
  const auth = new MemoryAuthDeps();
  await auth.users.upsert({
    id: "staff",
    displayName: "担当者",
    passwordHash: await hashPassword("secret"),
    disabled: false,
  });
  const api = vi.fn<(request: Request) => Promise<Response>>(
    async () =>
      new Response(JSON.stringify({ ok: true }), {
        headers: { "content-type": "application/json" },
      }),
  );
  const assets = { fetch: vi.fn(async () => new Response("asset")) };
  return {
    auth,
    api,
    rateLimits: { disabledForLocalDevelopment: true },
    assets,
    timePointEnabled,
    now: () => new Date("2026-12-20T00:00:00.000Z"),
  };
};

const sessionCookie = async (current: Awaited<ReturnType<typeof context>>) => {
  const login = await handleRequest(
    request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ userId: "staff", password: "secret" }),
      headers: { "content-type": "application/json" },
    }),
    current,
  );
  return login.headers.get("set-cookie")!.split(";")[0]!;
};

vi.mock("../server/domain/passwordHash", async () => (await import("../server/domain/passwordHash.testSupport")).fastPasswordHashModule);

describe("time point feature flag on the worker", () => {
  it.each([
    { enabled: true, expectedAsOf: "2025-06-30" },
    { enabled: false, expectedAsOf: null },
  ])(
    "reports timePointEnabled=$enabled to the client and passes asOf to the API only when enabled",
    async ({ enabled, expectedAsOf }) => {
      const current = await context(enabled);
      const cookie = await sessionCookie(current);
      const me = await handleRequest(
        request("/api/auth/me", { headers: { cookie } }),
        current,
      );
      expect(await me.json()).toMatchObject({ timePointEnabled: enabled });

      await handleRequest(
        request("/api/overview?asOf=2025-06-30", { headers: { cookie } }),
        current,
      );
      const forwarded = new URL(current.api.mock.calls[0]![0].url);
      expect(forwarded.searchParams.get("asOf")).toBe(expectedAsOf);
    },
  );

  it("ignores an invalid asOf instead of rejecting it when the feature is off", async () => {
    const disabled = await context(false);
    const cookie = await sessionCookie(disabled);
    const response = await handleRequest(
      request("/api/overview?asOf=2025-02-30", { headers: { cookie } }),
      disabled,
    );
    expect(response.status).toBe(200);
    const forwarded = new URL(disabled.api.mock.calls[0]![0].url);
    expect(forwarded.searchParams.has("asOf")).toBe(false);
  });
});
