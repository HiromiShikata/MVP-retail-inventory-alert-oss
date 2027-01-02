/** @vitest-environment node */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryDeps } from "../memory";
import { handleApi } from "./router";
import { scopeDeps } from "./scopedDeps";
import type { AccessContext } from "../../usecases/accessContext";

const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);
const placement = {
  storeNodeIds: new Map([["S-X", "X"]]),
  departmentNodeIds: new Map([["S-X", new Map([["stationery", "X1"]])]]),
};
const access = (): AccessContext => ({
  user: { id: "user", displayName: "User", roleId: "scoped-admin", roleName: "Scoped admin" },
  permissions: ["data-import"],
  tenantId: "A",
  visibleNodeIds: new Set(["X", "X1"]),
  placement,
});
const product = (id: string, department = "stationery") => ({ id, name: id, code: id, jan: id, department, condition: "new", price: 100, leadTimeDays: 1, safetyStock: 1, targetStock: 1 } as const);

const seeded = () => {
  const deps = new MemoryDeps("A");
  deps.storesData.push({ id: "S-X", name: "X store", departments: ["stationery"] });
  deps.productsData.push(product("P-X"));
  deps.stocks.push({ storeId: "S-X", productId: "P-X", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-20" });
  return deps;
};

type ImportBody = { inserted: number; duplicates: number; rejected: { line: number; reason: string }[] };

const postImport = async (deps: MemoryDeps, payload: Record<string, unknown>): Promise<ImportBody> => {
  const response = await handleApi(
    request("/api/imports", {
      method: "POST",
      body: JSON.stringify(payload),
      headers: { "content-type": "application/json" },
    }),
    scopeDeps(deps, access()),
  );
  return (await response.json()) as ImportBody;
};

describe("stock import without a date column (characterization of the fix)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-31T16:30:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("registers each stock row as of the Japan-time day the file was imported", async () => {
    const deps = seeded();
    const body = await postImport(deps, {
      kind: "stock",
      csv: "jan,store,onHand\nP-X,S-X,5",
      mapping: { jan: "jan", store: "store", onHand: "onHand" },
    });
    expect(body).toEqual({ inserted: 1, duplicates: 0, rejected: [] });
    expect(deps.stocks.find((stock) => stock.productId === "P-X")).toMatchObject({ onHand: 5, asOf: "2027-01-01" });
  });
});

describe("dates and quantities that do not exist are rejected with a reason", () => {
  it("rejects a sales row whose date does not exist and keeps a valid row", async () => {
    const deps = seeded();
    const body = await postImport(deps, {
      kind: "sales",
      csv: "jan,store,date,quantity\nP-X,S-X,2026-13-45,1\nP-X,S-X,2026-12-20,2",
      mapping: { jan: "jan", store: "store", date: "date", quantity: "quantity" },
    });
    expect(body.inserted).toBe(1);
    expect(body.rejected).toEqual([{ line: 2, reason: "日付が正しくありません" }]);
  });

  it("rejects a sales row with an empty quantity instead of registering it as zero", async () => {
    const deps = seeded();
    const body = await postImport(deps, {
      kind: "sales",
      csv: "jan,store,date,quantity\nP-X,S-X,2026-12-20,",
      mapping: { jan: "jan", store: "store", date: "date", quantity: "quantity" },
    });
    expect(body.inserted).toBe(0);
    expect(body.rejected).toEqual([{ line: 2, reason: "数量が空です" }]);
  });

  it("rejects a stock row whose date does not exist", async () => {
    const deps = seeded();
    const body = await postImport(deps, {
      kind: "stock",
      csv: "jan,store,date,onHand\nP-X,S-X,2026-02-30,5",
      mapping: { jan: "jan", store: "store", date: "date", onHand: "onHand" },
    });
    expect(body.inserted).toBe(0);
    expect(body.rejected).toEqual([{ line: 2, reason: "日付が正しくありません" }]);
  });
});

describe("real dates without zero padding are registered", () => {
  it.each([
    {
      kind: "sales",
      date: "2026/1/5",
      csv: "jan,store,date,quantity\nP-X,S-X,2026/1/5,2",
      mapping: { jan: "jan", store: "store", date: "date", quantity: "quantity" },
      storedDate: (deps: MemoryDeps) => deps.salesData[0]?.soldOn,
    },
    {
      kind: "stock",
      date: "2026/1/5",
      csv: "jan,store,date,onHand\nP-X,S-X,2026/1/5,5",
      mapping: { jan: "jan", store: "store", date: "date", onHand: "onHand" },
      storedDate: (deps: MemoryDeps) => deps.stocks.find((stock) => stock.productId === "P-X")?.asOf,
    },
    {
      kind: "sales",
      date: "2026/1/5 9:00",
      csv: "jan,store,date,quantity\nP-X,S-X,2026/1/5 9:00,2",
      mapping: { jan: "jan", store: "store", date: "date", quantity: "quantity" },
      storedDate: (deps: MemoryDeps) => deps.salesData[0]?.soldOn,
    },
    {
      kind: "stock",
      date: "2026/1/5 9:00",
      csv: "jan,store,date,onHand\nP-X,S-X,2026/1/5 9:00,5",
      mapping: { jan: "jan", store: "store", date: "date", onHand: "onHand" },
      storedDate: (deps: MemoryDeps) => deps.stocks.find((stock) => stock.productId === "P-X")?.asOf,
    },
  ])("registers a $kind row dated $date as 2026-01-05", async ({ kind, csv, mapping, storedDate }) => {
    const deps = seeded();
    const body = await postImport(deps, { kind, csv, mapping });
    expect(body).toEqual({ inserted: 1, duplicates: 0, rejected: [] });
    expect(storedDate(deps)).toBe("2026-01-05");
  });
});

describe("nonexistent dates are rejected for generic sales and stock imports", () => {
  it.each([
    {
      kind: "sales",
      csv: "jan,store,date,quantity\nP-X,S-X,2026/2/30,2",
      mapping: { jan: "jan", store: "store", date: "date", quantity: "quantity" },
      wasRegistered: (deps: MemoryDeps) => deps.salesData.some((sale) => sale.soldOn === "2026-02-30"),
    },
    {
      kind: "stock",
      csv: "jan,store,date,onHand\nP-X,S-X,2026/2/30,5",
      mapping: { jan: "jan", store: "store", date: "date", onHand: "onHand" },
      wasRegistered: (deps: MemoryDeps) => deps.stocks.some((stock) => stock.asOf === "2026-02-30"),
    },
  ])("rejects a $kind row dated 2026/2/30 without registering it", async ({ kind, csv, mapping, wasRegistered }) => {
    const deps = seeded();
    const body = await postImport(deps, { kind, csv, mapping });
    expect(body).toEqual({ inserted: 0, duplicates: 0, rejected: [{ line: 2, reason: "日付が正しくありません" }] });
    expect(wasRegistered(deps)).toBe(false);
  });
});
