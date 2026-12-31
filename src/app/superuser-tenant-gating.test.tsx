import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setSelectedTenantId } from "../api/client";
import { App } from "../App";

const tenantScopedPaths = [
  "/api/alerts",
  "/api/stores",
  "/api/products",
  "/api/dashboard",
];
const isTenantScoped = (path: string) =>
  tenantScopedPaths.some(
    (prefix) =>
      path === prefix ||
      path.startsWith(`${prefix}?`) ||
      path.startsWith(`${prefix}/`),
  );

const superuser = {
  userId: "sample.admin",
  displayName: "サンプル管理者",
  roleId: "superuser",
  permissions: [

    "data-import",
    "tenant-switching",
    "organization-management",
    "user-management",
  ],
  tenantId: null,
  tenantName: null,
};

const createStub = () => {
  const requests: Array<{ path: string; tenantId: string | null }> = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = String(input);
    const tenantId = new Headers(init?.headers).get("x-tenant-id");
    requests.push({ path, tenantId });
    if (path === "/api/auth/me") return new Response(JSON.stringify(superuser));
    if (path === "/api/tenants")
      return new Response(
        JSON.stringify([{ id: "T-SAMPLE", name: "株式会社サンプル" }]),
      );
    if (path.startsWith("/api/alerts/summary"))
      return new Response(
        JSON.stringify({ sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 0 }),
      );
    if (path.includes("/demand-forecast"))
      return new Response(
        JSON.stringify({ trend: { state: "noTerm" }, forecast: { annualDaily: null, regularDaily: null, correction: { state: "noData" }, correctedDaily: null } }),
      );
    if (path === "/api/overview")
      return new Response(
        JSON.stringify({ qualifies: tenantId === "T-SAMPLE", nodes: [] }),
      );
    if (path === "/api/dashboard")
      return new Response(JSON.stringify({ summary: { stock: { productCount: 0, amount: 0 }, toPurchase: { count: 0, amount: 0, withoutCostCount: 0 }, stagnant: { count: 0, amount: 0 }, shortageRisk: { count: 0, profitAmount: 0 }, productsWithoutCostCount: 0 }, toPurchase: [], stagnant: [] }));
    return new Response(JSON.stringify([]));
  });
  return requests;
};

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  setSelectedTenantId(null);
  location.hash = "#/alerts";
});

describe("superuser tenant gating", () => {
  it("sends no tenant-scoped request before a tenant is chosen", async () => {
    const requests = createStub();
    location.hash = "#/alerts";
    render(<App />);

    await screen.findByRole("combobox", { name: "テナント" });
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(requests.filter(({ path }) => isTenantScoped(path))).toEqual([]);
  });

  it("sends the tenant-scoped requests with the chosen tenant and shows 在庫 afterwards", async () => {
    const requests = createStub();
    location.hash = "#/alerts";
    render(<App />);
    await screen.findByRole("option", { name: "株式会社サンプル" });
    fireEvent.change(
      await screen.findByRole("combobox", { name: "テナント" }),
      {
        target: { value: "T-SAMPLE" },
      },
    );
    await waitFor(() => {
      expect(
        requests.filter(
          ({ path, tenantId }) =>
            path === "/api/dashboard" && tenantId === "T-SAMPLE",
        ),
      ).not.toHaveLength(0);
    });
    expect(
      requests.filter(
        ({ path, tenantId }) => isTenantScoped(path) && tenantId === null,
      ),
    ).toEqual([]);
    expect(
      (await screen.findAllByRole("button", { name: "在庫" })).length,
    ).toBeGreaterThan(0);
  });
});
