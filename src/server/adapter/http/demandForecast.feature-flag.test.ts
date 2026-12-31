/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { handleApi } from "./router";
import { scopeDeps } from "./scopedDeps";
import { MemoryDeps } from "../memory";
import type { AccessContext } from "../../usecases/accessContext";

const request = (path: string) => new Request(`https://test.local${path}`);
const access = (): AccessContext => ({
  user: { id: "u", displayName: "User", roleId: "r", roleName: "Role" },
  permissions: ["data-import"],
  tenantId: "A",
  visibleNodeIds: new Set(["X"]),
  placement: { storeNodeIds: new Map([["S", "X"]]), departmentNodeIds: new Map() },
});

describe("demand forecast feature flag at the HTTP boundary", () => {
  it("preserves existing weekly sales fields in disabled product responses", async () => {
    const deps = new MemoryDeps();
    deps.productsData.push({ id: "P-1", name: "Product", code: "C-1", jan: "J-1", department: "books", condition: "new", price: 100, leadTimeDays: 7, safetyStock: 0, targetStock: 0 });
    const fields = { weeklySales: [2, 3], weeklySalesStartDates: ["2026-12-14", "2026-12-21"], recent4WeeksSales: 5, previous4WeeksSales: 4, recentWeeklySales: [5] };
    const product = { ...deps.productsData[0]!, ...fields };
    deps.products.list = async () => [product];
    deps.products.get = async () => product;

    for (const path of ["/api/products", "/api/products/P-1"]) {
      const response = await handleApi(request(path), deps, undefined, true, false, false);
      expect(response.status).toBe(200);
      const body = await response.json();
      const row = Array.isArray(body) ? body[0] : body;
      expect(row).toMatchObject({ weeklySales: [2, 3], weeklySalesStartDates: ["2026-12-14", "2026-12-21"] });
      expect(row).not.toHaveProperty("recent4WeeksSales");
      expect(row).not.toHaveProperty("previous4WeeksSales");
      expect(row).not.toHaveProperty("recentWeeklySales");
    }
  });

  it("excludes as-of-day sales from the recent four-week alert window when enabled", async () => {
    const deps = new MemoryDeps();
    deps.productsData.push({ id: "P-1", name: "Product", code: "C-1", jan: "J-1", department: "books", condition: "new", price: 100, leadTimeDays: 7, safetyStock: 0, targetStock: 0 });
    deps.salesData.push(
      { storeId: "S-1", productId: "P-1", soldOn: "2026-12-27", quantity: 2 },
      { storeId: "S-1", productId: "P-1", soldOn: "2026-12-28", quantity: 9 },
    );
    deps.alertsData.push({ id: "A-1", kind: "return-deadline", productId: "P-1", storeId: "S-1", status: "open" as never, createdAt: "2026-12-27T00:00:00Z" });

    const response = await handleApi(request("/api/alerts?asOf=2026-12-28"), deps, undefined, true, false, true);
    const alerts = await response.json() as Array<{ recent4WeeksSales?: number }>;

    expect(response.status).toBe(200);
    expect(alerts[0]?.recent4WeeksSales).toBe(2);
  });

  it("keeps the origin behavior when disabled and serves the feature when enabled", async () => {
    const deps = scopeDeps(new MemoryDeps("A"), access());

    const disabled = await handleApi(request("/api/products/P-001/demand-forecast"), deps, undefined, true, false, false);
    expect(disabled.status).toBe(404);

    const enabled = await handleApi(request("/api/products/P-001/demand-forecast"), deps, undefined, true, false, true);
    expect(enabled.status).toBe(200);
    expect(await enabled.json()).toEqual({
      trend: { state: "noTerm" },
      forecast: {
        annualDaily: 0,
        regularDaily: 0,
        saleWeeksUnpriced: false,
        correction: { state: "noData" },
        correctedDaily: 0,
      },
    });
  });
});
