/** @vitest-environment node */
import { describe, expect, it, vi } from "vitest";
import { MemoryAuthDeps } from "../server/adapter/memory/auth";
import { InvalidInputError } from "../server/domain/errors";
import { hashPassword } from "../server/domain/passwordHash";
import { loginUser } from "../server/usecases/auth";
import { handleRequest } from "./handler";

const request = (path: string, init?: RequestInit) =>
  new Request(`https://test.local${path}`, init);

const loginRequest = (userId: string, password: string) =>
  request("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId, password }),
    headers: { "content-type": "application/json" },
  });

const context = async (overrides: { tenantId?: string } = {}) => {
  const auth = new MemoryAuthDeps();
  await auth.users.upsert({
    id: "staff",
    displayName: "担当者",
    passwordHash: await hashPassword("secret"),
    disabled: false,
    ...(overrides.tenantId ? { tenantId: overrides.tenantId } : {}),
  });
  const assets = { fetch: vi.fn(async () => new Response("asset")) };
  return {
    auth,
    rateLimits: { disabledForLocalDevelopment: true },
    assets,
    api: undefined,
    depsForTenant: vi.fn(() => {
      throw new Error("depsForTenant is not expected in this test");
    }),
    now: () => new Date("2026-12-20T00:00:00.000Z"),
    logApiError: vi.fn(),
  };
};

describe("worker request handler: current behaviour of handled errors (characterization)", () => {
  it("answers 400 without a cookie when the user lookup throws during login", async () => {
    const current = await context();
    vi.spyOn(current.auth.users, "get").mockRejectedValue(new Error("db down"));
    const response = await handleRequest(
      loginRequest("staff", "secret"),
      current,
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "不正なリクエストです" });
    expect(response.headers.has("set-cookie")).toBe(false);
  });

  it("answers 400 with the tenant message for a signed-in user that has no tenant", async () => {
    const current = await context();
    const login = await loginUser(
      current.auth,
      { userId: "staff", password: "secret" },
      current.now(),
    );
    const response = await handleRequest(
      request("/api/products", {
        headers: { cookie: `session=${login!.sessionToken}` },
      }),
      current,
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "テナントを選択してください",
    });
  });

  it("answers 400 with a generic message and a correlation ID when the tenant dependencies throw an unexpected error", async () => {
    const current = await context({ tenantId: "tenant-1" });
    const login = await loginUser(
      current.auth,
      { userId: "staff", password: "secret" },
      current.now(),
    );
    current.depsForTenant.mockImplementation(() => {
      throw new Error("db down");
    });
    const response = await handleRequest(
      request("/api/products", {
        headers: { cookie: `session=${login!.sessionToken}` },
      }),
      current,
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string; correlationId: string };
    expect(body.error).toBe("リクエストを処理できませんでした");
    expect(body.correlationId).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(body)).not.toContain("db down");
  });

  it("keeps the message of an InvalidInputError and answers 400 with it", async () => {
    const current = await context({ tenantId: "tenant-1" });
    const login = await loginUser(
      current.auth,
      { userId: "staff", password: "secret" },
      current.now(),
    );
    current.depsForTenant.mockImplementation(() => {
      throw new InvalidInputError("入力値が不正です");
    });
    const response = await handleRequest(
      request("/api/products", {
        headers: { cookie: `session=${login!.sessionToken}` },
      }),
      current,
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "入力値が不正です" });
  });

  it("lets an exception from static asset serving propagate unchanged", async () => {
    const current = await context();
    current.assets.fetch.mockRejectedValue(new Error("asset failure"));
    await expect(
      handleRequest(request("/index.html"), current),
    ).rejects.toThrow("asset failure");
  });
});

describe("worker request handler: exceptions on API requests (reproduction)", () => {
  it("answers 500 JSON and logs method, path, UTC time and error when the session lookup throws", async () => {
    const current = await context();
    const sessions = current.auth.sessions as unknown as Record<
      string,
      unknown
    >;
    sessions.get = vi.fn(async () => {
      throw new Error("db down");
    });
    sessions.getUser = vi.fn(async () => {
      throw new Error("db down");
    });
    const response = await handleRequest(
      request("/api/products", { headers: { cookie: "session=token-1" } }),
      current,
    );
    expect(response.status).toBe(500);
    expect(response.headers.get("content-type")).toBe(
      "application/json;charset=utf-8",
    );
    const body = (await response.json()) as { error: string };
    expect(body.error).toMatch(/[ぁ-ん一-龠ァ-ヶ]/);
    expect(current.logApiError).toHaveBeenCalledTimes(1);
    expect(current.logApiError).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "GET",
        path: "/api/products",
        at: "2026-12-20T00:00:00.000Z",
        message: "db down",
        stack: expect.stringContaining("db down"),
      }),
    );
  });

  it("answers 500 JSON and logs the path when the role lookup for /api/auth/me throws", async () => {
    const current = await context();
    const login = await loginUser(
      current.auth,
      { userId: "staff", password: "secret" },
      current.now(),
    );
    const roles = current.auth.roles as unknown as Record<string, unknown>;
    roles.get = vi.fn(async () => {
      throw new Error("role db down");
    });
    roles.permissionsOf = vi.fn(async () => {
      throw new Error("role db down");
    });
    const sessionUser = await current.auth.users.get("staff");
    await current.auth.users.upsert({ ...sessionUser!, roleId: "field-staff" });
    const response = await handleRequest(
      request("/api/auth/me", {
        headers: { cookie: `session=${login!.sessionToken}` },
      }),
      current,
    );
    expect(response.status).toBe(500);
    expect(current.logApiError).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "GET",
        path: "/api/auth/me",
        message: "role db down",
      }),
    );
  });

  it("logs the error of a handled-generic 400 response without changing its status", async () => {
    const current = await context({ tenantId: "tenant-1" });
    const login = await loginUser(
      current.auth,
      { userId: "staff", password: "secret" },
      current.now(),
    );
    current.depsForTenant.mockImplementation(() => {
      throw new Error("db down");
    });
    const response = await handleRequest(
      request("/api/products", {
        headers: { cookie: `session=${login!.sessionToken}` },
      }),
      current,
    );
    expect(response.status).toBe(400);
    expect(current.logApiError).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "GET",
        path: "/api/products",
        message: "db down",
      }),
    );
  });

  it("logs the error when the login user lookup throws, and still answers 400", async () => {
    const current = await context();
    vi.spyOn(current.auth.users, "get").mockRejectedValue(new Error("db down"));
    const response = await handleRequest(
      loginRequest("staff", "secret"),
      current,
    );
    expect(response.status).toBe(400);
    expect(current.logApiError).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "POST",
        path: "/api/auth/login",
        message: "db down",
      }),
    );
  });
});
