/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../memory";
import { handleApi } from "./router";
import { scopeDeps } from "./scopedDeps";

const request = (value: unknown): Request => new Request("https://test.local/api/imports", {
  method: "POST",
  body: JSON.stringify(value),
  headers: { "content-type": "application/json" },
});

describe("stocktake store-code scope", () => {
  it("reports an outside-scope store code as 担当範囲外です", async () => {
    const raw = new MemoryDeps("A");
    raw.storesData.length = 0;
    raw.productsData.length = 0;
    raw.storesData.push(
      { id: "S-VISIBLE", name: "Visible", code: "STORE-VISIBLE", departments: [] },
      { id: "S-HIDDEN", name: "Hidden", code: "STORE-HIDDEN", departments: [] },
    );
    raw.productsData.push({ id: "P-001", name: "Product", code: "4900000000001", jan: "4900000000001", department: "本", condition: "new", price: 500, leadTimeDays: 1, safetyStock: 0, targetStock: 0 });
    raw.stocks.push({ storeId: "S-VISIBLE", productId: "P-001", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-20" });
    const deps = scopeDeps(raw, {
      user: { id: "user", displayName: "User", roleId: "scoped-admin", roleName: "Scoped admin" },
      permissions: ["data-import"],
      tenantId: "A",
      visibleNodeIds: new Set(["VISIBLE"]),
      placement: { storeNodeIds: new Map([["S-VISIBLE", "VISIBLE"]]), departmentNodeIds: new Map() },
    });

    const response = await handleApi(request({
      kind: "stocktake",
      csv: "JAN,店舗,実在庫数,棚卸日\n4900000000001,STORE-HIDDEN,3,2026-12-25",
      mapping: { jan: "JAN", store: "店舗", countedQuantity: "実在庫数", countedOn: "棚卸日" },
    }), deps);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ inserted: 0, duplicates: 0, rejected: [{ line: 2, reason: "担当範囲外です" }] });
    expect(raw.storesData).toHaveLength(2);
  });
});
