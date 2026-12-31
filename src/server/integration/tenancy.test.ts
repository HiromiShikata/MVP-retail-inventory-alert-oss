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
import migration13 from "../../../migrations/0014_sales_product_year_aggregate.sql?raw";
import migration14 from "../../../migrations/0015_sales_read_model.sql?raw";
import migration15 from "../../../migrations/0016_purchase_costs.sql?raw";
import migrationNetTrend from "../../../migrations/0013_net_trend.sql?raw";
import migration17 from "../../../migrations/0017_purchase_receipts.sql?raw";
import migration18 from "../../../migrations/0018_owner_and_role_bundles.sql?raw";
import migration19 from "../../../migrations/0019_stock_movements.sql?raw";
import migration20 from "../../../migrations/0020_sales_monthly_amount.sql?raw";
import migrationSalesMonthDays from "../../../migrations/0029_sales_month_days.sql?raw";
import migrationSalesDailyAmount from "../../../migrations/0030_sales_daily_amount.sql?raw";
import migrationSalesProductYearWeeks from "../../../migrations/0032_sales_product_year_weeks.sql?raw";

import { D1Deps } from "../adapter/d1";
import { scopeDeps } from "../adapter/http/scopedDeps";
import type { AccessContext } from "../usecases/accessContext";

type ImportMetaGlob = (pattern: string, options: { query: string; import: "default"; eager: true }) => Record<string, string>;
declare global { interface ImportMeta { glob: ImportMetaGlob } }
const database = env.DB;
const applyMigration = async (sql: string) => {
  const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
  for (let index = 0; index < statements.length; index += 50) await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
};

describe("D1 tenancy migration and scope", () => {
  beforeAll(async () => {

    await applyMigration(migration1);
    if (!(await database.prepare("SELECT COUNT(*) count FROM products").first<{ count: number }>())?.count) await applyMigration(migration2);
    await applyMigration(migration3);
    await applyMigration(migration4);
    await applyMigration(migration5);
    await applyMigration(migration6);
    await applyMigration(migration7);
    await database.prepare("INSERT INTO users (id, display_name, password_hash, created_at) VALUES ('U-LEGACY','Legacy','hash','2026-12-01T00:00:00Z')").run();
    await applyMigration(migration8);
    await applyMigration(migration9);
    await applyMigration(migration10);
    await applyMigration(migration11);
    await applyMigration(migration12);
    await applyMigration(migrationNetTrend);
    await applyMigration(migration13);
    await applyMigration(migration14);
    await applyMigration(migration15);
    await applyMigration(migration17);
    await applyMigration(migration18);
    await applyMigration(migration19);
    await applyMigration(migration20);
    await applyMigration(migrationSalesMonthDays);
    await applyMigration(migrationSalesDailyAmount);
    await applyMigration(migrationSalesProductYearWeeks);

  });

  it("keeps a user that existed before the migration working in the SAMPLE tenant", async () => {
    const user = await database.prepare("SELECT tenant_id, role_id FROM users WHERE id='U-LEGACY'").first<{ tenant_id: string | null; role_id: string }>();
    const affiliation = await database.prepare("SELECT COUNT(*) count FROM user_org_units WHERE user_id='U-LEGACY' AND org_unit_id='OU-T-SAMPLE'").first<{ count: number }>();
    expect(user?.tenant_id).toBe("T-SAMPLE");
    expect(user?.role_id).toBe("general-manager");
    expect(affiliation?.count).toBe(1);
  });

  it("seeds the SAMPLE tree and role permission mapping", async () => {
    const tree = await database.prepare("SELECT COUNT(*) count FROM org_units WHERE tenant_id='T-SAMPLE'").first<{ count: number }>();
    const stores = await database.prepare("SELECT COUNT(*) count FROM stores WHERE tenant_id='T-SAMPLE'").first<{ count: number }>();
    const storeDepartments = await database.prepare("SELECT COUNT(*) count FROM store_departments WHERE tenant_id='T-SAMPLE'").first<{ count: number }>();
    const roots = await database.prepare("SELECT COUNT(*) count FROM org_units WHERE tenant_id='T-SAMPLE' AND parent_id IS NULL").first<{ count: number }>();
    const permissions = await database.prepare("SELECT COUNT(*) count FROM permissions").first<{ count: number }>();
    const mappings = await database.prepare("SELECT COUNT(*) count FROM role_permissions").first<{ count: number }>();
    expect(stores?.count).toBeGreaterThan(0);
    expect(storeDepartments?.count).toBeGreaterThan(0);
    expect(tree?.count).toBe((stores?.count ?? 0) + (storeDepartments?.count ?? 0) + 1);
    expect(roots?.count).toBe(1);
    expect(permissions?.count).toBe(10);
    expect(mappings?.count).toBeGreaterThan(permissions?.count ?? 0);
  });

  it("a tenant-bound D1 dependency cannot resolve another tenant's ids", async () => {
    await database.prepare("INSERT OR IGNORE INTO tenants (id,name,created_at) VALUES ('T-OTHER','Other','2026-12-20')").run();
    await database.prepare("INSERT OR IGNORE INTO stores (id,name,tenant_id,org_unit_id) VALUES ('S-OTHER','Other store','T-OTHER','OU-OTHER')").run();
    await database.prepare("INSERT OR IGNORE INTO alerts (id,kind,product_id,store_id,status,created_at,tenant_id) VALUES ('A-OTHER','shortage-risk','P-OTHER','S-OTHER','未対応','2026-12-20','T-OTHER')").run();
    const deps = new D1Deps(database, "T-SAMPLE");
    expect(await deps.stores.get("S-OTHER")).toBeUndefined();
    expect(await deps.alerts.get("A-OTHER")).toBeUndefined();
    await database.prepare("INSERT OR IGNORE INTO products (id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES ('P-OTHER','Other product','C-OTHER','9780000000001','other','new',100,1,1,1,'T-OTHER')").run();
    expect(await deps.products.get("P-OTHER")).toBeUndefined();
  });

  it("sums product stock only over the stores in the caller's scope", async () => {
    await database.prepare("INSERT OR IGNORE INTO products (id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES ('P-SCOPE','Scope product','C-SCOPE','9780000000002','scope','new',100,1,1,1,'T-SAMPLE')").run();
    for (const [store, onHand] of [["S-SCOPE-A", 3], ["S-SCOPE-B", 5]] as const) {
      await database.prepare("INSERT OR IGNORE INTO stores (id,name,tenant_id,org_unit_id) VALUES (?,?,'T-SAMPLE',?)").bind(store, store, `OU-${store}`).run();
      await database.prepare("INSERT OR REPLACE INTO stock_snapshots (store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES (?,'P-SCOPE',?,0,0,'2026-12-20','T-SAMPLE')").bind(store, onHand).run();
    }
    const scoped = scopeDeps(new D1Deps(database, "T-SAMPLE"), { user: { id: "U-SCOPE", displayName: "Scope", roleId: "scoped-admin", roleName: "Scoped admin" }, permissions: [], tenantId: "T-SAMPLE", visibleNodeIds: new Set(["OU-S-SCOPE-A"]), placement: { storeNodeIds: new Map([["S-SCOPE-A", "OU-S-SCOPE-A"], ["S-SCOPE-B", "OU-S-SCOPE-B"]]), departmentNodeIds: new Map() } });
    expect((await scoped.products.list()).find(product => product.id === "P-SCOPE")?.stock).toBe(3);
    expect((await scoped.products.get("P-SCOPE"))?.stock).toBe(3);
    expect((await new D1Deps(database, "T-SAMPLE").products.list()).find(product => product.id === "P-SCOPE")?.stock).toBe(8);
  });

  it("an X-affiliated user receives only the scoped D1 listing", async () => {
    const store = await database.prepare("SELECT id,org_unit_id FROM stores WHERE tenant_id='T-SAMPLE' ORDER BY id LIMIT 1").first<{ id: string; org_unit_id: string }>();
    const department = await database.prepare("SELECT department,org_unit_id FROM store_departments WHERE tenant_id='T-SAMPLE' AND store_id=? ORDER BY department LIMIT 1").bind(store?.id).first<{ department: string; org_unit_id: string }>();
    const access: AccessContext = {
      user: { id: "x-user", displayName: "X user", roleId: "field-staff", roleName: "Field staff" },
      permissions: [],
      tenantId: "T-SAMPLE",
      visibleNodeIds: new Set([department?.org_unit_id ?? ""]),
      placement: {
        storeNodeIds: new Map([[store?.id ?? "", store?.org_unit_id ?? ""]]),
        departmentNodeIds: new Map([[store?.id ?? "", new Map([[department?.department ?? "", department?.org_unit_id ?? ""]])]]),
      },
    };
    const deps = scopeDeps(new D1Deps(database, "T-SAMPLE"), access);
    const listed = await deps.stores.list();
    expect(listed.map(value => value.id)).toEqual([store?.id]);
  });
});
