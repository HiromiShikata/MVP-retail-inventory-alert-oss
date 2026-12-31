/** @vitest-environment node */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccessContext } from "./accessContext";
import { listAuditLogs } from "./auditLogs";
import { changeUser, inviteUser, type ManagedUser, type UserAdminDeps, type UserAdminRepository } from "./users";
import { createRole, type RoleAdminDeps } from "./roles";
import { loginUser } from "./auth";
import { MemoryDeps } from "../adapter/memory";
import { MemoryAuthDeps } from "../adapter/memory/auth";
import { hashPassword } from "../domain/passwordHash";
import { ForbiddenError } from "../domain/errors";
import { permissionBundleIds, permissionBundleLabels, type PermissionId } from "../domain/permissions";
import type { Role } from "../domain/role";
import type { AuditLogPage } from "../domain/auditLog";

class InMemoryUserAdminRepository implements UserAdminRepository {
  readonly users = new Map<string, ManagedUser>();

  async list(tenantId: string): Promise<ManagedUser[]> {
    return [...this.users.values()].filter((user) => user.tenantId === tenantId);
  }

  async get(id: string): Promise<ManagedUser | undefined> {
    return this.users.get(id);
  }

  async save(user: ManagedUser): Promise<void> {
    this.users.set(user.id, user);
  }

  async delete(id: string): Promise<void> {
    this.users.delete(id);
  }
}

const context = (tenantId: string, userId: string, displayName: string, permissions: PermissionId[]): AccessContext => ({
  user: { id: userId, displayName, roleId: "admin", roleName: "Admin" },
  permissions,
  tenantId,
  visibleNodeIds: new Set(["X", "X1"]),
  placement: null,
});

const ADMIN_PERMISSIONS: PermissionId[] = ["user-management", "role-management", "ordering", "price-change"];

const roleRecords = (): Role[] => [
  { id: "field-staff-a", tenantId: "T-A", name: "現場A", kind: "custom", permissions: [] },
  { id: "field-staff-b", tenantId: "T-B", name: "現場B", kind: "custom", permissions: [] },
  { id: "field-staff-c", tenantId: "T-C", name: "現場C", kind: "custom", permissions: [] },
];

const userDeps = (memory: MemoryDeps, users: UserAdminRepository, roles: Role[]): UserAdminDeps => ({
  users,
  roles: { get: async (id) => roles.find((role) => role.id === id) },
  rolePermissions: async (id) => roles.find((role) => role.id === id)?.permissions ?? [],
  hashPassword: async (password) => `hash:${password}`,
  actions: memory.actions,
});

const roleDeps = (memory: MemoryDeps, roles: Role[]): RoleAdminDeps => ({
  roles: {
    list: async () => roles,
    get: async (id) => roles.find((role) => role.id === id),
    save: async (role) => {
      const index = roles.findIndex((candidate) => candidate.id === role.id);
      if (index >= 0) roles[index] = role;
      else roles.push(role);
    },
    delete: async (id) => {
      roles.splice(roles.findIndex((role) => role.id === id), 1);
    },
  },
  users: { list: async () => [] },
  actions: memory.actions,
});

const pick = (row: { kind: string; target: string; at: string }) => ({ kind: row.kind, target: row.target, at: row.at });

const INVITE = { kind: "user", target: "u-a1", at: "2026-12-01T00:00:00.000Z" };
const CHANGE = { kind: "user", target: "u-a1", at: "2026-12-10T00:00:00.000Z" };
const LOGIN = { kind: "login", target: "u-a2", at: "2026-12-25T00:00:00.000Z" };

const seedTenantRows = async () => {
  const memory = new MemoryDeps("T-A");
  const roles = roleRecords();
  const users = userDeps(memory, new InMemoryUserAdminRepository(), roles);
  const adminA = context("T-A", "admin-a", "Admin A", ADMIN_PERMISSIONS);
  const adminB = context("T-B", "admin-b", "Admin B", ADMIN_PERMISSIONS);

  vi.setSystemTime(new Date("2026-12-01T00:00:00.000Z"));
  await inviteUser(adminA, users, { id: "u-a1", displayName: "担当A1", initialPassword: "pw", roleId: "field-staff-a", orgUnitIds: ["X1"] });
  vi.setSystemTime(new Date("2026-12-10T00:00:00.000Z"));
  await changeUser(adminA, users, "u-a1", { disabled: true });
  await inviteUser(adminB, users, { id: "u-b1", displayName: "担当B1", initialPassword: "pw", roleId: "field-staff-b", orgUnitIds: ["X1"] });
  vi.setSystemTime(new Date("2026-12-20T00:00:00.000Z"));
  const role = await createRole(adminA, roleDeps(memory, roles), { name: "在庫担当", permissions: ["ordering"] });

  const auth = new MemoryAuthDeps();
  auth.addTenant({ id: "T-A", name: "株式会社A" });
  await auth.users.upsert({ id: "u-a2", displayName: "担当A2", passwordHash: await hashPassword("secret"), disabled: false, roleId: "field-staff-a", tenantId: "T-A" });
  vi.setSystemTime(new Date("2026-12-25T00:00:00.000Z"));
  await loginUser(Object.assign(auth, { actions: memory.actions }), { userId: "u-a2", password: "secret" }, new Date("2026-12-25T00:00:00.000Z"));

  return { memory, roleId: role.id };
};

describe("listAuditLogs", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("applies filters, newest-first ordering, limit and offset to the caller's tenant rows", async () => {
    const { memory, roleId } = await seedTenantRows();
    const ROLE = { kind: "role", target: roleId, at: "2026-12-20T00:00:00.000Z" };
    const viewer = context("T-A", "viewer", "Viewer", ["audit-log-viewing"]);
    const cases: Array<{
      name: string;
      filter: { kind?: string; actorUserId?: string; target?: string; from?: string; to?: string; limit?: number; offset?: number };
      expected: Array<typeof INVITE>;
      total?: number;
    }> = [
      { name: "returns every tenant row newest first without a filter", filter: {}, expected: [LOGIN, ROLE, CHANGE, INVITE] },
      { name: "matches kind exactly", filter: { kind: "user" }, expected: [CHANGE, INVITE] },
      { name: "matches the role kind", filter: { kind: "role" }, expected: [ROLE] },
      { name: "matches actorUserId exactly", filter: { actorUserId: "admin-a" }, expected: [ROLE, CHANGE, INVITE] },
      { name: "matches target exactly", filter: { target: "u-a1" }, expected: [CHANGE, INVITE] },
      { name: "matches a role id as target", filter: { target: roleId }, expected: [ROLE] },
      { name: "combines kind and actorUserId", filter: { kind: "login", actorUserId: "u-a2" }, expected: [LOGIN] },
      { name: "includes both from and to bounds", filter: { from: "2026-12-10T00:00:00.000Z", to: "2026-12-20T00:00:00.000Z" }, expected: [ROLE, CHANGE] },
      { name: "applies from together with kind", filter: { kind: "user", from: "2026-12-05T00:00:00.000Z" }, expected: [CHANGE] },
      { name: "applies to alone", filter: { to: "2026-12-09T23:59:59.999Z" }, expected: [INVITE] },
      { name: "hides another tenant's rows when target matches them", filter: { target: "u-b1" }, expected: [] },
      { name: "hides another tenant's rows when kind and actor match them", filter: { kind: "user", actorUserId: "admin-b" }, expected: [] },
      { name: "limits the page and reports the total of all matches", filter: { limit: 2 }, expected: [LOGIN, ROLE], total: 4 },
      { name: "applies offset after newest-first ordering", filter: { limit: 2, offset: 2 }, expected: [CHANGE, INVITE], total: 4 },
      { name: "returns an empty page past the end with the total intact", filter: { offset: 4 }, expected: [], total: 4 },
      { name: "reports the total of a filtered set ignoring limit", filter: { kind: "user", limit: 1 }, expected: [CHANGE], total: 2 },
    ];

    for (const testCase of cases) {
      const result = await listAuditLogs(viewer, memory, testCase.filter);
      expect(result.items.map(pick), testCase.name).toEqual(testCase.expected);
      expect(result.total, testCase.name).toBe(testCase.total ?? testCase.expected.length);
    }
  });

  it("defaults the limit to 50 and clamps a larger limit to 200", async () => {
    const memory = new MemoryDeps("T-C");
    const roles = roleRecords();
    const users = userDeps(memory, new InMemoryUserAdminRepository(), roles);
    const adminC = context("T-C", "admin-c", "Admin C", ADMIN_PERMISSIONS);
    for (let index = 0; index < 201; index += 1) {
      await inviteUser(adminC, users, { id: `u-c${index}`, displayName: `担当C${index}`, initialPassword: "pw", roleId: "field-staff-c", orgUnitIds: ["X1"] });
    }
    const viewer = context("T-C", "viewer", "Viewer", ["audit-log-viewing"]);
    const cases: Array<{ name: string; filter: { limit?: number }; length: number }> = [
      { name: "uses 50 rows when no limit is given", filter: {}, length: 50 },
      { name: "clamps a limit above 200 to 200", filter: { limit: 500 }, length: 200 },
      { name: "honours a limit below the maximum", filter: { limit: 10 }, length: 10 },
    ];

    for (const testCase of cases) {
      const result = await listAuditLogs(viewer, memory, testCase.filter);
      expect(result.items, testCase.name).toHaveLength(testCase.length);
      expect(result.total, testCase.name).toBe(201);
    }
  });

  it("rejects a caller without the audit-log-viewing permission", async () => {
    const { memory } = await seedTenantRows();
    const noAudit = context("T-A", "viewer", "Viewer", ["user-management", "role-management"]);

    await expect(listAuditLogs(noAudit, memory, {})).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("returns distinct actors sorted by name and kinds sorted alphabetically independently of filters", async () => {
    const { memory } = await seedTenantRows();
    const viewer = context("T-A", "viewer", "Viewer", ["audit-log-viewing"]);

    const result = await listAuditLogs(viewer, memory, { kind: "user" }) as AuditLogPage & {
      actors: Array<{ userId: string; name: string }>;
      kinds: string[];
    };

    expect(result.actors).toEqual([
      { userId: "admin-a", name: "Admin A" },
      { userId: "u-a2", name: "担当A2" },
    ]);
    expect(result.kinds).toEqual(["login", "role", "user"]);
  });
});

describe("audit-log-viewing permission", () => {
  it("is a permission bundle labelled 監査ログの閲覧", () => {
    expect(permissionBundleIds).toContain("audit-log-viewing");
    expect(permissionBundleLabels["audit-log-viewing"]).toBe("監査ログの閲覧");
  });

  it("can be assigned to a custom role created by an Owner", async () => {
    const memory = new MemoryDeps("T-A");
    const roles: Role[] = [];
    const owner = context("T-A", "owner-user", "Owner", ["role-management", "audit-log-viewing"]);

    const created = await createRole(owner, roleDeps(memory, roles), { name: "監査担当", permissions: ["audit-log-viewing"] });

    expect(created.permissions).toEqual(["audit-log-viewing"]);
  });
});
