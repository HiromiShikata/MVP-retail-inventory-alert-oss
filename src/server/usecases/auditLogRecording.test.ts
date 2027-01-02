/** @vitest-environment node */
import { describe, expect, it, vi } from "vitest";
import type { AccessContext } from "./accessContext";
import { changeUser, inviteUser, type ManagedUser, type UserAdminDeps, type UserAdminRepository } from "./users";
import { createRole, deleteRole, updateRole, type RoleAdminDeps } from "./roles";
import { loginUser } from "./auth";
import { MemoryDeps } from "../adapter/memory";
import { MemoryAuthDeps } from "../adapter/memory/auth";
import { hashPassword } from "../domain/passwordHash";
import type { Role } from "../domain/role";
import type { PermissionId } from "../domain/permissions";
import { handleRequest } from "../../worker/handler";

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

const adminContext = (permissions: PermissionId[]): AccessContext => ({
  user: { id: "admin-a", displayName: "Admin A", roleId: "admin", roleName: "Admin" },
  permissions,
  tenantId: "T-A",
  visibleNodeIds: new Set(["X", "X1"]),
  placement: null,
});

const fieldStaffRole: Role = { id: "field-staff", tenantId: "T-A", name: "現場", kind: "custom", permissions: [] };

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

const rowsOf = async (memory: MemoryDeps) => (await memory.actions.list(100)) as Array<Record<string, unknown>>;

const ROLE_ADMIN_PERMISSIONS: PermissionId[] = ["role-management", "user-management", "ordering", "price-change"];

vi.mock("../domain/passwordHash", async () => (await import("../domain/passwordHash.testSupport")).fastPasswordHashModule);

describe("audit log recording for users", () => {
  it("records a user invite with the acting user as actor", async () => {
    const memory = new MemoryDeps("T-A");
    const deps = userDeps(memory, new InMemoryUserAdminRepository(), [fieldStaffRole]);

    await inviteUser(adminContext(["user-management"]), deps, {
      id: "u-a1",
      displayName: "担当A1",
      initialPassword: "pw",
      roleId: "field-staff",
      orgUnitIds: ["X1"],
    });

    expect(await rowsOf(memory)).toContainEqual(
      expect.objectContaining({ kind: "user", target: "u-a1", actorUserId: "admin-a", actorName: "Admin A" }),
    );
  });

  it("records a user change with the acting user as actor", async () => {
    const memory = new MemoryDeps("T-A");
    const repo = new InMemoryUserAdminRepository();
    const deps = userDeps(memory, repo, [fieldStaffRole]);
    await inviteUser(adminContext(["user-management"]), deps, {
      id: "u-a1",
      displayName: "担当A1",
      initialPassword: "pw",
      roleId: "field-staff",
      orgUnitIds: ["X1"],
    });

    await changeUser(adminContext(["user-management"]), deps, "u-a1", { disabled: true });

    const changes = (await rowsOf(memory)).filter((row) => row.kind === "user" && row.target === "u-a1");
    expect(changes).toHaveLength(2);
    expect(changes[0]).toEqual(expect.objectContaining({ actorUserId: "admin-a", actorName: "Admin A" }));
  });
});

describe("audit log recording for roles", () => {
  it("records role create, update and delete with the acting user and the assigned permissions", async () => {
    const memory = new MemoryDeps("T-A");
    const roles: Role[] = [fieldStaffRole];
    const deps = roleDeps(memory, roles);
    const ctx = adminContext(ROLE_ADMIN_PERMISSIONS);

    const created = await createRole(ctx, deps, { name: "在庫担当", permissions: ["ordering"] });
    await updateRole(ctx, deps, created.id, { name: "在庫担当2", permissions: ["ordering", "price-change"] });
    await deleteRole(ctx, deps, created.id);

    const rows = (await rowsOf(memory)).filter((row) => row.kind === "role" && row.target === created.id);
    expect(rows).toHaveLength(3);
    expect(rows.every((row) => row.actorUserId === "admin-a" && row.actorName === "Admin A")).toBe(true);
    const [, updateRow, createRow] = rows;
    expect(JSON.stringify(createRow.after)).toContain('"ordering"');
    expect(JSON.stringify(updateRow.after)).toContain('"price-change"');
  });
});

describe("audit log recording for sign-in", () => {
  const signInFixture = async (memory: MemoryDeps) => {
    const auth = new MemoryAuthDeps();
    auth.addTenant({ id: "T-A", name: "株式会社A" });
    await auth.users.upsert({
      id: "staff",
      displayName: "担当者",
      passwordHash: await hashPassword("secret"),
      disabled: false,
      roleId: "field-staff",
      tenantId: "T-A",
    });
    return Object.assign(auth, { actions: memory.actions });
  };

  it("records a successful session creation with the user as actor and target when SaaS is enabled", async () => {
    const memory = new MemoryDeps("T-A");
    const deps = await signInFixture(memory);

    const response = await handleRequest(new Request("https://test.local/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: "staff", password: "secret" }),
    }), {
      auth: deps,
      rateLimits: { disabledForLocalDevelopment: true },
      assets: { fetch: async () => new Response("asset") },
      now: () => new Date("2026-12-20T00:00:00.000Z"),
      saasEnabled: true,
    });

    expect(response.status).toBe(200);
    expect(await rowsOf(memory)).toContainEqual(
      expect.objectContaining({ kind: "login", target: "staff", actorUserId: "staff", actorName: "担当者" }),
    );
  });

  it("records no sign-in row for a rejected password", async () => {
    const memory = new MemoryDeps("T-A");
    const deps = await signInFixture(memory);

    const result = await loginUser(deps, { userId: "staff", password: "wrong" }, new Date("2026-12-20T00:00:00.000Z"));

    expect(result).toBeNull();
    expect((await rowsOf(memory)).filter((row) => row.kind === "login")).toHaveLength(0);
  });
});
