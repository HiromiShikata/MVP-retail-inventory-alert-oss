import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => ({
  stores: vi.fn().mockResolvedValue([]),
  prefetch: vi.fn(),
  me: vi.fn(),
  dashboard: vi.fn().mockResolvedValue({}),
}));
vi.mock("./api/client", () => ({ api: apiMock }));
vi.mock("./dashboard", () => ({ default: () => <div>dashboard-screen</div> }));
vi.mock("./account", () => ({
  AccountScreen: () => <div>account-screen</div>,
}));
vi.mock("./security", () => ({
  SecurityScreen: () => <div>security-screen</div>,
}));

import { App } from "./App";

type AuthUser = {
  userId: string;
  displayName: string;
  roleId?: string;
  twoFactorAvailable?: boolean;
};

const navigationCases: Array<{
  hash: string;
  authUser: AuthUser;
  expectedScreen: string;
  expectedHash: string;
  expectedCurrentNav: string | null;
}> = [
  {
    hash: "#/security",
    authUser: {
      userId: "owner",
      displayName: "Owner",
      roleId: "owner",
      twoFactorAvailable: true,
    },
    expectedScreen: "security-screen",
    expectedHash: "#/security",
    expectedCurrentNav: "セキュリティ",
  },
  {
    hash: "#/security",
    authUser: {
      userId: "super-admin",
      displayName: "Super admin",
      roleId: "super-admin",
      twoFactorAvailable: true,
    },
    expectedScreen: "security-screen",
    expectedHash: "#/security",
    expectedCurrentNav: "セキュリティ",
  },
  {
    hash: "#/security",
    authUser: {
      userId: "tenant-admin",
      displayName: "Tenant admin",
      roleId: "tenant-admin",
      twoFactorAvailable: true,
    },
    expectedScreen: "dashboard-screen",
    expectedHash: "#/dashboard",
    expectedCurrentNav: "ダッシュボード",
  },
  {
    hash: "#/security",
    authUser: {
      userId: "staff",
      displayName: "Staff",
      roleId: "staff",
      twoFactorAvailable: false,
    },
    expectedScreen: "dashboard-screen",
    expectedHash: "#/dashboard",
    expectedCurrentNav: "ダッシュボード",
  },
  {
    hash: "#/account",
    authUser: {
      userId: "staff",
      displayName: "Staff",
      roleId: "staff",
      twoFactorAvailable: true,
    },
    expectedScreen: "account-screen",
    expectedHash: "#/account",
    expectedCurrentNav: null,
  },
  {
    hash: "#/account",
    authUser: {
      userId: "staff",
      displayName: "Staff",
      roleId: "staff",
      twoFactorAvailable: false,
    },
    expectedScreen: "dashboard-screen",
    expectedHash: "#/dashboard",
    expectedCurrentNav: "ダッシュボード",
  },
];

afterEach(() => {
  cleanup();
  location.hash = "#/dashboard";
  vi.clearAllMocks();
});

describe("App two-factor navigation", () => {
  it.each(navigationCases)(
    "renders $expectedScreen for $hash with the supplied authorization",
    ({ hash, authUser, expectedScreen, expectedHash, expectedCurrentNav }) => {
      location.hash = hash;
      render(<App initialAuthUser={authUser} />);

      expect(screen.getByText(expectedScreen)).toBeVisible();
      expect(location.hash).toBe(expectedHash);
      if (expectedCurrentNav) {
        expect(
          within(
            screen.getByRole("navigation", { name: "メニュー" }),
          ).getByRole("button", { name: expectedCurrentNav }),
        ).toHaveAttribute("aria-current", "page");
      }
    },
  );
});
