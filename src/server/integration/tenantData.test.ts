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
import migration15 from "../../../migrations/0015_sales_read_model.sql?raw";
import migration16 from "../../../migrations/0016_purchase_costs.sql?raw";
import migration17 from "../../../migrations/0017_purchase_receipts.sql?raw";
import migration18 from "../../../migrations/0018_owner_and_role_bundles.sql?raw";
import migration19 from "../../../migrations/0019_stock_movements.sql?raw";
import migration20 from "../../../migrations/0020_sales_monthly_amount.sql?raw";
import migration22 from "../../../migrations/0022_stock_daily_and_stock_counts.sql?raw";
import migration23 from "../../../migrations/0023_stock_import_lines.sql?raw";
import migration24 from "../../../migrations/0024_order_display_number.sql?raw";
import migration25 from "../../../migrations/0025_two_factor.sql?raw";
import migration26AuditLogActor from "../../../migrations/0026_audit_log_actor.sql?raw";
import migration27 from "../../../migrations/0027_tenant_contract_end.sql?raw";
import migration32 from "../../../migrations/0032_sales_product_year_weeks.sql?raw";
import migration40 from "../../../migrations/0040_sso.sql?raw";
import { childTables, D1TenantData, secretTables, tenantTables } from "../adapter/d1/tenantData";

const database = env.DB;
const NOW = "2026-12-28T00:00:00.000Z";
const apply = async (sql: string) => {
  const statements = sql.split(";").map(value => value.trim()).filter(Boolean);
  for (let index = 0; index < statements.length; index += 50) await database.batch(statements.slice(index, index + 50).map(statement => database.prepare(statement)));
};

describe("D1 tenant data retention adapter", () => {
  beforeAll(async () => {
    for (const migration of [migration1, migration2, migration3, migration4, migration5, migration6, migration7, migration8, migration9, migration10, migration11, migration12, migration13, migration14, migration15, migration16, migration17, migration18, migration19, migration20, migration22, migration23, migration24, migration25, migration26AuditLogActor, migration27, migration32, migration40]) await apply(migration);
    await database.batch([
      database.prepare("INSERT INTO tenants (id,name,created_at,contract_ended_at) VALUES ('T-A','A',?,?)").bind(NOW, "2026-09-28T00:00:00.000Z"),
      database.prepare("INSERT INTO tenants (id,name,created_at) VALUES ('T-B','B',?)").bind(NOW),
      database.prepare("INSERT INTO tenants (id,name,created_at,contract_ended_at) VALUES ('T-C','C',?,?)").bind(NOW, "2026-12-18T00:00:00.000Z"),
      database.prepare("INSERT INTO stores (id,name,tenant_id) VALUES ('S-A','A store','T-A'),('S-B','B store','T-B'),('S-C','C store','T-C')"),
      database.prepare("INSERT INTO products (id,name,tenant_id) VALUES ('P-A','A product','T-A'),('P-B','B product','T-B'),('P-C','C product','T-C')"),
      database.prepare("INSERT INTO users (id,display_name,email,password_hash,tenant_id,created_at) VALUES ('U-A','A user','a@example.com','secret-A','T-A',?),('U-B','B user','b@example.com','secret-B','T-B',?),('U-C','C user','c@example.com','secret-C','T-C',?)").bind(NOW, NOW, NOW),
      database.prepare("INSERT INTO tenant_sso (tenant_id,issuer,client_id,client_secret_encrypted,allowed_domains,required,updated_at) VALUES ('T-A','https://idp-a.example.com','client-a','secret-client-a','a.example.com',1,?),('T-B','https://idp-b.example.com','client-b','secret-client-b','b.example.com',0,?),('T-C','https://idp-c.example.com','client-c','secret-client-c','c.example.com',1,?)").bind(NOW, NOW, NOW),
      database.prepare("INSERT INTO sso_login_states (state_hash,tenant_id,nonce,code_verifier,expires_at) VALUES ('state-a','T-A','nonce-a','verifier-a',?),('state-b','T-B','nonce-b','verifier-b',?),('state-c','T-C','nonce-c','verifier-c',?)").bind(NOW, NOW, NOW),
      database.prepare("INSERT INTO roles (id,name,tenant_id,kind) VALUES ('custom-a-role','Custom A','T-A','custom')"),
      database.prepare("INSERT INTO role_permissions (role_id,permission_id) SELECT 'custom-a-role', id FROM permissions ORDER BY id LIMIT 1"),
      database.prepare("INSERT INTO sales_product_year_weeks(tenant_id,product_id,year,source_quantity_total,source_daily_json_length,weeks_json) VALUES ('T-A','P-A','2026',7,1,'[]')"),
    ]);
  });

  it("exports only tenant rows and excludes secrets", async () => {
    const rows = await new D1TenantData(database).exportTenantRows("T-A");
    expect(Object.values(rows).flat().every(row => Object.values(row).every(value => value !== "secret-A"))).toBe(true);
    expect(rows.users?.[0]).not.toHaveProperty("password_hash");
    expect(rows.role_permissions?.some(row => row.role_id === "custom-a-role")).toBe(true);
    expect(rows.sales_product_year_weeks).toEqual([{ tenant_id: "T-A", product_id: "P-A", year: "2026", source_quantity_total: 7, source_daily_json_length: 1, weeks_json: "[]", window_weeks_json: null }]);
    for (const secretTable of ["sessions", "user_totp", "user_recovery_codes", "login_challenges"]) expect(rows).not.toHaveProperty(secretTable);
    expect(Object.values(rows).flat().every(row => !Object.values(row).includes("T-B") && !Object.values(row).includes("T-C"))).toBe(true);
  });

  it("exports user emails and tenant SSO configuration without the client secret or login states", async () => {
    const rows = await new D1TenantData(database).exportTenantRows("T-A");
    expect(rows.users?.[0]).toHaveProperty("email", "a@example.com");
    expect(rows.tenant_sso).toEqual([{
      tenant_id: "T-A",
      issuer: "https://idp-a.example.com",
      client_id: "client-a",
      allowed_domains: "a.example.com",
      required: 1,
      updated_at: NOW,
    }]);
    expect(JSON.stringify(rows)).not.toContain("secret-client-a");
    expect(rows).not.toHaveProperty("sso_login_states");
  });

  it("deletes tenant-owned rows and marks only the target tenant", async () => {
    const ownerGrantsBefore = (await database.prepare("SELECT COUNT(*) count FROM role_permissions WHERE role_id='owner'").first<{ count: number }>())?.count;
    await new D1TenantData(database).deleteTenantData("T-A", NOW);
    for (const table of tenantTables) {
      expect((await database.prepare(`SELECT COUNT(*) count FROM ${table} WHERE tenant_id='T-A'`).first<{ count: number }>())?.count).toBe(0);
    }
    for (const child of childTables) {
      expect((await database.prepare(`SELECT COUNT(*) count FROM ${child.table} WHERE ${child.key} IN (SELECT ${child.parentKey} FROM ${child.parent} WHERE tenant_id='T-A')`).first<{ count: number }>())?.count).toBe(0);
    }
    for (const table of secretTables) {
      expect((await database.prepare(`SELECT COUNT(*) count FROM ${table} WHERE user_id IN (SELECT id FROM users WHERE tenant_id='T-A')`).first<{ count: number }>())?.count).toBe(0);
    }
    expect((await database.prepare("SELECT data_deleted_at FROM tenants WHERE id='T-A'").first<{ data_deleted_at: string }>())?.data_deleted_at).toBe(NOW);
    expect((await database.prepare("SELECT COUNT(*) count FROM stores WHERE tenant_id IN ('T-B','T-C')").first<{ count: number }>())?.count).toBe(2);
    expect((await database.prepare("SELECT COUNT(*) count FROM role_permissions WHERE role_id='custom-a-role'").first<{ count: number }>())?.count).toBe(0);
    expect((await database.prepare("SELECT COUNT(*) count FROM sales_product_year_weeks WHERE tenant_id='T-A'").first<{ count: number }>())?.count).toBe(0);
    expect((await database.prepare("SELECT COUNT(*) count FROM role_permissions WHERE role_id='owner'").first<{ count: number }>())?.count).toBe(ownerGrantsBefore);
  });

  it("deletes SSO rows for the target tenant and leaves another tenant's rows", async () => {
    await new D1TenantData(database).deleteTenantData("T-C", NOW);
    expect((await database.prepare("SELECT COUNT(*) count FROM tenant_sso WHERE tenant_id='T-C'").first<{ count: number }>())?.count).toBe(0);
    expect((await database.prepare("SELECT COUNT(*) count FROM sso_login_states WHERE tenant_id='T-C'").first<{ count: number }>())?.count).toBe(0);
    expect((await database.prepare("SELECT COUNT(*) count FROM tenant_sso WHERE tenant_id='T-B'").first<{ count: number }>())?.count).toBe(1);
    expect((await database.prepare("SELECT COUNT(*) count FROM sso_login_states WHERE tenant_id='T-B'").first<{ count: number }>())?.count).toBe(1);
  });

  it("classifies every migrated table as exported, secret, global, or tenants", async () => {
    const tables = await database.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all<{ name: string }>();
    const exported = new Set([...tenantTables, ...childTables.map(child => child.table), "tenant_sso"]);
    const secret = new Set([...secretTables, "sso_login_states"]);
    const global = new Set(["departments", "permissions", "roles"]);
    const tenants = new Set(["tenants"]);
    expect(new Set(childTables.map(child => child.table))).toContain("role_permissions");
    for (const table of tables.results) expect(exported.has(table.name) || secret.has(table.name) || global.has(table.name) || tenants.has(table.name)).toBe(true);
  });
});
