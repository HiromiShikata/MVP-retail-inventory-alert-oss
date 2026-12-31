import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const apiMock = vi.hoisted(() => ({
  twoFactorStatus: vi.fn(),
  setupTwoFactor: vi.fn(),
  enableTwoFactor: vi.fn(),
  disableTwoFactor: vi.fn(),
  regenerateRecoveryCodes: vi.fn(),
}));
vi.mock("../api/client", () => ({ api: apiMock }));
import { AccountScreen } from "./index";

describe("AccountScreen", () => {
  it("loads status through the API client before rendering account state", async () => {
    apiMock.twoFactorStatus.mockResolvedValue({
      enabled: false,
      recoveryCodesRemaining: 0,
      tenantRequired: false,
    });
    render(<AccountScreen />);
    expect(await screen.findByText("二要素認証")).toBeVisible();
    expect(apiMock.twoFactorStatus).toHaveBeenCalledOnce();
  });

  it("shows setup and enrolled account states", async () => {
    apiMock.twoFactorStatus.mockResolvedValue({
      enabled: false,
      recoveryCodesRemaining: 0,
      tenantRequired: false,
    });
    render(<AccountScreen />);
    expect(await screen.findByText("二要素認証")).toBeVisible();
    expect(screen.getByLabelText("パスワード")).toBeVisible();
    expect(screen.getByRole("button", { name: "登録を始める" })).toBeVisible();
  });

  it("does not render解除 when the tenant requires two-factor authentication", async () => {
    apiMock.twoFactorStatus.mockResolvedValue({
      enabled: true,
      recoveryCodesRemaining: 10,
      tenantRequired: true,
    });
    render(<AccountScreen />);
    expect(await screen.findByText("二要素認証")).toBeVisible();
    expect(screen.queryByRole("button", { name: "解除" })).toBeNull();
  });
});
