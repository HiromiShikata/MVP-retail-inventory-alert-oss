/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../memory";
import { handleApi } from "./router";
import { scopeDeps } from "./scopedDeps";
import type { AccessContext } from "../../usecases/accessContext";
import { smaregiPurchaseCsv } from "../../domain/__fixtures__/import/smaregiPurchase";
import { smaregiSalesCsv } from "../../domain/__fixtures__/import/smaregiSales";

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
const product = (id: string) => ({ id, name: id, code: id, jan: id, department: "stationery", condition: "new", price: 100, leadTimeDays: 1, safetyStock: 1, targetStock: 1 } as const);

const seeded = () => {
  const deps = new MemoryDeps("A");
  deps.storesData.push({ id: "S-X", name: "X store", departments: ["stationery"] });
  deps.productsData.push(product("P-X"));
  deps.stocks.push({ storeId: "S-X", productId: "P-X", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-20" });
  return deps;
};

const postImport = (deps: MemoryDeps, body: Record<string, unknown>, importPurchaseEnabled = true) =>
  handleApi(
    request("/api/imports", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    }),
    scopeDeps(deps, access()),
    () => new Date(),
    true,
    importPurchaseEnabled,
  ) as Promise<Response>;

describe("purchase kind import rejects an undetermined format", () => {
  it("returns the line 1 reason with zero counts and writes no sales rows", async () => {
    const deps = seeded();
    const response = await postImport(deps, { kind: "purchase", csv: "foo,bar\n1,2", mapping: {} });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      format: null,
      inserted: 0,
      duplicates: 0,
      rejected: [{ line: 1, reason: "形式を判別できません" }],
    });
    expect(await deps.sales.list("S-X", "P-X")).toEqual([]);
  });
});

describe("column-mapped sales import reports the duplicates count", () => {
  it("counts rows already present on a second import of the same file and keeps inserted and rejected", async () => {
    const deps = seeded();
    const csv = "jan,store,date,quantity\nP-X,S-X,2026-12-20,1\nP-X,S-X,2026-12-21,2";
    const mapping = { jan: "jan", store: "store", date: "date", quantity: "quantity" };
    const first = await postImport(deps, { kind: "sales", csv, mapping });
    expect(await first.json()).toEqual({ inserted: 2, duplicates: 0, rejected: [] });
    const second = await postImport(deps, { kind: "sales", csv, mapping });
    expect(await second.json()).toEqual({ inserted: 0, duplicates: 2, rejected: [] });
  });
});

describe("format detection is kept for a purchase file posted under another kind", () => {
  it("pins that a smaregi purchase file under the sales kind is detected and reports its format", async () => {
    const deps = seeded();
    const response = await postImport(deps, { kind: "sales", csv: smaregiPurchaseCsv, mapping: {} });
    expect((await response.json()).format).toBe("smaregi-purchase");
  });
});

describe("purchase kind accepts only purchase formats", () => {
  it("rejects a sales-format file under the purchase kind and writes no sales rows", async () => {
    const deps = seeded();
    const response = await postImport(deps, { kind: "purchase", csv: smaregiSalesCsv, mapping: {} });
    expect(await response.json()).toEqual({
      format: null,
      inserted: 0,
      duplicates: 0,
      rejected: [{ line: 1, reason: "形式を判別できません" }],
    });
    expect(await deps.sales.list("S-X", "P-X")).toEqual([]);
  });

  it("detects a smaregi purchase file under the purchase kind", async () => {
    const deps = seeded();
    const response = await postImport(deps, { kind: "purchase", csv: smaregiPurchaseCsv, mapping: {} });
    expect((await response.json()).format).toBe("smaregi-purchase");
  });
});

describe("purchase kind is handled as before when the feature is off", () => {
  it("detects a smaregi purchase file under the purchase kind by format, as the screen did before", async () => {
    const deps = seeded();
    const response = await postImport(deps, { kind: "purchase", csv: smaregiPurchaseCsv, mapping: {} }, false);
    expect((await response.json()).format).toBe("smaregi-purchase");
  });

  it("does not restrict a sales-format file under the purchase kind when the feature is off", async () => {
    const deps = seeded();
    const response = await postImport(deps, { kind: "purchase", csv: smaregiSalesCsv, mapping: {} }, false);
    expect((await response.json()).format).toBe("smaregi-sales");
  });
});
