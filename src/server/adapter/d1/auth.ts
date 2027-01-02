import type {
  AccessContextData,
  ActionLogRepository,
  AuthDeps,
  SessionRecord,
  User,
} from "../../usecases/ports";
import { D1ActionLog } from "./actionLog";
import type { OrgUnit } from "../../domain/orgTree";
import type { PermissionId } from "../../domain/permissions";
import type { Placement } from "../../domain/placement";
import { D1UserAdminRepository } from "./users";
import { hashPassword } from "../../domain/passwordHash";
import type { UserAdminDeps } from "../../usecases/users";
import type { RoleAdminDeps } from "../../usecases/roles";
import type { Role } from "../../domain/role";
import { D1TwoFactorRepository } from "./twoFactor";
export class D1AuthDeps implements AuthDeps {
  constructor(private readonly db: D1Database) {}
  get twoFactor() {
    return new D1TwoFactorRepository(this.db);
  }
  get actions(): ActionLogRepository {
    return new D1ActionLog(this.db, null);
  }
  get userAdmin(): UserAdminDeps {
    return {
      users: new D1UserAdminRepository(this.db),
      rolePermissions: this.roles.permissionsOf,
      roles: { get: async (roleId) => this.roleRecord(roleId) },
      hashPassword,
      actions: this.actions,
    };
  }
  get roleAdmin(): RoleAdminDeps {
    return {
      actions: this.actions,
      roles: {
        list: async () => {
          const rows = (
            await this.db
              .prepare("SELECT id, tenant_id tenantId, name, kind FROM roles")
              .all<{
                id: string;
                tenantId: string | null;
                name: string;
                kind: Role["kind"];
              }>()
          ).results;
          return Promise.all(
            rows.map(async (row) => ({
              ...row,
              permissions: await this.roles.permissionsOf(row.id),
            })),
          );
        },
        get: async (id) => this.roleRecord(id),
        save: async (role) => {
          await this.db
            .prepare(
              "INSERT INTO roles (id, name, tenant_id, kind) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, tenant_id=excluded.tenant_id, kind=excluded.kind",
            )
            .bind(role.id, role.name, role.tenantId, role.kind)
            .run();
          await this.db
            .prepare("DELETE FROM role_permissions WHERE role_id=?")
            .bind(role.id)
            .run();
          for (const permission of role.permissions)
            await this.db
              .prepare(
                "INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)",
              )
              .bind(role.id, permission)
              .run();
        },
        delete: async (id) => {
          await this.db.prepare("DELETE FROM roles WHERE id=?").bind(id).run();
        },
      },
      users: new D1UserAdminRepository(this.db),
    };
  }
  private roleRecord = async (roleId: string): Promise<Role | undefined> => {
    const row = await this.db
      .prepare(
        "SELECT id, tenant_id tenantId, name, kind FROM roles WHERE id=?",
      )
      .bind(roleId)
      .first<{
        id: string;
        tenantId: string | null;
        name: string;
        kind: Role["kind"];
      }>();
    return row
      ? { ...row, permissions: await this.roles.permissionsOf(roleId) }
      : undefined;
  };
  users = {
    get: async (id: string) => {
      const row = await this.db
        .prepare(
          "SELECT id, display_name displayName, password_hash passwordHash, disabled_at disabledAt, role_id roleId, tenant_id tenantId, email FROM users WHERE id=?",
        )
        .bind(id)
        .first<{
          id: string;
          displayName: string;
          passwordHash: string;
          disabledAt: string | null;
          roleId: string;
          tenantId: string | null;
          email: string | null;
        }>();
      return row
        ? {
            id: row.id,
            displayName: row.displayName,
            passwordHash: row.passwordHash,
            disabled: row.disabledAt !== null,
            roleId: row.roleId,
            tenantId: row.tenantId,
            ...(row.email === null ? {} : { email: row.email }),
          }
        : undefined;
    },
    findByTenantAndEmail: async (tenantId: string, email: string) => {
      const rows = await this.db
        .prepare(
          "SELECT id, display_name displayName, password_hash passwordHash, disabled_at disabledAt, role_id roleId, tenant_id tenantId, email FROM users WHERE tenant_id=? AND LOWER(TRIM(email))=LOWER(TRIM(?))",
        )
        .bind(tenantId, email)
        .all<{
          id: string;
          displayName: string;
          passwordHash: string;
          disabledAt: string | null;
          roleId: string;
          tenantId: string | null;
          email: string | null;
        }>();
      return rows.results.map((row) => ({
        id: row.id,
        displayName: row.displayName,
        passwordHash: row.passwordHash,
        disabled: row.disabledAt !== null,
        roleId: row.roleId,
        tenantId: row.tenantId,
        ...(row.email === null ? {} : { email: row.email }),
      }));
    },
    upsert: async (user: User) => {
      await this.db
        .prepare(
          "INSERT INTO users (id, display_name, password_hash, disabled_at, role_id, tenant_id, email) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET display_name=excluded.display_name, password_hash=excluded.password_hash, disabled_at=excluded.disabled_at, role_id=excluded.role_id, tenant_id=excluded.tenant_id, email=excluded.email",
        )
        .bind(
          user.id,
          user.displayName,
          user.passwordHash,
          user.disabled ? new Date().toISOString() : null,
          user.roleId ?? "field-staff",
          user.tenantId ?? null,
          user.email ?? null,
        )
        .run();
    },
  };
  sessions = {
    create: async (tokenHash: string, record: SessionRecord) => {
      await this.db
        .prepare(
          "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
        )
        .bind(tokenHash, record.userId, record.expiresAt)
        .run();
    },
    get: async (tokenHash: string) =>
      this.db
        .prepare(
          "SELECT user_id userId, expires_at expiresAt FROM sessions WHERE token_hash=?",
        )
        .bind(tokenHash)
        .first<SessionRecord>(),
    getUser: async (tokenHash: string) => {
      const row = await this.db
        .prepare(
          "SELECT s.user_id userId, s.expires_at expiresAt, u.id, u.display_name displayName, u.password_hash passwordHash, u.disabled_at disabledAt, u.role_id roleId, u.tenant_id tenantId FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?",
        )
        .bind(tokenHash)
        .first<
          SessionRecord & {
            id: string;
            displayName: string;
            passwordHash: string;
            disabledAt: string | null;
            roleId: string;
            tenantId: string | null;
          }
        >();
      if (!row) return undefined;
      return {
        record: { userId: row.userId, expiresAt: row.expiresAt },
        user: {
          id: row.id,
          displayName: row.displayName,
          passwordHash: row.passwordHash,
          disabled: row.disabledAt !== null,
          roleId: row.roleId,
          tenantId: row.tenantId,
        },
      };
    },
    delete: async (tokenHash: string) => {
      await this.db
        .prepare("DELETE FROM sessions WHERE token_hash=?")
        .bind(tokenHash)
        .run();
    },
    deleteForUser: async (userId: string) => {
      await this.db
        .prepare("DELETE FROM sessions WHERE user_id=?")
        .bind(userId)
        .run();
    },
  };
  roles = {
    permissionsOf: async (roleId: string) =>
      (
        await this.db
          .prepare(
            "SELECT permission_id permissionId FROM role_permissions WHERE role_id=?",
          )
          .bind(roleId)
          .all<{ permissionId: PermissionId }>()
      ).results.map((row) => row.permissionId),
    get: async (roleId: string) =>
      this.db
        .prepare("SELECT id,name FROM roles WHERE id=?")
        .bind(roleId)
        .first<{ id: string; name: string }>(),
  };
  tenants = {
    get: async (id: string) =>
      this.db
        .prepare("SELECT id,name FROM tenants WHERE id=?")
        .bind(id)
        .first<{ id: string; name: string }>(),
    list: async () =>
      (
        await this.db
          .prepare("SELECT id,name FROM tenants ORDER BY name,id")
          .all<{ id: string; name: string }>()
      ).results,
  };
  orgUnits = {
    listAll: async () =>
      (
        await this.db
          .prepare(
            "SELECT id,tenant_id tenantId,parent_id parentId,name,kind FROM org_units",
          )
          .all<OrgUnit>()
      ).results,
    affiliatedUnitIds: async (userId: string) =>
      (
        await this.db
          .prepare(
            "SELECT org_unit_id orgUnitId FROM user_org_units WHERE user_id=?",
          )
          .bind(userId)
          .all<{ orgUnitId: string }>()
      ).results.map((row) => row.orgUnitId),
    placement: async (tenantId: string): Promise<Placement> => {
      const stores = (
        await this.db
          .prepare(
            "SELECT id,org_unit_id orgUnitId FROM stores WHERE tenant_id=?",
          )
          .bind(tenantId)
          .all<{ id: string; orgUnitId: string }>()
      ).results;
      const departments = (
        await this.db
          .prepare(
            "SELECT store_id storeId,department,org_unit_id orgUnitId FROM store_departments WHERE tenant_id=?",
          )
          .bind(tenantId)
          .all<{ storeId: string; department: string; orgUnitId: string }>()
      ).results;
      return {
        storeNodeIds: new Map(stores.map((row) => [row.id, row.orgUnitId])),
        departmentNodeIds: new Map(
          stores.map((store) => [
            store.id,
            new Map(
              departments
                .filter((row) => row.storeId === store.id)
                .map((row) => [row.department, row.orgUnitId]),
            ),
          ]),
        ),
      };
    },
  };
  loadAccessContextData = async (
    user: User,
    tenantHeader: string | null,
  ): Promise<AccessContextData> => {
    const tenantId = user.tenantId ?? tenantHeader;
    const row = await this.db
      .prepare(
        `
      WITH permissions AS (SELECT json_group_array(permission_id) value FROM role_permissions WHERE role_id=?),
      units AS (SELECT json_group_array(json_object('id',id,'tenantId',tenant_id,'parentId',parent_id,'name',name,'kind',kind)) value FROM org_units),
      affiliations AS (SELECT json_group_array(org_unit_id) value FROM user_org_units WHERE user_id=?),
      storeRows AS (SELECT json_group_array(json_object('id',id,'orgUnitId',org_unit_id)) value FROM stores WHERE tenant_id=?),
      departmentRows AS (SELECT json_group_array(json_object('storeId',store_id,'department',department,'orgUnitId',org_unit_id)) value FROM store_departments WHERE tenant_id=?)
      SELECT (SELECT json_object('id',id,'name',name) FROM roles WHERE id=?) role,
        (SELECT value FROM permissions) permissions, (SELECT value FROM units) units,
        (SELECT value FROM affiliations) affiliations, (SELECT value FROM storeRows) stores,
        (SELECT value FROM departmentRows) departments
    `,
      )
      .bind(
        user.roleId ?? "field-staff",
        user.id,
        tenantId,
        tenantId,
        user.roleId ?? "field-staff",
      )
      .first<{
        role: string | null;
        permissions: string;
        units: string;
        affiliations: string;
        stores: string;
        departments: string;
      }>();
    const role = row?.role
      ? (JSON.parse(row.role) as { id: string; name: string })
      : undefined;
    const permissions = JSON.parse(row?.permissions ?? "[]") as PermissionId[];
    const units = JSON.parse(row?.units ?? "[]") as OrgUnit[];
    const affiliatedUnitIds = JSON.parse(row?.affiliations ?? "[]") as string[];
    const stores = JSON.parse(row?.stores ?? "[]") as {
      id: string;
      orgUnitId: string;
    }[];
    const departments = JSON.parse(row?.departments ?? "[]") as {
      storeId: string;
      department: string;
      orgUnitId: string;
    }[];
    return {
      role,
      permissions,
      units,
      affiliatedUnitIds,
      placement: {
        storeNodeIds: new Map(stores.map((row) => [row.id, row.orgUnitId])),
        departmentNodeIds: new Map(
          stores.map((store) => [
            store.id,
            new Map(
              departments
                .filter((row) => row.storeId === store.id)
                .map((row) => [row.department, row.orgUnitId]),
            ),
          ]),
        ),
      },
    };
  };
}
