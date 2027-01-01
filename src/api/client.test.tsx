import { afterEach, describe, expect, it, vi } from "vitest";
import { api, SESSION_EXPIRED_EVENT } from "./client";

afterEach(() => vi.restoreAllMocks());

describe("authentication API client", () => {
  it("constructs login, logout, and me requests and returns JSON", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ userId: "staff", displayName: "担当者" }), { status: 200 }));
    await expect(api.login("staff", "secret")).resolves.toEqual({ userId: "staff", displayName: "担当者" });
    await expect(api.logout()).resolves.toEqual({});
    await expect(api.me()).resolves.toEqual({ userId: "staff", displayName: "担当者" });
    expect(fetchMock.mock.calls).toEqual([
      ["/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId: "staff", password: "secret" }) }],
      ["/api/auth/logout", { method: "POST" }],
      ["/api/auth/me"],
    ]);
  });

  it("preserves non-success responses for the caller", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ error: "ログインが必要です" }), { status: 401 }));
    await expect(api.me()).rejects.toMatchObject({ status: 401 });
  });

  it("dispatches session expiry for protected API 401 responses", async () => {
    const dispatch = vi.spyOn(window, "dispatchEvent");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 401 }));

    await expect(api.logout()).rejects.toMatchObject({ status: 401 });

    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: SESSION_EXPIRED_EVENT }));
  });

  it("does not dispatch session expiry for a failed login", async () => {
    const dispatch = vi.spyOn(window, "dispatchEvent");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 401 }));

    await expect(api.login("staff", "wrong")).rejects.toMatchObject({ status: 401 });

    expect(dispatch).not.toHaveBeenCalled();
  });

  it("uses the documented two-factor endpoint paths, methods, and bodies", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (...args) => {
      void args;
      return new Response(JSON.stringify({ ok: true, recoveryCodes: ["code"], required: true }), { status: 200, headers: { "content-type": "application/json" } });
    });
    await api.verifyLogin("challenge", "123456");
    await api.enrollLogin("challenge", "123456");
    await api.twoFactorStatus();
    await api.setupTwoFactor("secret");
    await api.enableTwoFactor("123456");
    await api.disableTwoFactor("secret");
    await api.regenerateRecoveryCodes("secret");
    await api.getTwoFactorRequirement();
    await api.setTwoFactorRequirement(true);
    expect(fetchMock.mock.calls.map(([path, request]) => [path, request?.method ?? "GET", request?.body])).toEqual([
      ["/api/auth/login/verify", "POST", JSON.stringify({ challengeToken: "challenge", code: "123456" })],
      ["/api/auth/login/enroll", "POST", JSON.stringify({ challengeToken: "challenge", code: "123456" })],
      ["/api/two-factor", "GET", undefined],
      ["/api/two-factor/setup", "POST", JSON.stringify({ password: "secret" })],
      ["/api/two-factor/enable", "POST", JSON.stringify({ code: "123456" })],
      ["/api/two-factor", "DELETE", JSON.stringify({ password: "secret" })],
      ["/api/two-factor/recovery-codes", "POST", JSON.stringify({ password: "secret" })],
      ["/api/tenant-settings/two-factor", "GET", undefined],
      ["/api/tenant-settings/two-factor", "PUT", JSON.stringify({ required: true })],
    ]);
  });
});

describe("user and role API contract", () => {
  it("sends disabled updates, exposes roles, and resolves a 204 delete", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "u1" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(api.updateUser("u1", { disabled: true })).resolves.toEqual({ id: "u1" });
    await expect(api.roles()).resolves.toEqual([]);
    await expect(api.deleteRole("custom")).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/users/u1");
  });

  it("uses the server error string when a role request fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ error: "同じ名前のロールがあります" }), { status: 409 }));
    await expect(api.createRole({ name: "重複", permissions: [] })).rejects.toThrow("同じ名前のロールがあります");
  });
});

describe("product store names", () => {
  it("fills stock store names from the shared stores read", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify([{ id: "S-1", name: "サンプル店舗A", departments: [] }]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{ id: "P-1", stockByStore: [{ storeId: "S-1", onHand: 4, targetStock: 6 }] }]), { status: 200 }));

    const [, products] = await Promise.all([api.stores(), api.products()]);

    expect(products[0]?.stockByStore).toEqual([{ storeId: "S-1", storeName: "サンプル店舗A", onHand: 4, targetStock: 6 }]);
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(["/api/stores", "/api/products"]);
  });
});
