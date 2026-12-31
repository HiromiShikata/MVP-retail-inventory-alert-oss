/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { ForbiddenError } from "../../domain/errors";
import { MemoryDeps } from "../memory";
import { scopeDeps } from "./scopedDeps";

const access = {
  user: { id: "user", displayName: "User", roleId: "scoped-admin", roleName: "Scoped admin" },
  permissions: ["data-import"] as const,
  tenantId: "A",
  visibleNodeIds: new Set(["VISIBLE"]),
  placement: {
    storeNodeIds: new Map([["S-001", "VISIBLE"], ["S-002", "HIDDEN"]]),
    departmentNodeIds: new Map(),
  },
};

const visibleProduct = {
  id: "P-001",
  name: "サンプル商品A",
  code: "C-001",
  jan: "9780000003218",
  department: "本・コミック",
  condition: "new",
  price: 1200,
  leadTimeDays: 7,
  safetyStock: 3,
  targetStock: 13,
};
const hiddenProduct = {
  id: "P-003",
  name: "中古 PS5 ソフト・冒険の島",
  code: "U-003",
  jan: "4900000000100",
  department: "game",
  condition: "used",
  price: 4440,
  leadTimeDays: 9,
  safetyStock: 63,
  targetStock: 73,
};

describe("scoped alert deletion", () => {
  it("deletes an existing visible alert", async () => {
    const deps = new MemoryDeps("A");
    deps.productsData.push(visibleProduct);
    deps.alertsData.push({ id: "A-VISIBLE", kind: "shortage-risk", productId: visibleProduct.id, storeId: "S-001", status: "未対応", createdAt: "2026-12-25" });

    await scopeDeps(deps, access).alerts.deleteMany(["A-VISIBLE"]);

    expect(deps.alertsData).toEqual([]);
  });

  it("ignores an alert deleted by a concurrent recompute and deletes visible alerts", async () => {
    const deps = new MemoryDeps("A");
    deps.productsData.push(visibleProduct);
    deps.alertsData.push({ id: "A-VISIBLE", kind: "shortage-risk", productId: visibleProduct.id, storeId: "S-001", status: "未対応", createdAt: "2026-12-25" });

    const scoped = scopeDeps(deps, access);
    await scoped.alerts.deleteMany(["A-DELETED", "A-VISIBLE"]);

    expect(deps.alertsData).toEqual([]);
  });

  it("still rejects deletion of an existing alert outside the caller scope", async () => {
    const deps = new MemoryDeps("A");
    deps.productsData.push(hiddenProduct);
    deps.alertsData.push({ id: "A-HIDDEN", kind: "shortage-risk", productId: hiddenProduct.id, storeId: "S-002", status: "未対応", createdAt: "2026-12-25" });

    const scoped = scopeDeps(deps, access);

    await expect(scoped.alerts.deleteMany(["A-HIDDEN"])).rejects.toBeInstanceOf(ForbiddenError);
    expect(deps.alertsData).toHaveLength(1);
  });
});
