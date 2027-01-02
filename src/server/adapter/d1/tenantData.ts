import type { TenantDataDeletionPort } from "../../usecases/tenantDataDeletion";
import type { TenantDataExportPort } from "../../usecases/tenantDataExport";

export const tenantTables = ["stores", "store_departments", "products", "stock_snapshots", "sales_daily", "alerts", "orders", "vouchers", "imports", "action_log", "store_department_thresholds", "org_units", "org_unit_settings", "users", "roles", "sales_daily_imports", "stock_counts", "stock_daily", "stock_import_lines", "imported_lines", "sales_daily_weekday", "sales_product_year", "sales_product_year_summary", "sales_product_year_weeks", "sales_monthly_amount", "purchase_costs", "purchase_cost_rebuilds", "purchase_receipts", "stock_movements", "product_sources"] as const;
export const childTables = [
  { table: "order_lines", key: "order_id", parent: "orders", parentKey: "id" },
  { table: "voucher_lines", key: "voucher_id", parent: "vouchers", parentKey: "id" },
  { table: "voucher_files", key: "voucher_id", parent: "vouchers", parentKey: "id" },
  { table: "product_price_history", key: "product_id", parent: "products", parentKey: "id" },
  { table: "net_trend_weekly", key: "product_id", parent: "products", parentKey: "id" },
  { table: "net_trend_article", key: "product_id", parent: "products", parentKey: "id" },
  { table: "net_trend_bluesky_weekly", key: "product_id", parent: "products", parentKey: "id" },
  { table: "user_org_units", key: "user_id", parent: "users", parentKey: "id" },
  { table: "role_permissions", key: "role_id", parent: "roles", parentKey: "id" },
] as const;
export const secretTables = ["sessions", "user_totp", "user_recovery_codes", "login_challenges"] as const;
const ssoTables = ["tenant_sso", "sso_login_states"] as const;
type D1StatementResult = { meta?: { changes?: number } };

export class D1TenantData implements TenantDataExportPort, TenantDataDeletionPort {
  constructor(private readonly db: D1Database) {}
  private async tableExists(table: string) {
    return (await this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").bind(table).first()) !== null;
  }
  async findTenant(tenantId: string): Promise<{ id: string; dataDeletedAt: string | null } | null> {
    const row = await this.db.prepare("SELECT id, data_deleted_at FROM tenants WHERE id=?").bind(tenantId).first<{ id: string; data_deleted_at: string | null }>();
    return row ? { id: row.id, dataDeletedAt: row.data_deleted_at } : null;
  }
  async exportTenantRows(tenantId: string): Promise<Record<string, Array<Record<string, unknown>>>> {
    const rows: Record<string, Array<Record<string, unknown>>> = {};
    for (const table of tenantTables) {
      if (!(await this.tableExists(table))) continue;
      const selected = table === "users" ? "id, display_name, email, disabled_at, created_at, role_id, tenant_id" : "*";
      const result = await this.db.prepare(`SELECT ${selected} FROM ${table} WHERE tenant_id=?`).bind(tenantId).all<Record<string, unknown>>();
      if (result.results.length > 0) rows[table] = result.results;
    }
    for (const child of childTables) {
      if (!(await this.tableExists(child.table)) || !(await this.tableExists(child.parent))) continue;
      const result = await this.db.prepare(`SELECT * FROM ${child.table} WHERE ${child.key} IN (SELECT ${child.parentKey} FROM ${child.parent} WHERE tenant_id=?)`).bind(tenantId).all<Record<string, unknown>>();
      if (result.results.length > 0) rows[child.table] = result.results;
    }
    const sso = await this.db.prepare("SELECT tenant_id, issuer, client_id, allowed_domains, required, updated_at FROM tenant_sso WHERE tenant_id=?").bind(tenantId).all<Record<string, unknown>>();
    if (sso.results.length > 0) rows.tenant_sso = sso.results;
    return rows;
  }
  async listTenantsWithContractEnd(): Promise<Array<{ tenantId: string; contractEndedAt: string | null; dataDeletedAt: string | null }>> {
    const result = await this.db.prepare("SELECT id, contract_ended_at, data_deleted_at FROM tenants").all<{ id: string; contract_ended_at: string | null; data_deleted_at: string | null }>();
    return result.results.map(row => ({ tenantId: row.id, contractEndedAt: row.contract_ended_at, dataDeletedAt: row.data_deleted_at }));
  }
  async deleteTenantData(tenantId: string, deletedAt: string): Promise<Record<string, number>> {
    const statements: D1PreparedStatement[] = [];
    const names: string[] = [];
    for (const child of childTables) {
      if (!(await this.tableExists(child.table)) || !(await this.tableExists(child.parent))) continue;
      statements.push(this.db.prepare(`DELETE FROM ${child.table} WHERE ${child.key} IN (SELECT ${child.parentKey} FROM ${child.parent} WHERE tenant_id=?)`).bind(tenantId));
      names.push(child.table);
    }
    for (const table of secretTables) {
      if (!(await this.tableExists(table)) || !(await this.tableExists("users"))) continue;
      statements.push(this.db.prepare(`DELETE FROM ${table} WHERE user_id IN (SELECT id FROM users WHERE tenant_id=?)`).bind(tenantId));
      names.push(table);
    }
    for (const table of tenantTables) {
      if (!(await this.tableExists(table))) continue;
      statements.push(this.db.prepare(`DELETE FROM ${table} WHERE tenant_id=?`).bind(tenantId));
      names.push(table);
    }
    for (const table of ssoTables) {
      statements.push(this.db.prepare(`DELETE FROM ${table} WHERE tenant_id=?`).bind(tenantId));
      names.push(table);
    }
    statements.push(this.db.prepare("UPDATE tenants SET data_deleted_at=? WHERE id=?").bind(deletedAt, tenantId));
    names.push("tenants");
    const results = await this.db.batch(statements) as D1StatementResult[];
    return Object.fromEntries(names.map((name, index) => [name, results[index]?.meta?.changes ?? 0]));
  }
}
