/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { handleApi } from "./router";
import { scopeDeps } from "./scopedDeps";
import { MemoryDeps } from "../memory";
import type { AccessContext } from "../../usecases/accessContext";
import { addMonths } from "../../domain/amountOutlook";

const request = (path: string) => new Request(`https://test.local${path}`);
const access = (visibleNodeIds: string[] = ["X"]): AccessContext => ({
  user: { id: "u", displayName: "User", roleId: "r", roleName: "Role" },
  permissions: [],
  tenantId: "A",
  visibleNodeIds: new Set(visibleNodeIds),
  placement: {
    storeNodeIds: new Map([["S", "X"]]),
    departmentNodeIds: new Map(),
  },
});

const seededDeps = () => {
  const memory = new MemoryDeps("A");
  for (const period of [
    "2025-01",
    "2025-02",
    "2025-03",
    "2025-04",
    "2025-05",
    "2025-06",
  ]) {
    memory.salesAmountsData.push({
      storeId: "S",
      productId: "P-001",
      period,
      amount: 100,
      unit: "yen",
      source: "estat-household-survey",
    });
  }
  memory.salesAmountsData.push({
    storeId: "S",
    productId: "P-001",
    period: "2025-07",
    amount: 110,
    unit: "yen",
    source: "estat-household-survey",
  });
  return memory;
};

const fullSeededDeps = () => {
  const memory = new MemoryDeps("A");
  for (let index = 0; index < 142; index += 1) {
    const period = addMonths("2015-01", index);
    memory.salesAmountsData.push({
      storeId: "S",
      productId: "P-001",
      period,
      amount: period === "2025-07" ? 110 : period === "2025-08" ? 120 : period === "2025-09" ? 130 : 100,
      unit: "yen",
      source: "estat-household-survey",
    });
  }
  return memory;
};

describe("amount outlook HTTP boundary", () => {
  it("lists each product's three-month summary at the time point", async () => {
    const deps = scopeDeps(seededDeps(), access());
    const response = await handleApi(
      request("/api/amount-outlook?asOf=2025-06-30"),
      deps,
    );
    expect(response.status).toBe(200);
    const rows = (await response.json()) as Array<{
      productId: string;
      measure: string;
      unit: string;
      outlook: {
        lastPeriod: string;
        forecastPeriods: string[];
        latestActual: number;
      };
    }>;
    expect(rows).toEqual([
      expect.objectContaining({
        productId: "P-001",
        measure: "household_spending",
        unit: "yen",
        outlook: expect.objectContaining({
          lastPeriod: "2025-06",
          forecastPeriods: ["2025-07", "2025-08", "2025-09"],
          latestActual: 100,
        }),
      }),
    ]);
  });

  it("returns the product's full points and three-month summary", async () => {
    const deps = scopeDeps(fullSeededDeps(), access());
    const response = await handleApi(
      request("/api/products/P-001/amount-outlook?asOf=2025-06-30"),
      deps,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      points: Array<{
        period: string;
        actual: number | null;
        forecast: number | null;
        actualAfter: number | null;
      }>;
      outlook: {
        forecastPeriods: string[];
        forecastTotal: number;
        actualTotal: number | null;
        differenceRate: number | null;
      };
    };
    expect(body.points.map((point) => point.period)).toEqual(
      Array.from({ length: 142 }, (_, index) => addMonths("2015-01", index)),
    );
    expect(body.points.filter((point) => point.actual !== null)).toHaveLength(126);
    expect(body.points.filter((point) => point.forecast !== null)).toHaveLength(12);
    expect(body.points.filter((point) => point.actualAfter !== null)).toHaveLength(16);
    expect(body.points.at(-1)?.period).toBe("2026-10");
    expect(body.outlook.forecastPeriods).toEqual(["2025-07", "2025-08", "2025-09"]);
    expect(body.outlook.forecastTotal).toBe(300);
    expect(body.outlook.actualTotal).toBe(360);
    expect(body.outlook.differenceRate).toBe(20);
  });

  it("decodes an encoded product id before looking up amount outlook", async () => {
    const rawId = "T-SAMPLE-SHOP-sample department ";
    const memory = seededDeps();
    for (const row of memory.salesAmountsData) row.productId = rawId;
    const response = await handleApi(
      request(`/api/products/${encodeURIComponent(rawId)}/amount-outlook?asOf=2025-06-30`),
      memory,
    );
    expect(response.status).toBe(200);
  });

  it("defaults to the latest time point when no asOf is given", async () => {
    const deps = scopeDeps(seededDeps(), access());
    const body = (await (
      await handleApi(request("/api/amount-outlook"), deps)
    ).json()) as Array<{ outlook: { lastPeriod: string } }>;
    expect(body[0]?.outlook.lastPeriod).toBe("2025-07");
  });

  it("rejects an invalid time point", async () => {
    const deps = scopeDeps(seededDeps(), access());
    expect(
      (await handleApi(request("/api/amount-outlook?asOf=2025-02-30"), deps))
        .status,
    ).toBe(400);
  });

  it("returns 404 for a product with no amount series", async () => {
    const deps = scopeDeps(seededDeps(), access());
    expect(
      (await handleApi(request("/api/products/unknown/amount-outlook"), deps))
        .status,
    ).toBe(404);
  });

  it("returns no rows for a store the user cannot see", async () => {
    const deps = scopeDeps(seededDeps(), access(["Y"]));
    const response = await handleApi(
      request("/api/amount-outlook?storeId=S"),
      deps,
    );
    expect(await response.json()).toEqual([]);
  });
});
