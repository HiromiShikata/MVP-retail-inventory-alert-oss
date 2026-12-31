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
import migration14 from "../../../migrations/0014_sales_product_year_aggregate.sql?raw";
import migration15 from "../../../migrations/0015_sales_read_model.sql?raw";
import migrationSalesMonthDays from "../../../migrations/0029_sales_month_days.sql?raw";
import migrationSalesDailyAmount from "../../../migrations/0030_sales_daily_amount.sql?raw";
import migrationSalesProductYearWeeks from "../../../migrations/0032_sales_product_year_weeks.sql?raw";
import migration26 from "../../../migrations/0026_audit_log_actor.sql?raw";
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
const json = (value: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(value), headers: { "content-type": "application/json" } });
const patch = (value: unknown): RequestInit => ({ method: "PATCH", body: JSON.stringify(value), headers: { "content-type": "application/json" } });
const put = (value: unknown): RequestInit => ({ method: "PUT", body: JSON.stringify(value), headers: { "content-type": "application/json" } });
const access: AccessContext = {
  user: { id: "integration-manager", displayName: "Integration manager", roleId: "scoped-admin", roleName: "Scoped admin" },
  permissions: ["organization-management", "organization-management"],
  tenantId: "T-SAMPLE",
  visibleNodeIds: new Set(["OU-INTEGRATION", "OU-INTEGRATION-CHILD"]),
  placement: { storeNodeIds: new Map(), departmentNodeIds: new Map() },
};

describe("D1 org unit management", () => {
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
    await applyMigration(migration14);
    await applyMigration(migration15);
    await applyMigration(migration26);
    await applyMigration(migrationSalesMonthDays);
    await applyMigration(migrationSalesDailyAmount);
    await applyMigration(migrationSalesProductYearWeeks);
    await env.DB.prepare("INSERT OR IGNORE INTO tenants (id,name,created_at) VALUES ('T-SAMPLE','Sample','2026-12-20')").run();
    await env.DB.prepare("INSERT OR IGNORE INTO org_units (id,tenant_id,parent_id,name,kind) VALUES ('OU-INTEGRATION','T-SAMPLE',NULL,'Integration','company')").run();
    await env.DB.prepare("INSERT OR IGNORE INTO org_units (id,tenant_id,parent_id,name,kind) VALUES ('OU-INTEGRATION-CHILD','T-SAMPLE','OU-INTEGRATION','Child','store')").run();
  });

  it("persists create, rename, move, setting, and delete through the D1 adapter", async () => {
    const d1Deps = new D1Deps(env.DB, "T-SAMPLE");
    const deps = scopeDeps(d1Deps, access);
    const created = await handleApi(request("/api/org-units", json({ parentId: "OU-INTEGRATION", name: "Created", kind: "任意" })), deps);
    expect(created.status).toBe(201);
    const createdBody = await created.json() as { id: string };
    const createdNodeDeps = scopeDeps(d1Deps, { ...access, visibleNodeIds: new Set(["OU-INTEGRATION", "OU-INTEGRATION-CHILD", createdBody.id]) });
    expect((await handleApi(request(`/api/org-units/${createdBody.id}`, patch({ name: "Renamed", kind: "部署" })), createdNodeDeps)).status).toBe(200);
    expect(await env.DB.prepare("SELECT name, kind FROM org_units WHERE id=?").bind(createdBody.id).first<{ name: string; kind: string }>()).toMatchObject({ name: "Renamed", kind: "部署" });
    expect((await handleApi(request(`/api/org-units/${createdBody.id}/parent`, patch({ parentId: "OU-INTEGRATION-CHILD" })), createdNodeDeps)).status).toBe(200);
    expect(await env.DB.prepare("SELECT parent_id FROM org_units WHERE id=?").bind(createdBody.id).first<{ parent_id: string }>()).toMatchObject({ parent_id: "OU-INTEGRATION-CHILD" });
    expect((await handleApi(request(`/api/org-units/${createdBody.id}/settings/reorder-point`, put({ value: "12" })), createdNodeDeps)).status).toBe(200);
    expect(await env.DB.prepare("SELECT value FROM org_unit_settings WHERE org_unit_id=? AND key=?").bind(createdBody.id, "reorder-point").first<{ value: string }>()).toMatchObject({ value: "12" });
    expect((await handleApi(request(`/api/org-units/${createdBody.id}`, { method: "DELETE" }), createdNodeDeps)).status).toBe(204);
    expect(await env.DB.prepare("SELECT COUNT(*) count FROM org_unit_settings WHERE org_unit_id=?").bind(createdBody.id).first<{ count: number }>()).toMatchObject({ count: 1 });
  });
});
