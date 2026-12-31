/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../memory";
import { handleApi } from "./router";
import { scopeDeps } from "./scopedDeps";
import type { AccessContext } from "../../usecases/accessContext";

const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);
const placement = {
  storeNodeIds: new Map([["S-X", "X"], ["S-Y", "Y"]]),
  departmentNodeIds: new Map([
    ["S-X", new Map([["stationery", "X1"]])],
    ["S-Y", new Map([["stationery", "Y1"]])],
  ]),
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
  deps.storesData.push({ id: "S-X", name: "X store", departments: ["stationery"] }, { id: "S-Y", name: "Y store", departments: ["stationery"] });
  deps.productsData.push(product("P-X"), product("P-Y"));
  deps.stocks.push(
    { storeId: "S-X", productId: "P-X", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-20" },
    { storeId: "S-Y", productId: "P-Y", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-20" },
  );
  return deps;
};

const importMapped = (deps: MemoryDeps, csv: string) =>
  handleApi(
    request("/api/imports", {
      method: "POST",
      body: JSON.stringify({ kind: "sales", csv, mapping: { jan: "jan", store: "store", date: "date", quantity: "quantity" } }),
      headers: { "content-type": "application/json" },
    }),
    scopeDeps(deps, access()),
  );

const importMappedStock = (deps: MemoryDeps, csv: string) =>
  handleApi(
    request("/api/imports", {
      method: "POST",
      body: JSON.stringify({ kind: "stock", csv, mapping: { jan: "jan", store: "store", date: "date", onHand: "onHand" } }),
      headers: { "content-type": "application/json" },
    }),
    scopeDeps(deps, access()),
  );

describe("mapped sales import: store rejection (characterization)", () => {
  it("inserts a row whose store cell is a visible store id", async () => {
    const response = await importMapped(seeded(), "jan,store,date,quantity\nP-X,S-X,2026-12-20,1");
    const body = (await response.json()) as { inserted: number; rejected: unknown[] };
    expect(response.status).toBe(200);
    expect(body).toEqual({ inserted: 1, duplicates: 0, rejected: [] });
  });

  it("rejects a row whose store is registered but outside the user's scope with 担当範囲外です", async () => {
    const response = await importMapped(seeded(), "jan,store,date,quantity\nP-X,S-Y,2026-12-20,1");
    const body = (await response.json()) as { inserted: number; rejected: { line: number; reason: string }[] };
    expect(body).toEqual({ inserted: 0, duplicates: 0, rejected: [{ line: 2, reason: "担当範囲外です" }] });
  });

  it("rejects a row whose store cell is a store name with 店舗が未登録です, not 担当範囲外です", async () => {
    const response = await importMapped(seeded(), "jan,store,date,quantity\nP-X,X store,2026-12-20,1");
    const body = (await response.json()) as { inserted: number; rejected: { line: number; reason: string }[] };
    expect(body).toEqual({ inserted: 0, duplicates: 0, rejected: [{ line: 2, reason: "店舗が未登録です" }] });
  });

  it("reports a repeated valid sales row as a duplicate without changing stored sales", async () => {
    const deps = seeded();
    const csv = "jan,store,date,quantity\nP-X,S-X,2026-12-20,1";
    const first = await importMapped(deps, csv);
    const storedAfterFirst = [...deps.salesData];
    const second = await importMapped(deps, csv);
    expect((await first.json()) as unknown).toMatchObject({ inserted: 1, rejected: [] });
    expect(await second.json()).toEqual({ inserted: 0, duplicates: 1, rejected: [] });
    expect(deps.salesData).toEqual(storedAfterFirst);
  });

  it("rejects the same unknown-JAN sales row again instead of counting it as a duplicate", async () => {
    const deps = seeded();
    const csv = "jan,store,date,quantity\nUNKNOWN,S-X,2026-12-21,1";
    const first = await importMapped(deps, csv);
    const second = await importMapped(deps, csv);
    const expected = { inserted: 0, duplicates: 0, rejected: [{ line: 2, reason: "必須列または商品が不正です" }] };
    expect(await first.json()).toEqual(expected);
    expect(await second.json()).toEqual(expected);
  });
});

describe("mapped stock import: duplicate response", () => {
  it("includes zero duplicates on the first stock import", async () => {
    const response = await importMappedStock(seeded(), "jan,store,date,onHand\nP-X,S-X,2026-12-20,4");
    expect(await response.json()).toEqual({ inserted: 1, duplicates: 0, rejected: [] });
  });

  it("repeats an unknown JAN rejection without counting a duplicate", async () => {
    const deps = seeded();
    const csv = "jan,store,date,onHand\nP-UNKNOWN,S-X,2026-12-20,4";
    const first = await importMappedStock(deps, csv);
    const second = await importMappedStock(deps, csv);
    expect(await first.json()).toEqual({ inserted: 0, duplicates: 0, rejected: [{ line: 2, reason: "数量が数値ではありません" }] });
    expect(await second.json()).toEqual({ inserted: 0, duplicates: 0, rejected: [{ line: 2, reason: "数量が数値ではありません" }] });
  });
});
