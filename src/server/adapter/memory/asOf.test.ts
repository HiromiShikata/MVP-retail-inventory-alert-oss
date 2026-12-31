import { describe, expect, it } from "vitest";
import { handleApi } from "../http/router";
import { MemoryDeps } from "./index";

describe("MemoryDeps asOf reads", () => {
  it("filters memory stock and exposes the asOf forecast fields", async () => {
    const deps = new MemoryDeps("A");
    deps.salesData.push({ storeId: "S", productId: "P-001", soldOn: "2026-12-20", quantity: 3 });
    const response = await handleApi(new Request("https://test.local/api/products/P-001?asOf=2026-12-19"), deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ asOf: "2026-12-19", stock: 0, monthlySales: [0] });
    const onOpeningDay = await handleApi(new Request("https://test.local/api/products/P-001?asOf=2026-12-20"), deps);
    expect(onOpeningDay.status).toBe(200);
    expect(await onOpeningDay.json()).toMatchObject({ asOf: "2026-12-20", stock: 1 });
  });
});
