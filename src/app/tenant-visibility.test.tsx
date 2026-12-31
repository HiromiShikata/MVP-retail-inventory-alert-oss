import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const authUser = vi.hoisted(() => ({
  userId: "user-1",
  displayName: "利用者",
  permissions: [ "tenant-switching"],
  roleId: "superuser",
}));

vi.mock("../api/client", () => ({
  api: {
    me: vi.fn().mockResolvedValue(authUser),
    stores: vi.fn().mockResolvedValue([]),
    dashboard: vi.fn().mockResolvedValue({ summary: { stock: { productCount: 0, amount: 0 }, toPurchase: { count: 0, amount: 0, withoutCostCount: 0 }, stagnant: { count: 0, amount: 0 }, shortageRisk: { count: 0, profitAmount: 0 }, productsWithoutCostCount: 0 }, toPurchase: [], stagnant: [] }),
  },
}));
const tenantContainer = vi.hoisted(() =>
  vi.fn(() => <select aria-label="テナント" />),
);
vi.mock("../tenant", () => ({ default: tenantContainer }));
vi.mock("../tenant/adapter/repository/tenantRepository", () => ({
  tenantRepository: {
    list: vi.fn().mockResolvedValue([]),
    selected: vi.fn().mockReturnValue(""),
    switch: vi.fn(),
  },
}));
vi.mock("../alerts", () => ({ default: () => <div /> }));
vi.mock("../products", () => ({ default: () => <div /> }));
vi.mock("../stores", () => ({ default: () => <div /> }));
vi.mock("../orders", () => ({ default: () => <div /> }));
vi.mock("../vouchers", () => ({ default: () => <div /> }));
vi.mock("../import", () => ({ default: () => <div /> }));
vi.mock("../overview", () => ({ default: () => <div /> }));
vi.mock("../org", () => ({ default: () => <div /> }));
vi.mock("../users", () => ({ default: () => <div /> }));

import { App } from "../App";

describe("App tenant selector visibility", () => {
  it("renders the tenant container for a superuser", async () => {
    render(<App />);

    expect(
      await screen.findByRole("combobox", { name: "テナント" }),
    ).toBeVisible();
    expect(tenantContainer).toHaveBeenCalled();
  });

  it("does not render the tenant container for a tenant administrator", async () => {
    vi.mocked((await import("../api/client")).api.me).mockResolvedValueOnce({
      userId: "user-2",
      displayName: "管理者",
      permissions: ["organization-management"],
      roleId: "tenant-admin",
    });

    render(<App />);

    await screen.findByRole("combobox", { name: "店舗" });
    expect(screen.queryByRole("combobox", { name: "テナント" })).toBeNull();
  });
});
