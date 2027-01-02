/** @vitest-environment node */
import { describe, expect, it, vi } from "vitest";
import { handleTwoFactorAccountApi, type TwoFactorHttpContext } from "./twoFactor";
import type { AuthDeps, User } from "../../usecases/ports";

const sessionUser = { id: "user-1", displayName: "User", roleId: "field-staff", tenantId: "T-1", disabled: false, passwordHash: "unused" } as unknown as User;

const contextWith = (limit: (options: { key: string }) => Promise<{ success: boolean }>) => {
  const twoFactor = {
    getEnrollment: vi.fn(async () => ({ secret: "JBSWY3DPEHPK3PXP", enabledAt: null })),
    consumeTotpCounter: vi.fn(async () => true),
    enableEnrollment: vi.fn(async () => undefined),
  };
  const rateLimit = { limit: vi.fn(limit) };
  const context = {
    auth: { twoFactor } as unknown as AuthDeps,
    now: () => new Date("2027-01-02T00:00:00Z"),
    saasEnabled: true,
    sessionUser,
    rateLimit,
    loginSession: vi.fn(),
    loginSessionToken: vi.fn(),
    sessionCookie: vi.fn(),
  } as unknown as TwoFactorHttpContext;
  return { context, twoFactor, rateLimit };
};

const enableRequest = (code: string) =>
  new Request("https://test.local/api/two-factor/enable", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code }),
  });

describe("two-factor enrollment confirmation attempts", () => {
  it("limits enable attempts per user before checking the code", async () => {
    const { context, twoFactor, rateLimit } = contextWith(async () => ({ success: false }));

    const response = await handleTwoFactorAccountApi(enableRequest("000000"), context);

    expect(response?.status).toBe(429);
    expect(rateLimit.limit).toHaveBeenCalledWith({ key: "user-1" });
    expect(twoFactor.consumeTotpCounter).not.toHaveBeenCalled();
    expect(twoFactor.enableEnrollment).not.toHaveBeenCalled();
  });

  it("still rejects a wrong code while the user is under the limit", async () => {
    const { context } = contextWith(async () => ({ success: true }));

    const response = await handleTwoFactorAccountApi(enableRequest("000000"), context);

    expect(response?.status).toBe(400);
  });
});
