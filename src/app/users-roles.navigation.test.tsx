import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("../api/client", () => ({ api: { me: vi.fn().mockResolvedValue({ userId: "owner", displayName: "Owner", permissions: ["user-management", "role-management", "organization-management"], tenantName: "株式会社サンプル" }), stores: vi.fn().mockResolvedValue([]), overview: vi.fn().mockResolvedValue({ qualifies: true }), alerts: vi.fn().mockResolvedValue([]), products: vi.fn().mockResolvedValue([]), alertSummary: vi.fn().mockResolvedValue({ sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 0 }), orders: vi.fn().mockResolvedValue([]), vouchers: vi.fn().mockResolvedValue([]) } }));
import { App } from "../App";

describe("settings navigation", () => {
  it("gates organization, users, and roles by bundle permissions", async () => {
    location.hash = "#/alerts";
    render(<App />);
    expect(await screen.findAllByRole("button", { name: "組織" })).not.toHaveLength(0);
    expect(screen.getAllByRole("button", { name: "利用者" })).not.toHaveLength(0);
    expect(screen.getAllByRole("button", { name: "ロール" })).not.toHaveLength(0);
  });
});
