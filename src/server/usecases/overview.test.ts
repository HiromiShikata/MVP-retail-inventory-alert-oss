import { describe, expect, it } from "vitest";
import { MemoryAuthDeps } from "../adapter/memory/auth";
import { MemoryDeps } from "../adapter/memory";
import { scopeDeps } from "../adapter/http/scopedDeps";
import type { OrgUnit } from "../domain/orgTree";
import type { Placement } from "../domain/placement";
import { resolveAccessContext } from "./accessContext";
import { overviewForAccess } from "./overview";

const placement: Placement = {
  storeNodeIds: new Map([
    ["S-X", "X"],
    ["S-Y", "Y"],
  ]),
  departmentNodeIds: new Map([
    ["S-X", new Map([["stationery", "X1"]])],
    ["S-Y", new Map([["stationery", "Y1"]])],
  ]),
};

const units: OrgUnit[] = [
  { id: "R", tenantId: "A", parentId: null, name: "R", kind: "会社" },
  {
    id: "X",
    tenantId: "A",
    parentId: "R",
    name: "サンプル店舗F",
    kind: "店舗",
  },
  { id: "X1", tenantId: "A", parentId: "X", name: "book", kind: "部署" },
  { id: "Y", tenantId: "A", parentId: "R", name: "Y", kind: "店舗" },
  { id: "Y1", tenantId: "A", parentId: "Y", name: "Y1", kind: "部署" },
  { id: "S", tenantId: "B", parentId: null, name: "S", kind: "会社" },
  { id: "S1", tenantId: "B", parentId: "S", name: "S1", kind: "部署" },
];

const product = (id: string) => ({
  id,
  name: id,
  code: id,
  jan: id,
  department: "stationery",
  condition: "new",
  price: 100,
  leadTimeDays: 1,
  safetyStock: 1,
  targetStock: 1,
});

const createFixture = async (includeTenantB = false) => {
  const auth = new MemoryAuthDeps();
  await auth.addRole("field-staff", "Field staff", []);
  await auth.users.upsert({
    id: "x-user",
    displayName: "X user",
    passwordHash: "hash",
    disabled: false,
    roleId: "field-staff",
    tenantId: "A",
  });
  for (const unit of units) await auth.addOrgUnit(unit);
  await auth.affiliate("x-user", "X");
  await auth.setPlacement("A", placement);
  await auth.setPlacement("B", {
    storeNodeIds: new Map([["S-B", "S"]]),
    departmentNodeIds: new Map([["S-B", new Map([["stationery", "S1"]])]]),
  });

  const deps = new MemoryDeps("A");
  deps.storesData.push(
    { id: "S-X", name: "X store", departments: ["stationery"] },
    { id: "S-Y", name: "Y store", departments: ["stationery"] },
  );
  deps.productsData.push(product("P-X"), product("P-Y"));
  deps.stocks.push(
    {
      storeId: "S-X",
      productId: "P-X",
      onHand: 1,
      inTransit: 0,
      onOrder: 0,
      asOf: "2026-12-20",
    },
    {
      storeId: "S-Y",
      productId: "P-Y",
      onHand: 1,
      inTransit: 0,
      onOrder: 0,
      asOf: "2026-12-20",
    },
  );
  deps.alertsData.push(
    {
      id: "A-X1",
      kind: "shortage-risk",
      productId: "P-X",
      storeId: "S-X",
      status: "未対応",
      createdAt: "2026-12-20",
    },
    {
      id: "A-X2",
      kind: "stagnation",
      productId: "P-X",
      storeId: "S-X",
      status: "対応済み",
      createdAt: "2026-12-20",
    },
    {
      id: "A-Y1",
      kind: "shortage-risk",
      productId: "P-Y",
      storeId: "S-Y",
      status: "未対応",
      createdAt: "2026-12-20",
    },
  );
  if (includeTenantB) {
    deps.storesData.push({
      id: "S-B",
      name: "S store",
      departments: ["stationery"],
    });
    deps.productsData.push(product("P-B"));
    deps.stocks.push({
      storeId: "S-B",
      productId: "P-B",
      onHand: 1,
      inTransit: 0,
      onOrder: 0,
      asOf: "2026-12-20",
    });
    deps.alertsData.push({
      id: "A-B",
      kind: "shortage-risk",
      productId: "P-B",
      storeId: "S-B",
      status: "未対応",
      createdAt: "2026-12-20",
    });
  }

  const access = await resolveAccessContext(auth, "x-user", null);
  return { auth, deps, access, allUnits: await auth.orgUnits!.listAll() };
};

const createTreeAggregationFixture = async (affiliatedNodeId: string) => {
  const treeUnits: OrgUnit[] = [
    {
      id: "company",
      tenantId: "A",
      parentId: null,
      name: "Company",
      kind: "会社",
    },
    {
      id: "store-1",
      tenantId: "A",
      parentId: "company",
      name: "Store 1",
      kind: "店舗",
    },
    {
      id: "department-a",
      tenantId: "A",
      parentId: "store-1",
      name: "Department A",
      kind: "部署",
    },
    {
      id: "department-b",
      tenantId: "A",
      parentId: "store-1",
      name: "Department B",
      kind: "部署",
    },
    {
      id: "store-2",
      tenantId: "A",
      parentId: "company",
      name: "Store 2",
      kind: "店舗",
    },
    {
      id: "department-c",
      tenantId: "A",
      parentId: "store-2",
      name: "Department C",
      kind: "部署",
    },
  ];
  const auth = new MemoryAuthDeps();
  await auth.addRole("overview-reader", "Overview reader", []);
  await auth.users.upsert({
    id: "tree-user",
    displayName: "Tree user",
    passwordHash: "hash",
    disabled: false,
    roleId: "overview-reader",
    tenantId: "A",
  });
  for (const unit of treeUnits) await auth.addOrgUnit(unit);
  await auth.affiliate("tree-user", affiliatedNodeId);
  await auth.setPlacement("A", {
    storeNodeIds: new Map([
      ["store-data-1", "store-1"],
      ["store-data-2", "store-2"],
    ]),
    departmentNodeIds: new Map([
      [
        "store-data-1",
        new Map([
          ["department-a", "department-a"],
          ["department-b", "department-b"],
        ]),
      ],
      ["store-data-2", new Map([["department-c", "department-c"]])],
    ]),
  });

  const deps = new MemoryDeps("A");
  deps.storesData.push(
    {
      id: "store-data-1",
      name: "Store 1",
      departments: ["department-a", "department-b"],
    },
    { id: "store-data-2", name: "Store 2", departments: ["department-c"] },
  );
  deps.productsData.push(
    { ...product("product-a"), department: "department-a" },
    { ...product("product-b"), department: "department-b" },
    { ...product("product-c"), department: "department-c" },
  );
  deps.stocks.push(
    {
      storeId: "store-data-1",
      productId: "product-a",
      onHand: 1,
      inTransit: 0,
      onOrder: 0,
      asOf: "2026-12-20",
    },
    {
      storeId: "store-data-1",
      productId: "product-b",
      onHand: 1,
      inTransit: 0,
      onOrder: 0,
      asOf: "2026-12-20",
    },
    {
      storeId: "store-data-2",
      productId: "product-c",
      onHand: 1,
      inTransit: 0,
      onOrder: 0,
      asOf: "2026-12-20",
    },
  );
  deps.alertsData.push(
    {
      id: "alert-a",
      kind: "shortage-risk",
      productId: "product-a",
      storeId: "store-data-1",
      status: "未対応",
      createdAt: "2026-12-20",
    },
    {
      id: "alert-b",
      kind: "shortage-risk",
      productId: "product-b",
      storeId: "store-data-1",
      status: "未対応",
      createdAt: "2026-12-20",
    },
    {
      id: "alert-c",
      kind: "shortage-risk",
      productId: "product-c",
      storeId: "store-data-2",
      status: "未対応",
      createdAt: "2026-12-20",
    },
  );

  const access = await resolveAccessContext(auth, "tree-user", null);
  return { auth, deps, access, allUnits: treeUnits };
};

const node = (
  id: string,
  parentId: string | null,
  unhandledAlertCount: number,
  lowStockCount: number,
) => {
  const unit = units.find((value) => value.id === id)!;
  return {
    id: unit.id,
    name: unit.name,
    kind: unit.kind,
    parentId,
    unhandledAlertCount,
    lowStockCount,
  };
};

describe("overview aggregate", () => {
  it("aggregates counts for every tree level in a company scope", async () => {
    const fixture = await createTreeAggregationFixture("company");
    const result = await overviewForAccess(
      scopeDeps(fixture.deps, fixture.access),
      fixture.access,
      fixture.allUnits,
    );

    expect(result.nodes).toEqual([
      {
        id: "company",
        name: "Company",
        kind: "会社",
        parentId: null,
        unhandledAlertCount: 3,
        lowStockCount: 3,
      },
      {
        id: "department-a",
        name: "Department A",
        kind: "部署",
        parentId: "store-1",
        unhandledAlertCount: 1,
        lowStockCount: 1,
      },
      {
        id: "department-b",
        name: "Department B",
        kind: "部署",
        parentId: "store-1",
        unhandledAlertCount: 1,
        lowStockCount: 1,
      },
      {
        id: "department-c",
        name: "Department C",
        kind: "部署",
        parentId: "store-2",
        unhandledAlertCount: 1,
        lowStockCount: 1,
      },
      {
        id: "store-1",
        name: "Store 1",
        kind: "店舗",
        parentId: "company",
        unhandledAlertCount: 2,
        lowStockCount: 2,
      },
      {
        id: "store-2",
        name: "Store 2",
        kind: "店舗",
        parentId: "company",
        unhandledAlertCount: 1,
        lowStockCount: 1,
      },
    ]);
  });

  it("aggregates counts for every tree level in a store scope without unrelated nodes", async () => {
    const fixture = await createTreeAggregationFixture("store-1");
    const result = await overviewForAccess(
      scopeDeps(fixture.deps, fixture.access),
      fixture.access,
      fixture.allUnits,
    );

    expect(result.nodes).toEqual([
      {
        id: "department-a",
        name: "Department A",
        kind: "部署",
        parentId: "store-1",
        unhandledAlertCount: 1,
        lowStockCount: 1,
      },
      {
        id: "department-b",
        name: "Department B",
        kind: "部署",
        parentId: "store-1",
        unhandledAlertCount: 1,
        lowStockCount: 1,
      },
      {
        id: "store-1",
        name: "Store 1",
        kind: "店舗",
        parentId: null,
        unhandledAlertCount: 2,
        lowStockCount: 2,
      },
    ]);
  });

  it("returns each overview node with the org unit kind", async () => {
    const fixture = await createFixture();
    await fixture.auth.affiliate("x-user", "R");
    const access = await resolveAccessContext(fixture.auth, "x-user", null);
    const result = await overviewForAccess(
      scopeDeps(fixture.deps, access),
      access,
      fixture.allUnits,
    );

    expect(
      result.nodes.map(({ id, name, kind }) => ({ id, name, kind })),
    ).toEqual([
      { id: "R", name: "R", kind: "会社" },
      { id: "X", name: "サンプル店舗F", kind: "店舗" },
      { id: "X1", name: "book", kind: "部署" },
      { id: "Y", name: "Y", kind: "店舗" },
      { id: "Y1", name: "Y1", kind: "部署" },
    ]);
  });

  it("case 15: 俯瞰の集計は、範囲の中のデータだけを数える", async () => {
    const fixture = await createFixture();
    const result = await overviewForAccess(
      scopeDeps(fixture.deps, fixture.access),
      fixture.access,
      fixture.allUnits,
    );

    expect(result).toEqual({
      qualifies: true,
      nodes: [node("X", null, 1, 1), node("X1", "X", 1, 1)],
    });
  });

  it("out-of-scope node never appears", async () => {
    const fixture = await createFixture();
    const result = await overviewForAccess(
      scopeDeps(fixture.deps, fixture.access),
      fixture.access,
      fixture.allUnits,
    );

    expect(
      result.nodes.some((value) => ["Y", "Y1", "R"].includes(value.id)),
    ).toBe(false);
    expect(
      result.nodes.reduce((sum, value) => sum + value.unhandledAlertCount, 0),
    ).toBe(2);
    expect(
      result.nodes.reduce((sum, value) => sum + value.lowStockCount, 0),
    ).toBe(2);
  });

  it("another tenant's data is never counted", async () => {
    const withoutTenantB = await createFixture();
    const baseline = await overviewForAccess(
      scopeDeps(withoutTenantB.deps, withoutTenantB.access),
      withoutTenantB.access,
      withoutTenantB.allUnits,
    );
    const withTenantB = await createFixture(true);
    const result = await overviewForAccess(
      scopeDeps(withTenantB.deps, withTenantB.access),
      withTenantB.access,
      withTenantB.allUnits,
    );

    expect(result).toEqual(baseline);
    expect(result.nodes.some((value) => ["S", "S1"].includes(value.id))).toBe(
      false,
    );
  });

  it("qualifies is false for a single-node scope", async () => {
    const fixture = await createFixture();
    await fixture.auth.affiliate("single-node-user", "X1");
    await fixture.auth.users.upsert({
      id: "single-node-user",
      displayName: "Single node user",
      passwordHash: "hash",
      disabled: false,
      roleId: "field-staff",
      tenantId: "A",
    });
    const access = await resolveAccessContext(
      fixture.auth,
      "single-node-user",
      null,
    );
    const result = await overviewForAccess(
      scopeDeps(fixture.deps, access),
      access,
      fixture.allUnits,
    );

    expect(result).toEqual({
      qualifies: false,
      nodes: [node("X1", null, 1, 1)],
    });
  });

  it.each([
    {
      name: "one affiliated 店舗 node with no descendants",
      affiliatedNodeId: "store",
      units: [
        {
          id: "store",
          tenantId: "A",
          parentId: null,
          name: "Store",
          kind: "店舗",
        },
      ],
      expectedQualifies: false,
    },
    {
      name: "one affiliated 店舗 node with one 部署 child",
      affiliatedNodeId: "store",
      units: [
        {
          id: "store",
          tenantId: "A",
          parentId: null,
          name: "Store",
          kind: "店舗",
        },
        {
          id: "department",
          tenantId: "A",
          parentId: "store",
          name: "Department",
          kind: "部署",
        },
      ],
      expectedQualifies: true,
    },
    {
      name: "two affiliated 店舗 nodes with no data",
      affiliatedNodeId: ["store-a", "store-b"],
      units: [
        {
          id: "store-a",
          tenantId: "A",
          parentId: null,
          name: "Store A",
          kind: "店舗",
        },
        {
          id: "store-b",
          tenantId: "A",
          parentId: null,
          name: "Store B",
          kind: "店舗",
        },
      ],
      expectedQualifies: true,
    },
    {
      name: "one affiliated 部署 node with no descendants",
      affiliatedNodeId: "department",
      units: [
        {
          id: "department",
          tenantId: "A",
          parentId: null,
          name: "Department",
          kind: "部署",
        },
      ],
      expectedQualifies: false,
    },
    {
      name: "one affiliated 会社 node with two 店舗 children",
      affiliatedNodeId: "company",
      units: [
        {
          id: "company",
          tenantId: "A",
          parentId: null,
          name: "Company",
          kind: "会社",
        },
        {
          id: "store-a",
          tenantId: "A",
          parentId: "company",
          name: "Store A",
          kind: "店舗",
        },
        {
          id: "store-b",
          tenantId: "A",
          parentId: "company",
          name: "Store B",
          kind: "店舗",
        },
      ],
      expectedQualifies: true,
    },
  ])("$name", async ({ affiliatedNodeId, units, expectedQualifies }) => {
    const auth = new MemoryAuthDeps();
    await auth.addRole("overview-reader", "Overview reader", []);
    await auth.users.upsert({
      id: "overview-reader-user",
      displayName: "Overview reader user",
      passwordHash: "hash",
      disabled: false,
      roleId: "overview-reader",
      tenantId: "A",
    });
    for (const unit of units) await auth.addOrgUnit(unit);
    for (const nodeId of Array.isArray(affiliatedNodeId)
      ? affiliatedNodeId
      : [affiliatedNodeId]) {
      await auth.affiliate("overview-reader-user", nodeId);
    }
    await auth.setPlacement("A", {
      storeNodeIds: new Map(),
      departmentNodeIds: new Map(),
    });

    const access = await resolveAccessContext(
      auth,
      "overview-reader-user",
      null,
    );
    const result = await overviewForAccess(
      scopeDeps(new MemoryDeps("A"), access),
      access,
      units,
    );

    expect(result.qualifies).toBe(expectedQualifies);
  });

  it("allows a caller without a permission bundle to read the overview", async () => {
    const fixture = await createFixture();
    await fixture.auth.addRole("no-read", "No read", []);
    await fixture.auth.users.upsert({
      id: "no-read-user",
      displayName: "No read user",
      passwordHash: "hash",
      disabled: false,
      roleId: "no-read",
      tenantId: "A",
    });
    await fixture.auth.affiliate("no-read-user", "X");
    const access = await resolveAccessContext(
      fixture.auth,
      "no-read-user",
      null,
    );

    const result = await overviewForAccess(
      scopeDeps(fixture.deps, access),
      access,
      fixture.allUnits,
    );
    expect(result.qualifies).toBe(true);
  });
});
