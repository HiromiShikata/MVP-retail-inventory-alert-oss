import { describe, expect, it, vi } from "vitest";
import { MemoryAuthDeps } from "../server/adapter/memory/auth";
import { MemoryDeps } from "../server/adapter/memory";
import { addMonths } from "../server/domain/amountOutlook";
import { hashPassword } from "../server/domain/passwordHash";
import { handleRequest } from "./handler";

const request = (path: string, init?: RequestInit) =>
  new Request(`https://test.local${path}`, init);

const seededContext = async (timePointEnabled: boolean) => {
  const auth = new MemoryAuthDeps();
  auth.addTenant({ id: "A", name: "A" });
  auth.addRole("field-staff", "Field staff", []);
  auth.addOrgUnit({ id: "X", name: "X", tenantId: "A", parentId: null, kind: "store" });
  auth.addOrgUnit({ id: "X1", name: "X1", tenantId: "A", parentId: "X", kind: "department" });
  await auth.users.upsert({
    id: "staff",
    displayName: "Staff",
    passwordHash: await hashPassword("secret"),
    disabled: false,
    roleId: "field-staff",
    tenantId: "A",
  });
  auth.affiliate("staff", "X");
  auth.setPlacement("A", {
    storeNodeIds: new Map([["S", "X"]]),
    departmentNodeIds: new Map([["S", new Map([["stationery", "X1"]])]]),
  });

  const deps = new MemoryDeps("A");
  deps.productsData.push({
    id: "P-001",
    name: "Product",
    code: "P-001",
    jan: "P-001",
    department: "stationery",
    condition: "new",
    price: 100,
    leadTimeDays: 1,
    safetyStock: 1,
    targetStock: 1,
  });
  for (let index = 0; index < 142; index += 1) {
    const period = addMonths("2015-01", index);
    deps.salesAmountsData.push({
      storeId: "S",
      productId: "P-001",
      period,
      amount: period === "2025-07" ? 110 : period === "2025-08" ? 120 : period === "2025-09" ? 130 : 100,
      unit: "yen",
      source: "estat-household-survey",
    });
  }
  return {
    auth,
    deps,
    rateLimits: { disabledForLocalDevelopment: true },
    assets: { fetch: async () => new Response("asset") },
    timePointEnabled,
    now: () => new Date("2026-12-20T00:00:00.000Z"),
    depsForTenant: () => deps,
  };
};

const sessionCookie = async (current: Awaited<ReturnType<typeof seededContext>>) => {
  const response = await handleRequest(
    request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ userId: "staff", password: "secret" }),
      headers: { "content-type": "application/json" },
    }),
    current,
  );
  expect(response.status).toBe(200);
  return response.headers.get("set-cookie")!.split(";")[0]!;
};

vi.mock("../server/domain/passwordHash", async () => (await import("../server/domain/passwordHash.testSupport")).fastPasswordHashModule);

describe("amount outlook feature flag", () => {
  it("keeps the origin HTTP response when the time-point feature is off", async () => {
    const current = await seededContext(false);
    const cookie = await sessionCookie(current);
    const response = await handleRequest(
      request("/api/products/P-001/amount-outlook?asOf=2025-06-30", { headers: { cookie } }),
      current,
    );

    expect(response.status).toBe(200);
    const body = await response.json() as {
      asOf: string;
      points: Array<{ period: string; actual: number | null; forecast: number | null; actualAfter: number | null }>;
      outlook: { lastPeriod: string; forecastPeriods: string[] };
    };
    expect(body.asOf).toBe("2026-10-31");
    expect(body.outlook.lastPeriod).toBe("2026-10");
    expect(body.outlook.forecastPeriods).toEqual(["2026-11", "2026-12", "2027-01"]);
    expect(body.points).toHaveLength(145);
    expect(body.points.at(-1)?.period).toBe("2027-01");
    expect(body.points.filter((point) => point.forecast !== null)).toHaveLength(3);
  });

  it("returns the twelve-month detail range when the time-point feature is on", async () => {
    const current = await seededContext(true);
    const cookie = await sessionCookie(current);
    const response = await handleRequest(
      request("/api/products/P-001/amount-outlook?asOf=2025-06-30", { headers: { cookie } }),
      current,
    );

    expect(response.status).toBe(200);
    const body = await response.json() as {
      asOf: string;
      points: Array<{ period: string; actual: number | null; forecast: number | null; actualAfter: number | null }>;
      outlook: { lastPeriod: string; forecastPeriods: string[] };
    };
    expect(body.asOf).toBe("2025-06-30");
    expect(body.outlook.lastPeriod).toBe("2025-06");
    expect(body.outlook.forecastPeriods).toEqual(["2025-07", "2025-08", "2025-09"]);
    expect(body.points).toHaveLength(142);
    expect(body.points.at(-1)?.period).toBe("2026-10");
    expect(body.points.filter((point) => point.forecast !== null)).toHaveLength(12);
    expect(body.points.filter((point) => point.actualAfter !== null)).toHaveLength(16);
  });
});
