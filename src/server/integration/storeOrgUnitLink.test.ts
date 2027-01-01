import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import migration1 from "../../../migrations/0001_init.sql?raw";
import migration2 from "../../../migrations/0002_seed.sql?raw";
import migration3 from "../../../migrations/0003_thresholds.sql?raw";
import migration4 from "../../../migrations/0004_voucher_store.sql?raw";
import migration5 from "../../../migrations/0005_market_price.sql?raw";
import migration6 from "../../../migrations/0006_return_deadline.sql?raw";
import migration7 from "../../../migrations/0007_auth.sql?raw";
import migration8 from "../../../migrations/0008_tenancy_roles_org.sql?raw";
import migration9 from "../../../migrations/0009_org_unit_settings.sql?raw";
import migration12 from "../../../migrations/0012_sales_daily_weekday_spread.sql?raw";
import migration13 from "../../../migrations/0013_net_trend.sql?raw";
import migration14 from "../../../migrations/0014_sales_product_year_aggregate.sql?raw";
import migration15 from "../../../migrations/0015_sales_read_model.sql?raw";
import migration26 from "../../../migrations/0026_audit_log_actor.sql?raw";
import migration32 from "../../../migrations/0032_sales_product_year_weeks.sql?raw";
import { D1Deps } from "../adapter/d1";
import { handleApi } from "../adapter/http/router";
import { scopeDeps } from "../adapter/http/scopedDeps";
import type { AccessContext } from "../usecases/accessContext";

const applyMigration = async (sql: string) => {
  const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
  const batchDatabase = env.DB as D1Database & { batch(statements: D1PreparedStatement[]): Promise<unknown> };
  for (let index = 0; index < statements.length; index += 50) {
    await batchDatabase.batch(statements.slice(index, index + 50).map((statement) => env.DB.prepare(statement)));
  }
};

const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);
const put = (value: unknown): RequestInit => ({ method: "PUT", body: JSON.stringify(value), headers: { "content-type": "application/json" } });

const ownerAccess: AccessContext = {
  user: { id: "integration-owner", displayName: "Integration owner", roleId: "owner", roleName: "Tenant owner" },
  permissions: ["data-import", "ordering", "organization-management", "price-change", "role-management", "user-management", "voucher-confirmation"],
  tenantId: "T-SAMPLE",
  visibleNodeIds: new Set(["OU-STORE-LINK"]),
  placement: { storeNodeIds: new Map(), departmentNodeIds: new Map() },
};

describe("D1 store org unit linking", () => {
  beforeAll(async () => {
    await applyMigration(migration1);
    if (!(await env.DB.prepare("SELECT COUNT(*) count FROM products").first<{ count: number }>())?.count) await applyMigration(migration2);
    await applyMigration(migration3);
    await applyMigration(migration4);
    await applyMigration(migration5);
    await applyMigration(migration6);
    await applyMigration(migration7);
    await applyMigration(migration8);
    await applyMigration(migration9);
    await applyMigration(migration12);
    await applyMigration(migration13);
    await applyMigration(migration14);
    await applyMigration(migration15);
    await applyMigration(migration26);
    await applyMigration(migration32);

    await env.DB.prepare("INSERT OR IGNORE INTO tenants (id,name,created_at) VALUES ('T-SAMPLE','SAMPLE','2026-12-20')").run();
    await env.DB.prepare("INSERT OR IGNORE INTO tenants (id,name,created_at) VALUES ('T-OTHER-INTEGRATION','Other tenant','2026-12-20')").run();
    await env.DB.prepare("INSERT OR IGNORE INTO org_units (id,tenant_id,parent_id,name,kind) VALUES ('OU-STORE-LINK','T-SAMPLE',NULL,'Store link unit','store')").run();
    await env.DB.prepare("INSERT OR IGNORE INTO org_units (id,tenant_id,parent_id,name,kind) VALUES ('OU-OTHER-INTEGRATION','T-OTHER-INTEGRATION',NULL,'Other tenant unit','store')").run();
    await env.DB.prepare("INSERT OR IGNORE INTO stores (id,name,tenant_id,org_unit_id) VALUES ('S-STORE-LINK','Store link target','T-SAMPLE',NULL)").run();
    await env.DB.prepare("INSERT OR IGNORE INTO stores (id,name,tenant_id,org_unit_id) VALUES ('S-OTHER-INTEGRATION','Other tenant store','T-OTHER-INTEGRATION','OU-OTHER-INTEGRATION')").run();
  });

  it("links an unassigned same-tenant store and lists its org unit", async () => {
    const d1Deps = new D1Deps(env.DB, "T-SAMPLE");
    const deps = scopeDeps(d1Deps, ownerAccess);

    const linked = await handleApi(request("/api/stores/S-STORE-LINK/org-unit", put({ orgUnitId: "OU-STORE-LINK" })), deps);
    expect(linked.status).toBe(200);
    expect(await env.DB.prepare("SELECT org_unit_id AS orgUnitId FROM stores WHERE id=?").bind("S-STORE-LINK").first<{ orgUnitId: string | null }>()).toEqual({ orgUnitId: "OU-STORE-LINK" });

    const listed = await handleApi(request("/api/stores?scope=organization"), deps);
    expect(listed.status).toBe(200);
    const stores = await listed.json() as Array<{ id: string; orgUnitId: string | null }>;
    expect(stores).toEqual(expect.arrayContaining([expect.objectContaining({ id: "S-STORE-LINK", orgUnitId: "OU-STORE-LINK" })]));
  });

  it.each([
    { name: "a store from another tenant", storeId: "S-OTHER-INTEGRATION", expectedStatus: 404, expectedOrgUnitId: "OU-OTHER-INTEGRATION", criterion: "I2" },
    { name: "a store that does not exist", storeId: "S-MISSING-INTEGRATION", expectedStatus: 404, expectedOrgUnitId: null, criterion: "I3" },
  ])("refuses $name without changing its stored org unit ($criterion)", async ({ storeId, expectedStatus, expectedOrgUnitId }) => {
    const d1Deps = new D1Deps(env.DB, "T-SAMPLE");
    const deps = scopeDeps(d1Deps, ownerAccess);

    const response = await handleApi(request(`/api/stores/${storeId}/org-unit`, put({ orgUnitId: "OU-STORE-LINK" })), deps);
    expect(response.status).toBe(expectedStatus);

    const stored = await env.DB.prepare("SELECT org_unit_id AS orgUnitId FROM stores WHERE id=?").bind(storeId).first<{ orgUnitId: string | null }>();
    expect(stored?.orgUnitId ?? null).toBe(expectedOrgUnitId);
  });
});
