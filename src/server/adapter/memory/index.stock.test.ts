import { describe, expect, it } from "vitest";
import { MemoryDeps } from ".";

describe("MemoryDeps stock upsert", () => {
  it("pins replacing an existing stock row", async () => {
    const deps = new MemoryDeps();
    await deps.stock.upsert({ storeId: "S-1", productId: "P-1", onHand: 3, inTransit: 1, onOrder: 2, asOf: "2026-12-24" });
    await deps.stock.upsert({ storeId: "S-1", productId: "P-1", onHand: 5, inTransit: 1, onOrder: 2, asOf: "2026-12-25" });
    expect(await deps.stock.list("S-1", "P-1")).toEqual([{ storeId: "S-1", productId: "P-1", onHand: 5, inTransit: 1, onOrder: 2, asOf: "2026-12-25" }]);
  });
});
