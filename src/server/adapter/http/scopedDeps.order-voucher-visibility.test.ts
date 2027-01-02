/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../memory";
import { ForbiddenError } from "../../domain/errors";
import { scopeDeps } from "./scopedDeps";
import type { AccessContext } from "../../usecases/accessContext";

const placement = {
  storeNodeIds: new Map([["S-X", "X"]]),
  departmentNodeIds: new Map([
    ["S-X", new Map([["stationery", "X1"], ["book", "X2"]])],
  ]),
};
const access = (visibleNodeIds: string[]): AccessContext => ({
  user: { id: "user", displayName: "User", roleId: "scoped-admin", roleName: "Scoped admin" },
  permissions: ["ordering", "voucher-confirmation"],
  tenantId: "A",
  visibleNodeIds: new Set(visibleNodeIds),
  placement,
});
const product = (id: string, department: string) => ({ id, name: id, code: id, jan: id, department, condition: "new", price: 100, leadTimeDays: 1, safetyStock: 1, targetStock: 1 } as const);

const seeded = () => {
  const deps = new MemoryDeps("A");
  deps.storesData.push({ id: "S-X", name: "X store", departments: ["stationery", "book"] });
  deps.productsData.push(product("P-STAT", "stationery"), product("P-BOOK", "book"));
  deps.ordersData.push(
    {
      id: "O-MIXED",
      storeId: "S-X",
      status: "提案",
      supplier: "supplier",
      createdAt: "2026-12-20",
      lines: [
        { productId: "P-STAT", quantity: 1, unitPrice: 100 },
        { productId: "P-BOOK", quantity: 2, unitPrice: 300 },
      ],
    },
    {
      id: "O-STAT",
      storeId: "S-X",
      status: "提案",
      supplier: "supplier",
      createdAt: "2026-12-20",
      lines: [{ productId: "P-STAT", quantity: 1, unitPrice: 100 }],
    },
    { id: "O-EMPTY", storeId: "S-X", status: "提案", supplier: "supplier", createdAt: "2026-12-20", lines: [] },
  );
  deps.vouchersData.push(
    { id: "V-STORE", supplier: "supplier", type: "請求書", date: "2026-12-20", total: 100, status: "読取済み", storeId: "S-X", lines: [] },
    { id: "V-MIXED", supplier: "supplier", type: "請求書", date: "2026-12-20", total: 100, status: "読取済み", orderId: "O-MIXED", lines: [] },
    { id: "V-STAT", supplier: "supplier", type: "請求書", date: "2026-12-20", total: 100, status: "読取済み", orderId: "O-STAT", lines: [] },
  );
  return deps;
};

describe("order and voucher visibility for department-limited users", () => {
  it("hides a whole order when only some of its lines are visible", async () => {
    const scoped = scopeDeps(seeded(), access(["X1"]));

    await expect(scoped.orders.get("O-MIXED")).rejects.toBeInstanceOf(ForbiddenError);
    expect((await scoped.orders.list()).map((order) => order.id)).not.toContain("O-MIXED");
  });

  it("still returns an order whose lines are all visible", async () => {
    const scoped = scopeDeps(seeded(), access(["X1"]));

    expect((await scoped.orders.get("O-STAT"))?.id).toBe("O-STAT");
  });

  it("shows an order with every line visible only when all departments are visible", async () => {
    const scoped = scopeDeps(seeded(), access(["X1", "X2"]));

    expect((await scoped.orders.get("O-MIXED"))?.id).toBe("O-MIXED");
  });

  it("does not show an empty-line order to a department-limited user", async () => {
    const scoped = scopeDeps(seeded(), access(["X1"]));

    await expect(scoped.orders.get("O-EMPTY")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("shows an empty-line order to a user with the store node", async () => {
    const scoped = scopeDeps(seeded(), access(["X"]));

    expect((await scoped.orders.get("O-EMPTY"))?.id).toBe("O-EMPTY");
  });

  it("does not show a store voucher to a department-limited user", async () => {
    const scoped = scopeDeps(seeded(), access(["X1"]));

    await expect(scoped.vouchers.get("V-STORE")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("shows a store voucher to a user with the store node", async () => {
    const scoped = scopeDeps(seeded(), access(["X"]));

    expect((await scoped.vouchers.get("V-STORE"))?.id).toBe("V-STORE");
  });

  it("does not show a voucher linked to an order with a hidden line", async () => {
    const scoped = scopeDeps(seeded(), access(["X1"]));

    await expect(scoped.vouchers.get("V-MIXED")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("shows a voucher linked to a fully visible order", async () => {
    const scoped = scopeDeps(seeded(), access(["X1"]));

    expect((await scoped.vouchers.get("V-STAT"))?.id).toBe("V-STAT");
  });
});

describe("order save and update for department-limited users", () => {
  it("refuses to save an order that includes a hidden line", async () => {
    const deps = seeded();
    const scoped = scopeDeps(deps, access(["X1"]));

    await expect(
      scoped.orders.save({
        id: "O-NEW-MIXED",
        storeId: "S-X",
        status: "提案",
        supplier: "supplier",
        createdAt: "2026-12-20",
        lines: [
          { productId: "P-STAT", quantity: 1, unitPrice: 100 },
          { productId: "P-BOOK", quantity: 1, unitPrice: 300 },
        ],
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(await deps.orders.get("O-NEW-MIXED")).toBeUndefined();
  });

  it("saves an order whose lines are all visible", async () => {
    const deps = seeded();
    const scoped = scopeDeps(deps, access(["X1"]));

    await scoped.orders.save({
      id: "O-NEW-STAT",
      storeId: "S-X",
      status: "提案",
      supplier: "supplier",
      createdAt: "2026-12-20",
      lines: [{ productId: "P-STAT", quantity: 1, unitPrice: 100 }],
    });
    expect((await deps.orders.get("O-NEW-STAT"))?.id).toBe("O-NEW-STAT");
  });

  it("refuses to update a partly visible order and keeps its stored lines", async () => {
    const deps = seeded();
    const scoped = scopeDeps(deps, access(["X1"]));
    const stored = await deps.orders.get("O-MIXED");

    await expect(
      scoped.orders.update({ ...stored!, lines: [{ productId: "P-STAT", quantity: 5, unitPrice: 100 }] }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect((await deps.orders.get("O-MIXED"))?.lines).toHaveLength(2);
  });

  it("refuses to update an order into one that includes a hidden line", async () => {
    const deps = seeded();
    const scoped = scopeDeps(deps, access(["X1"]));
    const stored = await deps.orders.get("O-STAT");

    await expect(
      scoped.orders.update({ ...stored!, lines: [{ productId: "P-BOOK", quantity: 1, unitPrice: 300 }] }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect((await deps.orders.get("O-STAT"))?.lines).toHaveLength(1);
    expect((await deps.orders.get("O-STAT"))?.lines[0]?.productId).toBe("P-STAT");
  });
});
