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
import migration12 from "../../../migrations/0012_sales_daily_weekday_spread.sql?raw";
import migration14 from "../../../migrations/0014_sales_product_year_aggregate.sql?raw";
import migration15 from "../../../migrations/0015_sales_read_model.sql?raw";
import migrationSalesMonthDays from "../../../migrations/0029_sales_month_days.sql?raw";
import migrationSalesDailyAmount from "../../../migrations/0030_sales_daily_amount.sql?raw";
import migrationSalesProductYearWeeks from "../../../migrations/0032_sales_product_year_weeks.sql?raw";
import migration26 from "../../../migrations/0026_audit_log_actor.sql?raw";
import { D1AuthDeps } from "../adapter/d1/auth";
import { D1UserAdminRepository } from "../adapter/d1/users";
import { ConflictError } from "../domain/errors";
import type { AccessContext } from "../usecases/accessContext";
import { changeUser, listUsers, type UserAdminDeps } from "../usecases/users";

const database = env.DB;
const applyMigration = async (sql: string) => {
  const statements = sql.split(";").map(value => value.trim()).filter(Boolean);
  for (let index = 0; index < statements.length; index += 50) await database.batch(statements.slice(index, index + 50).map(statement => database.prepare(statement)));
};

describe("D1 user administration", () => {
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
    await applyMigration(migration12);
    await applyMigration(migration14);
    await applyMigration(migration15);
    await applyMigration(migration26);
    await applyMigration(migrationSalesMonthDays);
    await applyMigration(migrationSalesDailyAmount);
    await applyMigration(migrationSalesProductYearWeeks);
  });

  it("saves, lists, updates, and deletes users with D1-backed affiliations and sessions", async () => {
    const auth = new D1AuthDeps(database);
    const users = auth.userAdmin.users;
    const passwordHash = "hash-original";
    const user = { id: "U-D1-ADMIN", displayName: "D1 user", tenantId: "T-SAMPLE", roleId: "field-staff", orgUnitIds: ["OU-T-SAMPLE"], disabled: false, passwordHash };
    await database.prepare("INSERT OR IGNORE INTO org_units (id, tenant_id, parent_id, name, kind) VALUES ('OU-D1-ADMIN', 'T-SAMPLE', 'OU-T-SAMPLE', 'D1 admin unit', '店舗')").run();

    await users.save(user);
    expect(await users.list("T-SAMPLE")).toContainEqual(user);
    expect(await users.get(user.id)).toEqual(user);

    await users.save({ ...user, displayName: "D1 user updated", orgUnitIds: ["OU-D1-ADMIN"], passwordHash: "hash-updated" });
    expect((await users.get(user.id))?.orgUnitIds).toEqual(["OU-D1-ADMIN"]);
    await users.save({ ...user, displayName: "D1 user renamed", orgUnitIds: [], passwordHash: undefined });
    const afterPasswordOmission = await users.get(user.id);
    expect(afterPasswordOmission?.displayName).toBe("D1 user renamed");
    expect(afterPasswordOmission?.passwordHash).toBe("hash-updated");

    await database.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ('token-d1-admin', ?, '2026-12-21T00:00:00Z')").bind(user.id).run();
    await database.prepare("INSERT INTO user_org_units (user_id, org_unit_id) VALUES (?, 'OU-T-SAMPLE')").bind(user.id).run();
    await users.save({ ...user, disabled: true });
    expect((await users.get(user.id))?.disabled).toBe(true);
    expect((await database.prepare("SELECT COUNT(*) count FROM user_org_units WHERE user_id=?").bind(user.id).first<{ count: number }>())?.count).toBe(1);
    expect((await database.prepare("SELECT COUNT(*) count FROM sessions WHERE user_id=?").bind(user.id).first<{ count: number }>())?.count).toBe(1);
  });

  it("save refuses to overwrite another tenant's user and keeps its affiliations", async () => {
    const userId = "U-D1-TENANT-B-CONFLICT";
    await database.prepare("INSERT OR IGNORE INTO tenants (id, name, created_at) VALUES (?, ?, ?)")
      .bind("T-OTHER", "Other tenant", "2026-12-20").run();
    await database.prepare("INSERT OR IGNORE INTO org_units (id, tenant_id, parent_id, name, kind) VALUES (?, ?, ?, ?, ?)")
      .bind("OU-T-OTHER", "T-OTHER", null, "Other tenant unit", "会社").run();
    await database.prepare("INSERT OR REPLACE INTO users (id, display_name, password_hash, disabled_at, role_id, tenant_id) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(userId, "Tenant B user", "hash-tenant-b", null, "field-staff", "T-OTHER").run();
    await database.prepare("INSERT OR REPLACE INTO user_org_units (user_id, org_unit_id) VALUES (?, ?)")
      .bind(userId, "OU-T-OTHER").run();

    const users = new D1UserAdminRepository(database);
    await expect(users.save({
      id: userId,
      displayName: "Tenant A replacement",
      tenantId: "T-SAMPLE",
      roleId: "field-staff",
      orgUnitIds: ["OU-T-SAMPLE"],
      disabled: false,
      passwordHash: "hash-tenant-a",
    })).rejects.toThrow();

    await expect(users.get(userId)).resolves.toMatchObject({
      id: userId,
      tenantId: "T-OTHER",
      roleId: "field-staff",
      orgUnitIds: ["OU-T-OTHER"],
    });
  });

  it("the tenant root lists and deactivates a user whose only affiliation is a store id outside the org tree", async () => {
    const userId = "U-D1-STORE-ID";
    await database.prepare("INSERT INTO users (id, display_name, password_hash, created_at, role_id, tenant_id) VALUES (?, 'Store id user', 'hash-store', '2026-12-01T00:00:00Z', 'field-staff', 'T-SAMPLE')").bind(userId).run();
    await database.prepare("INSERT INTO user_org_units (user_id, org_unit_id) VALUES (?, 'S-001')").bind(userId).run();
    await database.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ('token-store-id', ?, '2026-12-31T00:00:00Z')").bind(userId).run();
    const rootContext: AccessContext = {
      user: { id: "taro.test", displayName: "テスト 花子", roleId: "owner", roleName: "テナント管理者" },
      permissions: ["user-management", "user-management", "user-management", "user-management", "data-import"],
      tenantId: "T-SAMPLE",
      visibleNodeIds: new Set(["OU-T-SAMPLE"]),
      placement: null,
      orgUnits: [{ id: "OU-T-SAMPLE", tenantId: "T-SAMPLE", parentId: null, name: "株式会社サンプル", kind: "会社" }],
    };
    const deps: UserAdminDeps = { users: new D1UserAdminRepository(database), rolePermissions: async () => ["data-import"], roles: { get: async (roleId: string) => ({ id: roleId, tenantId: "T-SAMPLE", name: roleId, kind: "custom", permissions: ["data-import"] }) }, hashPassword: async (value: string) => `hash:${value}` } as never;

    expect((await listUsers(rootContext, deps)).map(user => user.id)).toContain(userId);
    await changeUser(rootContext, deps, userId, { disabled: true } as never);
    expect((await deps.users.get(userId))?.disabled).toBe(true);
    expect((await database.prepare("SELECT COUNT(*) count FROM user_org_units WHERE user_id=?").bind(userId).first<{ count: number }>())?.count).toBe(1);
    expect((await database.prepare("SELECT COUNT(*) count FROM sessions WHERE user_id=?").bind(userId).first<{ count: number }>())?.count).toBe(1);
  });
});

describe("D1 user administration error paths", () => {
  it("save refuses another tenant's user id and keeps the stored row", async () => {
    const userId = "U-D1-TENANT-B-KEEPS-ROW";
    await database.prepare("INSERT OR IGNORE INTO tenants (id, name, created_at) VALUES (?, ?, ?)")
      .bind("T-OTHER-KEEPS-ROW", "Other tenant keeps row", "2026-12-20").run();
    await database.prepare("INSERT OR IGNORE INTO org_units (id, tenant_id, parent_id, name, kind) VALUES (?, ?, ?, ?, ?)")
      .bind("OU-T-OTHER-KEEPS-ROW", "T-OTHER-KEEPS-ROW", null, "Other tenant keeps unit", "会社").run();
    await database.prepare("INSERT OR REPLACE INTO users (id, display_name, password_hash, disabled_at, role_id, tenant_id) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(userId, "Tenant B stored user", "hash-tenant-b-stored", null, "field-staff", "T-OTHER-KEEPS-ROW").run();
    await database.prepare("INSERT OR REPLACE INTO user_org_units (user_id, org_unit_id) VALUES (?, ?)")
      .bind(userId, "OU-T-OTHER-KEEPS-ROW").run();

    const users = new D1UserAdminRepository(database);
    await expect(users.save({
      id: userId,
      displayName: "Tenant A attempted replacement",
      tenantId: "T-SAMPLE",
      roleId: "owner",
      orgUnitIds: ["OU-T-SAMPLE"],
      disabled: false,
      passwordHash: "hash-tenant-a-attempt",
    })).rejects.toThrow();

    await expect(users.get(userId)).resolves.toMatchObject({
      id: userId,
      displayName: "Tenant B stored user",
      tenantId: "T-OTHER-KEEPS-ROW",
      roleId: "field-staff",
      orgUnitIds: ["OU-T-OTHER-KEEPS-ROW"],
      passwordHash: "hash-tenant-b-stored",
    });
  });

  it("a failed batch write leaves the user and affiliations unchanged", async () => {
    const userId = "U-D1-BATCH-ROLLBACK";
    const oldOrgUnitId = "OU-T-SAMPLE-BATCH-OLD";
    const newOrgUnitId = "OU-T-SAMPLE-BATCH-NEW";
    await database.prepare("INSERT OR IGNORE INTO org_units (id, tenant_id, parent_id, name, kind) VALUES (?, ?, ?, ?, ?)")
      .bind(oldOrgUnitId, "T-SAMPLE", "OU-T-SAMPLE", "Batch old unit", "店舗").run();
    await database.prepare("INSERT OR IGNORE INTO org_units (id, tenant_id, parent_id, name, kind) VALUES (?, ?, ?, ?, ?)")
      .bind(newOrgUnitId, "T-SAMPLE", "OU-T-SAMPLE", "Batch new unit", "店舗").run();
    await database.prepare("INSERT OR REPLACE INTO users (id, display_name, password_hash, disabled_at, role_id, tenant_id) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(userId, "Batch original user", "hash-batch-original", null, "field-staff", "T-SAMPLE").run();
    await database.prepare("DELETE FROM user_org_units WHERE user_id=?").bind(userId).run();
    await database.prepare("INSERT INTO user_org_units (user_id, org_unit_id) VALUES (?, ?)")
      .bind(userId, oldOrgUnitId).run();

    const failingDatabase = {
      prepare(query: string) {
        const statement = database.prepare(query);
        if (!query.trim().startsWith("INSERT INTO user_org_units")) return statement;
        return {
          bind(...values: unknown[]) {
            return statement.bind(values[0], null);
          },
        } as D1PreparedStatement;
      },
      batch<T = unknown>(statements: D1PreparedStatement[]) {
        return database.batch<T>(statements);
      },
    } as D1Database;
    const users = new D1UserAdminRepository(failingDatabase);

    await expect(users.save({
      id: userId,
      displayName: "Batch attempted update",
      tenantId: "T-SAMPLE",
      roleId: "owner",
      orgUnitIds: [newOrgUnitId],
      disabled: false,
      passwordHash: "hash-batch-attempt",
    })).rejects.toThrow();

    const storedUser = await database.prepare("SELECT id, display_name displayName, password_hash passwordHash, disabled_at disabledAt, role_id roleId, tenant_id tenantId FROM users WHERE id=?")
      .bind(userId).first();
    const storedAffiliations = (await database.prepare("SELECT user_id userId, org_unit_id orgUnitId FROM user_org_units WHERE user_id=? ORDER BY org_unit_id")
      .bind(userId).all()).results;
    expect(storedUser).toEqual({
      id: userId,
      displayName: "Batch original user",
      passwordHash: "hash-batch-original",
      disabledAt: null,
      roleId: "field-staff",
      tenantId: "T-SAMPLE",
    });
    expect(storedAffiliations).toEqual([{ userId, orgUnitId: oldOrgUnitId }]);
  });
});

describe("D1 user administration concurrent invite", () => {
  it("a concurrent invite that passed the existence check cannot overwrite another tenant's user", async () => {
    const userId = "U-RACE";
    const tenantB = "T-RACE-B";
    const tenantBOrgUnitId = "OU-T-RACE-B";
    await database.prepare("INSERT OR IGNORE INTO tenants (id, name, created_at) VALUES (?, ?, ?)")
      .bind(tenantB, "Race tenant B", "2026-12-20").run();
    await database.prepare("INSERT OR IGNORE INTO org_units (id, tenant_id, parent_id, name, kind) VALUES (?, ?, ?, ?, ?)")
      .bind(tenantBOrgUnitId, tenantB, null, "Race tenant B unit", "会社").run();
    await database.prepare("INSERT OR REPLACE INTO users (id, display_name, password_hash, disabled_at, role_id, tenant_id) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(userId, "Tenant B race user", "hash-race-b", null, "field-staff", tenantB).run();
    await database.prepare("DELETE FROM user_org_units WHERE user_id=?").bind(userId).run();
    await database.prepare("INSERT INTO user_org_units (user_id, org_unit_id) VALUES (?, ?)")
      .bind(userId, tenantBOrgUnitId).run();

    class ExistenceCheckBypassingD1UserAdminRepository extends D1UserAdminRepository {
      async get(): Promise<undefined> {
        return undefined;
      }
    }

    const racingUsers = new ExistenceCheckBypassingD1UserAdminRepository(database);
    let saveError: unknown;
    try {
      await racingUsers.save({
        id: userId,
        displayName: "Tenant A race replacement",
        tenantId: "T-SAMPLE",
        roleId: "owner",
        orgUnitIds: ["OU-T-SAMPLE"],
        disabled: false,
        passwordHash: "hash-race-a",
      });
    } catch (error) {
      saveError = error;
    }
    expect(saveError).toBeInstanceOf(ConflictError);
    expect(saveError).toEqual(new ConflictError("既に存在します"));

    const storedUser = await new D1UserAdminRepository(database).get(userId);
    expect(storedUser?.tenantId).toBe(tenantB);
    expect(storedUser?.displayName).toBe("Tenant B race user");
    expect(storedUser?.orgUnitIds).toEqual([tenantBOrgUnitId]);
  });
});
