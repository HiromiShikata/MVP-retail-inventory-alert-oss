/** @vitest-environment node */
import { describe, expect, it, vi } from "vitest";
import { MemoryAuthDeps } from "../server/adapter/memory/auth";
import { MemoryDeps } from "../server/adapter/memory";
import { hashPassword } from "../server/domain/passwordHash";
import { loginUser } from "../server/usecases/auth";
import { parseCsvRecords, parseImportLines } from "../server/domain/salesImport";
import type { PermissionId } from "../server/domain/permissions";
import type { UserAdminDeps } from "../server/usecases/users";
import { handleRequest } from "./handler";

const request = (path: string, init?: RequestInit) =>
  new Request(`https://test.local${path}`, init);

const applyPurchaseLines = async (deps: MemoryDeps, csv: string) => {
  const parsed = parseImportLines("smaregi-purchase", parseCsvRecords(csv));
  for (const line of parsed.lines) {
    await deps.imports.applyImportLine({
      sourceKey: line.sourceKey,
      format: "smaregi-purchase",
      importedAt: "2026-12-20T00:00:00Z",
      storeId: line.storeCode,
      productId: line.productJan,
      date: line.date,
      kind: "purchase",
      quantity: line.quantity,
      orderedOn: line.orderedOn,
    });
  }
};
const context = async () => {
  const auth = new MemoryAuthDeps();
  await auth.users.upsert({
    id: "staff",
    displayName: "担当者",
    passwordHash: await hashPassword("secret"),
    disabled: false,
  });
  const api = vi.fn(
    async () =>
      new Response(JSON.stringify({ ok: true }), {
        headers: { "content-type": "application/json" },
      }),
  );
  const assets = { fetch: vi.fn(async () => new Response("asset")) };
  return { auth, api, assets, rateLimits: { disabledForLocalDevelopment: true }, now: () => new Date("2026-12-20T00:00:00.000Z") };
};

vi.mock("../server/domain/passwordHash", async () => (await import("../server/domain/passwordHash.testSupport")).fastPasswordHashModule);

describe("worker request handler", () => {
  it("requires a session for every API route and never calls the API handler when unauthenticated", async () => {
    const routes = [
      "/api/alerts",
      "/api/products",
      "/api/orders/O-1",
      "/api/vouchers",
    ];
    for (const path of routes) {
      const current = await context();
      const response = await handleRequest(request(path), current);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "ログインが必要です" });
      expect(current.api).not.toHaveBeenCalled();
    }
  });

  it("returns the standard unauthenticated response for tenant listing", async () => {
    const current = await context();
    const response = await handleRequest(request("/api/tenants"), current);

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "ログインが必要です" });
  });

  it.each([
    { roleId: "no-tenant-switching", permissions: [] as PermissionId[], status: 403, body: { error: "権限がありません" } },
    { roleId: "tenant-switching", permissions: ["tenant-switching"] as PermissionId[], status: 200, body: [{ id: "A", name: "Tenant A" }] },
  ])("keeps tenant listing behavior for a logged-in user with $roleId", async ({ roleId, permissions, status, body }) => {
    const current = await context();
    current.auth.addTenant({ id: "A", name: "Tenant A" });
    current.auth.addRole(roleId, roleId, permissions);
    await current.auth.users.upsert({ id: "staff", displayName: "担当者", passwordHash: await hashPassword("secret"), disabled: false, roleId });
    const login = await loginUser(current.auth, { userId: "staff", password: "secret" }, current.now());

    const response = await handleRequest(request("/api/tenants", { headers: { cookie: `session=${login!.sessionToken}` } }), current);

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(body);
  });

  it("serves non-API assets without authentication", async () => {
    const current = await context();
    const response = await handleRequest(request("/"), current);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("asset");
    expect(current.assets.fetch).toHaveBeenCalledTimes(1);
  });

  it("logs in with exact cookie attributes and exposes the current user", async () => {
    const current = await context();
    const login = await handleRequest(
      request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ userId: "staff", password: "secret" }),
        headers: { "content-type": "application/json" },
      }),
      current,
    );
    expect(login.status).toBe(200);
    expect(await login.json()).toEqual({
      userId: "staff",
      displayName: "担当者",
    });
    const cookie = login.headers.get("set-cookie")!;
    expect(cookie.split("; ").slice(1)).toEqual([
      "HttpOnly",
      "Secure",
      "SameSite=Lax",
      "Path=/",
      "Max-Age=604800",
    ]);
    const me = await handleRequest(
      request("/api/auth/me", { headers: { cookie: cookie.split(";")[0] } }),
      current,
    );
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({
      userId: "staff",
      displayName: "担当者",
      timePointEnabled: false,
      importPurchaseEnabled: false,
      demandForecastEnabled: false,
    });
  });

  it("disabled users cannot log in or reuse a session, and re-enabled users can log in", async () => {
    const current = await context();
    const first = await loginUser(current.auth, { userId: "staff", password: "secret" }, current.now());
    await current.auth.users.upsert({ id: "staff", displayName: "担当者", passwordHash: await hashPassword("secret"), disabled: true });
    expect((await handleRequest(request("/api/auth/me", { headers: { cookie: `session=${first!.sessionToken}` } }), current)).status).toBe(401);
    expect((await handleRequest(request("/api/auth/login", { method: "POST", body: JSON.stringify({ userId: "staff", password: "secret" }), headers: { "content-type": "application/json" } }), current)).status).toBe(401);
    await current.auth.users.upsert({ id: "staff", displayName: "担当者", passwordHash: await hashPassword("secret"), disabled: false });
    expect((await handleRequest(request("/api/auth/login", { method: "POST", body: JSON.stringify({ userId: "staff", password: "secret" }), headers: { "content-type": "application/json" } }), current)).status).toBe(200);
  });

  it("rejects malformed and incorrect login credentials", async () => {
    const cases = [
      { body: "not-json", status: 400 },
      { body: JSON.stringify({ userId: "staff" }), status: 400 },
      {
        body: JSON.stringify({ userId: "staff", password: "wrong" }),
        status: 401,
      },
    ];
    for (const testCase of cases) {
      const current = await context();
      const response = await handleRequest(
        request("/api/auth/login", {
          method: "POST",
          body: testCase.body,
          headers: { "content-type": "application/json" },
        }),
        current,
      );
      expect(response.status).toBe(testCase.status);
      expect(response.headers.has("set-cookie")).toBe(false);
    }
  });

  it("serves an authenticated API request and clears the cookie on logout", async () => {
    const current = await context();
    const login = await loginUser(
      current.auth,
      { userId: "staff", password: "secret" },
      current.now(),
    );
    const cookie = `session=${login!.sessionToken}`;
    const apiResponse = await handleRequest(
      request("/api/alerts", { headers: { cookie } }),
      current,
    );
    expect(apiResponse.status).toBe(200);
    expect(current.api).toHaveBeenCalledTimes(1);
    const logout = await handleRequest(
      request("/api/auth/logout", { method: "POST", headers: { cookie } }),
      current,
    );
    expect(logout.status).toBe(200);
    expect(await logout.json()).toEqual({});
    expect(logout.headers.get("set-cookie")).toBe(
      "session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0",
    );
    expect(
      (
        await handleRequest(
          request("/api/alerts", { headers: { cookie } }),
          current,
        )
      ).status,
    ).toBe(401);
  });
});

describe("overview route", () => {
  const setup = async (
    options: {
      includeSingleUser?: boolean;
      units?: Array<{
        id: string;
        name: string;
        tenantId: string;
        parentId: string | null;
        kind: string;
      }>;
      affiliatedNodeIds?: string[];
    } = {},
  ) => {
    const { includeSingleUser = false, affiliatedNodeIds = ["X"] } = options;
    const auth = new MemoryAuthDeps();
    auth.addTenant({ id: "A", name: "A" });
    auth.addRole("field-staff", "Field staff", []);
    auth.addRole("no-read", "No read", []);
    const units = options.units ?? [
      {
        id: "R",
        name: "R",
        tenantId: "A",
        parentId: null,
        kind: "arbitrary" as const,
      },
      {
        id: "X",
        name: "X",
        tenantId: "A",
        parentId: "R",
        kind: "arbitrary" as const,
      },
      {
        id: "X1",
        name: "X1",
        tenantId: "A",
        parentId: "X",
        kind: "arbitrary" as const,
      },
      {
        id: "Y",
        name: "Y",
        tenantId: "A",
        parentId: "R",
        kind: "arbitrary" as const,
      },
      {
        id: "Y1",
        name: "Y1",
        tenantId: "A",
        parentId: "Y",
        kind: "arbitrary" as const,
      },
    ];
    for (const unit of units) auth.addOrgUnit(unit);
    const passwordHash = await hashPassword("secret");
    await auth.users.upsert({
      id: "x-user",
      displayName: "X user",
      passwordHash,
      disabled: false,
      roleId: "field-staff",
      tenantId: "A",
    });
    await auth.users.upsert({
      id: "no-read-user",
      displayName: "No read user",
      passwordHash,
      disabled: false,
      roleId: "no-read",
      tenantId: "A",
    });
    for (const nodeId of affiliatedNodeIds) auth.affiliate("x-user", nodeId);
    auth.affiliate("no-read-user", "X");
    if (includeSingleUser) {
      await auth.users.upsert({
        id: "single-user",
        displayName: "Single user",
        passwordHash,
        disabled: false,
        roleId: "field-staff",
        tenantId: "A",
      });
      auth.affiliate("single-user", "X1");
    }
    auth.setPlacement("A", {
      storeNodeIds: new Map([
        ["S-X", "X"],
        ["S-Y", "Y"],
      ]),
      departmentNodeIds: new Map([
        ["S-X", new Map([["stationery", "X1"]])],
        ["S-Y", new Map([["stationery", "Y1"]])],
      ]),
    });
    const deps = new MemoryDeps("A");
    deps.storesData.push(
      { id: "S-X", name: "S-X", departments: ["stationery"] },
      { id: "S-Y", name: "S-Y", departments: ["stationery"] },
    );
    deps.productsData.push(
      {
        id: "P-X",
        name: "P-X",
        code: "P-X",
        jan: "P-X",
        department: "stationery",
        condition: "new",
        price: 100,
        leadTimeDays: 1,
        safetyStock: 1,
        targetStock: 1,
      },
      {
        id: "P-Y",
        name: "P-Y",
        code: "P-Y",
        jan: "P-Y",
        department: "stationery",
        condition: "new",
        price: 100,
        leadTimeDays: 1,
        safetyStock: 1,
        targetStock: 1,
      },
    );
    deps.stocks.push(
      {
        storeId: "S-X",
        productId: "P-X",
        onHand: 0,
        inTransit: 0,
        onOrder: 0,
        asOf: "2026-12-20",
      },
      {
        storeId: "S-Y",
        productId: "P-Y",
        onHand: 0,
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
        id: "A-Y1",
        kind: "shortage-risk",
        productId: "P-Y",
        storeId: "S-Y",
        status: "未対応",
        createdAt: "2026-12-20",
      },
    );
    deps.ordersData.push({
      id: "O-X",
      storeId: "S-X",
      status: "提案",
      supplier: "仕入先",
      createdAt: "2026-12-20",
      lines: [{ productId: "P-X", quantity: 1, unitPrice: 100 }],
    });
    return {
      auth,
      deps,
      rateLimits: { disabledForLocalDevelopment: true },
      assets: { fetch: vi.fn(async () => new Response("asset")) },
      now: () => new Date("2026-12-20T00:00:00.000Z"),
    };
  };

  const loginCookie = async (
    current: Awaited<ReturnType<typeof setup>>,
    userId: string,
  ) => {
    const login = await handleRequest(
      request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ userId, password: "secret" }),
        headers: { "content-type": "application/json" },
      }),
      current,
    );
    expect(login.status).toBe(200);
    return login.headers.get("set-cookie")!.split(";")[0];
  };

  it("serves the overview to a caller with no bundle permission, with only that caller's in-scope nodes", async () => {
    const current = await setup();
    const cookie = await loginCookie(current, "x-user");
    const response = await handleRequest(
      request("/api/overview", { headers: { cookie } }),
      { ...current, depsForTenant: () => current.deps },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      qualifies: true,
      nodes: [
        {
          id: "X",
          name: "X",
          kind: "arbitrary",
          parentId: null,
          unhandledAlertCount: 1,
          lowStockCount: 1,
        },
        {
          id: "X1",
          name: "X1",
          kind: "arbitrary",
          parentId: "X",
          unhandledAlertCount: 1,
          lowStockCount: 1,
        },
      ],
    });
  });

  it("allows read recomputation for a signed-in role with no bundle and denies protected writes", async () => {
    const current = await setup();
    const cookie = await loginCookie(current, "no-read-user");
    const headers = { cookie, "content-type": "application/json" };
    for (const path of ["/api/alerts", "/api/products", "/api/stores", "/api/orders", "/api/vouchers"]) {
      expect((await handleRequest(request(path, { headers }), { ...current, depsForTenant: () => current.deps })).status).toBe(200);
    }
    const writes: Array<[string, string, unknown]> = [
      ["PATCH", "/api/products/P-X/price", { price: 100 }],
      ["POST", "/api/imports", { kind: "products", csv: "", mapping: {} }],
      ["POST", "/api/orders/O-X/transition", { to: "発注済み" }],
      ["POST", "/api/vouchers", { storeId: "S-X", supplier: "仕入先", type: "請求書", date: "2026-12-20", total: 100, lines: [{ name: "商品", quantity: 1, unitPrice: 100 }] }],
    ];
    for (const [method, path, body] of writes) {
      const response = await handleRequest(request(path, { method, headers, body: JSON.stringify(body) }), { ...current, depsForTenant: () => current.deps });
      expect(response.status, `${method} ${path}`).toBe(403);
      expect(await response.json()).toEqual({ error: "権限がありません" });
    }
  });

  it("serves the overview with a Japanese response for a caller without a permission bundle", async () => {
    const current = await setup();
    const cookie = await loginCookie(current, "no-read-user");
    const response = await handleRequest(
      request("/api/overview", { headers: { cookie } }),
      { ...current, depsForTenant: () => current.deps },
    );

    expect(response.status).toBe(200);
    expect((await response.json()).qualifies).toBe(true);
  });

  it("case 14: answers 403 for an out-of-scope product in the same tenant and 404 for another tenant's product id", async () => {
    const current = await setup();
    current.auth.addRole("scoped-writer", "Scoped writer", [

      "data-import",
      "price-change",
    ]);
    await current.auth.users.upsert({
      id: "x-writer",
      displayName: "X writer",
      passwordHash: await hashPassword("secret"),
      disabled: false,
      roleId: "scoped-writer",
      tenantId: "A",
    });
    current.auth.affiliate("x-writer", "X");
    const cookie = await loginCookie(current, "x-writer");
    const tenantBDeps = new MemoryDeps("B");
    tenantBDeps.productsData.push({
      id: "P-B",
      name: "P-B",
      code: "P-B",
      jan: "P-B",
      department: "stationery",
      condition: "new",
      price: 100,
      leadTimeDays: 1,
      safetyStock: 1,
      targetStock: 1,
    });
    const context = {
      ...current,
      depsForTenant: (tenantId: string) =>
        tenantId === "B" ? tenantBDeps : current.deps,
    };
    const priceUpdate = (productId: string) =>
      handleRequest(
        request(`/api/products/${productId}/price`, {
          method: "PATCH",
          body: JSON.stringify({ price: 200 }),
          headers: { "content-type": "application/json", cookie },
        }),
        context,
      );

    const outOfScopeRead = await handleRequest(
      request("/api/products/P-Y", { headers: { cookie } }),
      context,
    );
    expect(outOfScopeRead.status).toBe(403);
    expect(await outOfScopeRead.json()).toEqual({ error: "権限がありません" });
    expect((await priceUpdate("P-Y")).status).toBe(403);

    const otherTenantRead = await handleRequest(
      request("/api/products/P-B", { headers: { cookie } }),
      context,
    );
    expect(otherTenantRead.status).toBe(404);
    expect((await priceUpdate("P-B")).status).toBe(404);

    expect(
      current.deps.productsData.find((product) => product.id === "P-Y")?.price,
    ).toBe(100);
    expect(
      tenantBDeps.productsData.find((product) => product.id === "P-B")?.price,
    ).toBe(100);
  });

  it("reports qualifies false when the caller's scope is a single data node", async () => {
    const current = await setup({ includeSingleUser: true });
    const cookie = await loginCookie(current, "single-user");
    const response = await handleRequest(
      request("/api/overview", { headers: { cookie } }),
      { ...current, depsForTenant: () => current.deps },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      qualifies: false,
      nodes: [
        {
          id: "X1",
          name: "X1",
          kind: "arbitrary",
          parentId: null,
          unhandledAlertCount: 1,
          lowStockCount: 1,
        },
      ],
    });
  });

  it.each([
    {
      name: "one affiliated 店舗 node with no descendants",
      affiliatedNodeIds: ["store"],
      units: [
        {
          id: "store",
          name: "Store",
          tenantId: "A",
          parentId: null,
          kind: "店舗",
        },
      ],
      expectedQualifies: false,
    },
    {
      name: "one affiliated 店舗 node with one 部署 child",
      affiliatedNodeIds: ["store"],
      units: [
        {
          id: "store",
          name: "Store",
          tenantId: "A",
          parentId: null,
          kind: "店舗",
        },
        {
          id: "department",
          name: "Department",
          tenantId: "A",
          parentId: "store",
          kind: "部署",
        },
      ],
      expectedQualifies: true,
    },
    {
      name: "two affiliated 店舗 nodes with no data",
      affiliatedNodeIds: ["store-a", "store-b"],
      units: [
        {
          id: "store-a",
          name: "Store A",
          tenantId: "A",
          parentId: null,
          kind: "店舗",
        },
        {
          id: "store-b",
          name: "Store B",
          tenantId: "A",
          parentId: null,
          kind: "店舗",
        },
      ],
      expectedQualifies: true,
    },
    {
      name: "one affiliated 部署 node with no descendants",
      affiliatedNodeIds: ["department"],
      units: [
        {
          id: "department",
          name: "Department",
          tenantId: "A",
          parentId: null,
          kind: "部署",
        },
      ],
      expectedQualifies: false,
    },
    {
      name: "one affiliated 会社 node with two 店舗 children",
      affiliatedNodeIds: ["company"],
      units: [
        {
          id: "company",
          name: "Company",
          tenantId: "A",
          parentId: null,
          kind: "会社",
        },
        {
          id: "store-a",
          name: "Store A",
          tenantId: "A",
          parentId: "company",
          kind: "店舗",
        },
        {
          id: "store-b",
          name: "Store B",
          tenantId: "A",
          parentId: "company",
          kind: "店舗",
        },
      ],
      expectedQualifies: true,
    },
  ])("$name", async ({ affiliatedNodeIds, units, expectedQualifies }) => {
    const current = await setup({ affiliatedNodeIds, units });
    const cookie = await loginCookie(current, "x-user");
    const response = await handleRequest(
      request("/api/overview", { headers: { cookie } }),
      { ...current, depsForTenant: () => current.deps },
    );

    expect(response.status).toBe(200);
    expect((await response.json()).qualifies).toBe(expectedQualifies);
  });

  it("rebuilds purchase costs for every tenant product when the first reader is scoped", async () => {
    const current = await setup();
    const purchaseCsv =
      "入荷ID,入荷日,仕入先,入荷店舗,店舗コード,商品コード,商品名,部門名,数量,原価合計(税抜)\n1,2026-12-19,V,S-X,S,P-X,P-X,stationery,2,600\n2,2026-12-19,V,S-Y,S,P-Y,P-Y,stationery,2,800";
    current.deps.importCsvData.push({ kind: "smaregi-purchase", csv: purchaseCsv });
    await applyPurchaseLines(current.deps, purchaseCsv);
    const cookie = await loginCookie(current, "x-user");
    const response = await handleRequest(
      request("/api/products", { headers: { cookie } }),
      { ...current, depsForTenant: () => current.deps },
    );

    expect(response.status).toBe(200);
    const costs = (await current.deps.purchaseCosts.list())
      .map((cost) => [cost.productId, cost.unitCost])
      .sort();
    expect(costs).toEqual([
      ["P-X", 300],
      ["P-Y", 400],
    ]);
  });

  it("rebuilds purchase costs before the alert summary counts products without cost", async () => {
    const current = await setup();
    const purchaseCsv =
      "入荷ID,入荷日,仕入先,入荷店舗,店舗コード,商品コード,商品名,部門名,数量,原価合計(税抜)\n1,2026-12-19,V,S-X,S,P-X,P-X,stationery,2,600\n2,2026-12-19,V,S-Y,S,P-Y,P-Y,stationery,2,800";
    current.deps.importCsvData.push({ kind: "smaregi-purchase", csv: purchaseCsv });
    await applyPurchaseLines(current.deps, purchaseCsv);
    const cookie = await loginCookie(current, "x-user");
    const response = await handleRequest(
      request("/api/alerts/summary", { headers: { cookie } }),
      { ...current, depsForTenant: () => current.deps },
    );

    expect(response.status).toBe(200);
    const costs = (await current.deps.purchaseCosts.list())
      .map((cost) => [cost.productId, cost.unitCost])
      .sort();
    expect(costs).toEqual([
      ["P-X", 300],
      ["P-Y", 400],
    ]);
  });
});

describe("users route", () => {
  const setup = async (userManagementPermission?: "user-management") => {
    const auth = new MemoryAuthDeps();
    auth.addTenant({ id: "A", name: "A" });
    auth.addRole(
      "no-invite",
      "No invite",
      userManagementPermission
        ? [ userManagementPermission]
        : [],
    );
    auth.addOrgUnit({
      id: "R",
      name: "R",
      tenantId: "A",
      parentId: null,
      kind: "arbitrary",
    });
    await auth.users.upsert({
      id: "user-admin-test",
      displayName: "User admin test",
      passwordHash: await hashPassword("secret"),
      disabled: false,
      roleId: "no-invite",
      tenantId: "A",
    });
    auth.affiliate("user-admin-test", "R");
    const userAdmin: UserAdminDeps = {
      users: {
        list: async () => [
          {
            id: "user-admin-test",
            displayName: "User admin test",
            tenantId: "A",
            roleId: "no-invite",
            orgUnitIds: ["R"],
            disabled: false,
            passwordHash: "secret-hash",
          },
        ],
        get: async () => undefined,
        save: async () => undefined,
        delete: async () => undefined,
      },
      rolePermissions: async () => [],
      hashPassword,
    };
    (auth as MemoryAuthDeps & { userAdmin: UserAdminDeps }).userAdmin =
      userAdmin;
    return {
      auth,
      rateLimits: { disabledForLocalDevelopment: true },
      assets: { fetch: vi.fn(async () => new Response("asset")) },
      now: () => new Date("2026-12-20T00:00:00.000Z"),
    };
  };

  const sessionCookie = async (current: Awaited<ReturnType<typeof setup>>) => {
    const login = await loginUser(
      current.auth,
      { userId: "user-admin-test", password: "secret" },
      current.now(),
    );
    return `session=${login!.sessionToken}`;
  };

  it("forbids inviting a user without user-management", async () => {
    const current = await setup();
    const response = await handleRequest(
      request("/api/users", {
        method: "POST",
        headers: {
          cookie: await sessionCookie(current),
          "content-type": "application/json",
        },
        body: JSON.stringify({
          id: "new-user",
          displayName: "New user",
          initialPassword: "secret",
          roleId: "no-invite",
          orgUnitIds: ["R"],
        }),
      }),
      current,
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "権限がありません" });
  });

  it("lists users without exposing password hashes", async () => {
    const current = await setup("user-management");
    const response = await handleRequest(
      request("/api/users", {
        headers: { cookie: await sessionCookie(current) },
      }),
      current,
    );
    expect(response.status).toBe(200);
    const users = (await response.json()) as Array<Record<string, unknown>>;
    expect(users).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "user-admin-test" }),
      ]),
    );
    expect(users.every((user) => !Object.hasOwn(user, "passwordHash"))).toBe(
      true,
    );
  });

  it("lists users is forbidden without a user-management permission", async () => {
    const current = await setup();
    const response = await handleRequest(
      request("/api/users", {
        headers: { cookie: await sessionCookie(current) },
      }),
      current,
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "権限がありません" });
  });
});
