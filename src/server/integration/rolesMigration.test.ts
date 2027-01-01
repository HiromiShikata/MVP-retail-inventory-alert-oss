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
import migration10 from "../../../migrations/0010_read_path_indexes.sql?raw";
import migration11 from "../../../migrations/0011_store_code_and_imported_lines.sql?raw";
import migration12 from "../../../migrations/0012_sales_daily_weekday_spread.sql?raw";
import migration13 from "../../../migrations/0013_net_trend.sql?raw";
import migration14 from "../../../migrations/0014_sales_product_year_aggregate.sql?raw";
import migration16 from "../../../migrations/0018_owner_and_role_bundles.sql?raw";
import migration32 from "../../../migrations/0032_sales_product_year_weeks.sql?raw";

const apply = async (sql: string) => { for (const statement of sql.split(";").map(value => value.trim()).filter(Boolean)) await env.DB.prepare(statement).run(); };

describe("owner and role bundle migration", () => {
  beforeAll(async () => {
    for (const migration of [migration1, migration2, migration3, migration4, migration5, migration6, migration7, migration8, migration9, migration10, migration11, migration12, migration13, migration14]) await apply(migration);
    await apply(migration32);
    await env.DB.prepare("INSERT INTO users (id, display_name, password_hash, role_id, tenant_id) VALUES ('fictional.user','サンプル利用者健一','hash','tenant-admin','T-SAMPLE'),('legacy-super','旧管理者','hash','superuser','T-SAMPLE')").run();
    await apply(migration16);
  }, 600_000);

  it("maps pre-existing administrators to shared fixed roles and keeps Sample custom roles", async () => {
    const users = await env.DB.prepare("SELECT id, role_id roleId FROM users WHERE id IN ('fictional.user','legacy-super') ORDER BY id").all();
    expect(users.results).toEqual([{ id: "fictional.user", roleId: "owner" }, { id: "legacy-super", roleId: "super-admin" }]);
    expect((await env.DB.prepare("SELECT COUNT(*) count FROM roles WHERE id IN ('tenant-admin','superuser')").first<{ count: number }>())?.count).toBe(0);
    expect((await env.DB.prepare("SELECT kind FROM roles WHERE id='owner'").first<{ kind: string }>())?.kind).toBe("owner");
    expect((await env.DB.prepare("SELECT kind FROM roles WHERE id='super-admin'").first<{ kind: string }>())?.kind).toBe("super-admin");
  });

  it("assigns bundle permissions to migrated fixed and custom roles", async () => {
    const ownerPermissions = await env.DB.prepare("SELECT permission_id permissionId FROM role_permissions WHERE role_id='owner' ORDER BY permission_id").all<{ permissionId: string }>();
    expect(ownerPermissions.results.map((row: { permissionId: string }) => row.permissionId)).toEqual(["data-import", "ordering", "organization-management", "price-change", "role-management", "user-management", "voucher-confirmation"]);
    const superPermissions = await env.DB.prepare("SELECT permission_id permissionId FROM role_permissions WHERE role_id='super-admin'").all<{ permissionId: string }>();
    expect(superPermissions.results.map((row: { permissionId: string }) => row.permissionId)).toEqual(expect.arrayContaining(["tenant-switching", "user-management", "role-management"]));
  });
});
