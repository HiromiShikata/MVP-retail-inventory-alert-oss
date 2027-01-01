import { describe, expect, it } from "vitest";
import type { AccessContext } from "./accessContext";
import {
  changeUser,
  inviteUser,
  listUsers,
  type ManagedUser,
  type UserAdminDeps,
  type UserAdminRepository,
} from "./users";
import { ConflictError, ForbiddenError, NotFoundError } from "../domain/errors";
import type { PermissionId } from "../domain/permissions";

class InMemoryUserAdminRepository implements UserAdminRepository {
  readonly users = new Map<string, ManagedUser>();

  async list(tenantId: string): Promise<ManagedUser[]> {
    return [...this.users.values()].filter(user => user.tenantId === tenantId);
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

const makeContext = (permissions: PermissionId[], visibleNodeIds = ["X", "X1", "X1a", "X2"]): AccessContext => ({
  user: { id: "caller", displayName: "Caller", roleId: "area-admin", roleName: "Area admin" },
  permissions,
  tenantId: "A",
  visibleNodeIds: new Set(visibleNodeIds),
  placement: null,
});

const FIXTURE_ROLE_IDS = new Set(["field-staff", "store-admin", "area-admin"]);
const makeDeps = (repo: InMemoryUserAdminRepository, roles: Map<string, PermissionId[]> = new Map()): UserAdminDeps => ({
  users: repo,
  rolePermissions: async roleId => roles.get(roleId) ?? [],
  roles: { get: async roleId => { const permissions = roles.get(roleId) ?? (FIXTURE_ROLE_IDS.has(roleId) ? [] : undefined); return permissions ? { id: roleId, tenantId: "A", name: roleId, kind: roleId === "owner" ? "owner" : roleId === "super-admin" ? "super-admin" : "custom", permissions } : undefined; } },
  hashPassword: async password => `hash:${password}`,
});

const setDisabled = (ctx: AccessContext, deps: UserAdminDeps, id: string, disabled: boolean) => changeUser(ctx, deps, id, { disabled } as never);

const user = (id: string, orgUnitIds: string[], roleId = "field-staff", tenantId = "A"): ManagedUser => ({
  id,
  displayName: id,
  tenantId,
  roleId,
  orgUnitIds,
  disabled: false,
});

describe("scoped user management", () => {
  it.each([
    { roleId: undefined, description: "without a role change" },
    { roleId: "powerful-role", description: "with the same role" },
  ])("allows affiliation and enabled-state changes $description for a custom role with permissions the actor lacks", async ({ roleId }) => {
    const repo = new InMemoryUserAdminRepository();
    const roles = new Map<string, PermissionId[]>([["powerful-role", ["user-management", "organization-management"]]]);
    const deps = makeDeps(repo, roles);
    const ctx = makeContext(["user-management"]);
    await repo.save(user("powerful-user", ["X1"], "powerful-role"));

    const input = roleId === undefined ? { orgUnitIds: ["X2"] } : { roleId, orgUnitIds: ["X2"] };
    await expect(changeUser(ctx, deps, "powerful-user", input)).resolves.toMatchObject({
      id: "powerful-user",
      roleId: "powerful-role",
      orgUnitIds: ["X2"],
    });
    await expect(setDisabled(ctx, deps, "powerful-user", true)).resolves.toMatchObject({ disabled: true });
    await expect(setDisabled(ctx, deps, "powerful-user", false)).resolves.toMatchObject({ disabled: false });
  });

  it("rejects affiliation and disable changes for an Owner role with permissions the actor lacks", async () => {
    const repo = new InMemoryUserAdminRepository();
    const roles = new Map<string, PermissionId[]>([["owner", ["user-management", "organization-management"]]]);
    const deps = makeDeps(repo, roles);
    const ctx = makeContext(["user-management"]);
    await repo.save(user("owner-user", ["X1"], "owner"));

    await expect(changeUser(ctx, deps, "owner-user", { orgUnitIds: ["X2"] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setDisabled(ctx, deps, "owner-user", true)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await repo.get("owner-user")).toEqual(user("owner-user", ["X1"], "owner"));
  });

  it("rejects an email change for a target role whose permissions the actor lacks", async () => {
    const repo = new InMemoryUserAdminRepository();
    const roles = new Map<string, PermissionId[]>([["powerful-role", ["user-management", "organization-management"]]]);
    const deps = makeDeps(repo, roles);
    const ctx = makeContext(["user-management"]);
    await repo.save({ ...user("powerful-user", ["X1"], "powerful-role"), email: "old@example.test" });

    await expect(
      changeUser(ctx, deps, "powerful-user", { email: "new@example.test" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      changeUser(ctx, deps, "powerful-user", { email: "old@example.test" }),
    ).resolves.toMatchObject({ email: "old@example.test" });
  });

  it("rejects affiliation and disable changes for a super-admin role by a non-super-admin actor", async () => {
    const repo = new InMemoryUserAdminRepository();
    const roles = new Map<string, PermissionId[]>([["super-admin", ["user-management"]]]);
    const deps = makeDeps(repo, roles);
    const ctx = makeContext(["user-management"]);
    await repo.save(user("super-admin-user", ["X1"], "super-admin"));

    await expect(changeUser(ctx, deps, "super-admin-user", { orgUnitIds: ["X2"] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setDisabled(ctx, deps, "super-admin-user", true)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await repo.get("super-admin-user")).toEqual(user("super-admin-user", ["X1"], "super-admin"));
  });

  it.each([
    {
      description: "from a role with permissions the actor lacks",
      currentRoleId: "powerful-role",
      requestedRoleId: "field-staff",
    },
    {
      description: "to a role with permissions the actor lacks",
      currentRoleId: "field-staff",
      requestedRoleId: "powerful-role",
    },
  ])("rejects a role change $description", async ({ currentRoleId, requestedRoleId }) => {
    const repo = new InMemoryUserAdminRepository();
    const roles = new Map<string, PermissionId[]>([
      ["powerful-role", ["user-management", "organization-management"]],
      ["field-staff", ["data-import"]],
    ]);
    const deps = makeDeps(repo, roles);
    const ctx = makeContext(["user-management", "data-import"]);
    await repo.save(user("role-change-user", ["X1"], currentRoleId));

    await expect(changeUser(ctx, deps, "role-change-user", { roleId: requestedRoleId })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await repo.get("role-change-user"))?.roleId).toBe(currentRoleId);
  });

  it("case 19: X の担当管理者は、X2 に人を招待でき、Y に招待すると 403 になる。", async () => {
    const repo = new InMemoryUserAdminRepository();
    const deps = makeDeps(repo);
    const ctx = makeContext(["user-management", "data-import"]);

    const invited = await inviteUser(ctx, deps, {
      id: "new-x2-user",
      displayName: "X2 user",
      initialPassword: "initial",
      roleId: "field-staff",
      orgUnitIds: ["X2"],
    });

    expect(invited).toMatchObject({ id: "new-x2-user", tenantId: "A", orgUnitIds: ["X2"] });
    expect(await repo.get("new-x2-user")).toEqual(invited);
    await expect(inviteUser(ctx, deps, {
      id: "new-y-user",
      displayName: "Y user",
      initialPassword: "initial",
      roleId: "field-staff",
      orgUnitIds: ["Y"],
    })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await repo.get("new-y-user")).toBeUndefined();
  });

  it("case 20: 自分の権限に含まれない権限を持つロールを付けると 403 になる。", async () => {
    const repo = new InMemoryUserAdminRepository();
    const roles = new Map<string, PermissionId[]>([
      ["store-admin", ["data-import", "organization-management"]],
      ["field-staff", ["data-import"]],
    ]);
    const deps = makeDeps(repo, roles);
    const ctx = makeContext(["user-management", "user-management", "user-management", "data-import"]);

    await expect(inviteUser(ctx, deps, {
      id: "store-admin-user",
      displayName: "Store admin",
      initialPassword: "initial",
      roleId: "store-admin",
      orgUnitIds: ["X2"],
    })).rejects.toBeInstanceOf(ForbiddenError);
    await repo.save(user("in-scope-user", ["X1"]));
    await expect(changeUser(ctx, deps, "in-scope-user", { roleId: "store-admin" })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await repo.get("in-scope-user"))?.roleId).toBe("field-staff");

    const invited = await inviteUser(ctx, deps, {
      id: "field-staff-user",
      displayName: "Field staff",
      initialPassword: "initial",
      roleId: "field-staff",
      orgUnitIds: ["X2"],
    });
    expect(invited.roleId).toBe("field-staff");
    const changed = await changeUser(ctx, deps, "in-scope-user", { roleId: "field-staff" });
    expect(changed.roleId).toBe("field-staff");
  });

  it("case 21: 範囲の外にも所属を持つ人の変更と削除は 403 になる。", async () => {
    const repo = new InMemoryUserAdminRepository();
    const deps = makeDeps(repo, new Map([["field-staff", ["data-import"]]]));
    const ctx = makeContext(["user-management", "user-management", "user-management", "data-import"]);
    await repo.save(user("mixed-user", ["X1", "Y"]));

    await expect(changeUser(ctx, deps, "mixed-user", { roleId: "field-staff" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(changeUser(ctx, deps, "mixed-user", { orgUnitIds: ["X1"] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setDisabled(ctx, deps, "mixed-user", true)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await repo.get("mixed-user")).toEqual(user("mixed-user", ["X1", "Y"]));

    await repo.save(user("scoped-user", ["X1"]));
    await expect(changeUser(ctx, deps, "scoped-user", { roleId: "field-staff" })).resolves.toMatchObject({ roleId: "field-staff" });
    await expect(setDisabled(ctx, deps, "scoped-user", true)).resolves.toMatchObject({ id: "scoped-user", disabled: true });
    expect((await repo.get("scoped-user"))?.disabled).toBe(true);
  });

  it("scope rule: a target user in another tenant is NotFoundError for changeUser", async () => {
    const repo = new InMemoryUserAdminRepository();
    const deps = makeDeps(repo);
    const ctx = makeContext(["user-management", "user-management", "data-import"]);
    await repo.save(user("tenant-b-user", ["S1"], "field-staff", "B"));

    await expect(changeUser(ctx, deps, "tenant-b-user", { roleId: "field-staff" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(setDisabled(ctx, deps, "tenant-b-user", true)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("scope rule: listUsers returns only tenant A users having at least one affiliation inside the caller scope", async () => {
    const repo = new InMemoryUserAdminRepository();
    const deps = makeDeps(repo);
    const ctx = makeContext(["user-management"]);
    await repo.save(user("visible-user", ["X1"]));
    await repo.save(user("outside-user", ["Y"]));
    await repo.save(user("mixed-user", ["X1", "Y"]));
    await repo.save(user("tenant-b-user", ["S1"], "field-staff", "B"));

    await expect(listUsers(ctx, deps)).resolves.toEqual([user("visible-user", ["X1"]), user("mixed-user", ["X1"])]);
  });

  it("scope rule: listUsers never exposes out-of-scope node ids", async () => {
    const repo = new InMemoryUserAdminRepository();
    const deps = makeDeps(repo);
    const ctx = makeContext(["user-management"]);
    await repo.save(user("mixed-user", ["X1", "Y"]));

    const result = await listUsers(ctx, deps);
    expect(JSON.stringify(result)).not.toContain("\"Y\"");
  });

  it("scope rule: a caller without user-management gets ForbiddenError from inviteUser even for an in-scope node", async () => {
    const repo = new InMemoryUserAdminRepository();
    const deps = makeDeps(repo);
    const ctx = makeContext(["data-import"]);

    await expect(inviteUser(ctx, deps, {
      id: "not-allowed",
      displayName: "Not allowed",
      initialPassword: "initial",
      roleId: "field-staff",
      orgUnitIds: ["X2"],
    })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("scope rule: listUsers requires a user-management permission", async () => {
    const repo = new InMemoryUserAdminRepository();
    const deps = makeDeps(repo);
    const ctx = makeContext(["data-import"]);

    await expect(listUsers(ctx, deps)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("invite: an existing user id is rejected with ConflictError and the stored user is unchanged", async () => {
    const repo = new InMemoryUserAdminRepository();
    const deps = makeDeps(repo);
    const ctx = makeContext(["user-management"]);
    const existing = user("existing-user-id", ["Y"], "field-staff", "B");
    await repo.save(existing);

    await expect(inviteUser(ctx, deps, {
      id: existing.id,
      displayName: "Replacement user",
      initialPassword: "initial",
      roleId: "field-staff",
      orgUnitIds: ["X2"],
    })).rejects.toBeInstanceOf(ConflictError);
    expect(await repo.get(existing.id)).toEqual(existing);
  });
});

describe("store-affiliated users are listed and deactivated for the tenant root", () => {
  const orgUnits = [
    { id: "OU-T", tenantId: "A", parentId: null, name: "Company", kind: "会社" },
    { id: "OU-S-001", tenantId: "A", parentId: "OU-T", name: "Store 1", kind: "店舗" },
    { id: "OU-S-001-book", tenantId: "A", parentId: "OU-S-001", name: "book", kind: "部署" },
  ];
  const rootContext = (permissions: PermissionId[]): AccessContext => ({
    ...makeContext(permissions, ["OU-T", "OU-S-001", "OU-S-001-book"]),
    orgUnits,
  });
  const storeContext = (permissions: PermissionId[]): AccessContext => ({
    ...makeContext(permissions, ["OU-S-001", "OU-S-001-book"]),
    orgUnits,
  });
  const admin: PermissionId[] = ["user-management", "data-import"];

  it("lists a user whose only affiliation is an id outside the org tree, and only for the tenant root", async () => {
    const repo = new InMemoryUserAdminRepository();
    repo.users.set("legacy-store", user("legacy-store", ["S-001"]));
    repo.users.set("store-member", user("store-member", ["OU-S-001"]));
    const deps = makeDeps(repo);
    expect((await listUsers(rootContext(admin), deps)).map(row => row.id).sort()).toEqual(["legacy-store", "store-member"]);
    expect((await listUsers(storeContext(admin), deps)).map(row => row.id)).toEqual(["store-member"]);
  });

  it("deactivates a user whose only affiliation is outside the org tree when the caller is the tenant root", async () => {
    const repo = new InMemoryUserAdminRepository();
    repo.users.set("legacy-store", user("legacy-store", ["S-001"]));
    await setDisabled(rootContext(admin), makeDeps(repo), "legacy-store", true);
    expect((await repo.get("legacy-store"))?.disabled).toBe(true);
  });

  it("keeps refusing to deactivate that user for a store-scoped caller with ForbiddenError, not an unexpected error", async () => {
    const repo = new InMemoryUserAdminRepository();
    repo.users.set("legacy-store", user("legacy-store", ["S-001"]));
    await expect(setDisabled(storeContext(admin), makeDeps(repo), "legacy-store", true)).rejects.toBeInstanceOf(ForbiddenError);
    expect(repo.users.has("legacy-store")).toBe(true);
  });

  it("rejects an invitation that names a store id instead of an org unit id, even for the tenant root", async () => {
    const repo = new InMemoryUserAdminRepository();
    await expect(inviteUser(rootContext(admin), makeDeps(repo), { id: "new", displayName: "new", initialPassword: "pw", roleId: "field-staff", orgUnitIds: ["S-001"] })).rejects.toBeInstanceOf(ForbiddenError);
    expect(repo.users.has("new")).toBe(false);
  });

  it("an unknown role id is NotFoundError for invite and role change, not a synthetic role", async () => {
    const repo = new InMemoryUserAdminRepository();
    repo.users.set("staff", user("staff", ["S-001"]));
    const deps = makeDeps(repo, new Map([["field-staff", []]]));
    await expect(inviteUser(rootContext(admin), deps, { id: "new", displayName: "new", initialPassword: "pw", roleId: "no-such-role", orgUnitIds: ["S-001"] })).rejects.toBeInstanceOf(NotFoundError);
    expect(repo.users.has("new")).toBe(false);
    await expect(changeUser(rootContext(admin), deps, "staff", { roleId: "no-such-role" })).rejects.toBeInstanceOf(NotFoundError);
    expect(repo.users.get("staff")?.roleId).toBe("field-staff");
  });
});

describe("super-admin manages every user, including Owner and SuperAdmin, with the role permissions as stored in D1", () => {
  const D1_OWNER_PERMISSIONS: PermissionId[] = [
    "user-management",
    "role-management",
    "organization-management",
    "data-import",
    "ordering",
    "price-change",
    "voucher-confirmation",
    "audit-log-viewing",
  ];
  const D1_SUPER_ADMIN_PERMISSIONS: PermissionId[] = [
    "user-management",
    "role-management",
    "organization-management",
    "data-import",
    "ordering",
    "price-change",
    "voucher-confirmation",
    "tenant-switching",
  ];
  const NON_SUPER_ADMIN_PERMISSIONS: PermissionId[] = D1_OWNER_PERMISSIONS.filter(
    (permission) => permission !== "audit-log-viewing",
  );
  const d1Roles = () =>
    new Map<string, PermissionId[]>([
      ["owner", D1_OWNER_PERMISSIONS],
      ["super-admin", D1_SUPER_ADMIN_PERMISSIONS],
      ["field-staff", ["data-import"]],
    ]);
  const orgUnits = [
    { id: "OU-T", tenantId: "A", parentId: null, name: "Company", kind: "会社" },
    { id: "OU-S-001", tenantId: "A", parentId: "OU-T", name: "Store 1", kind: "店舗" },
  ];
  const superUserContext = (): AccessContext => ({
    ...makeContext(D1_SUPER_ADMIN_PERMISSIONS, ["OU-T", "OU-S-001"]),
    user: { id: "superuser", displayName: "Superuser", roleId: "super-admin", roleName: "SuperAdmin" },
    orgUnits,
  });
  const nonSuperUserContext = (): AccessContext =>
    makeContext(NON_SUPER_ADMIN_PERMISSIONS, ["OU-S-001"]);
  const seedUsers = (repo: InMemoryUserAdminRepository) => {
    repo.users.set("owner-a", user("owner-a", ["OU-S-001"], "owner"));
    repo.users.set("owner-b", { ...user("owner-b", ["OU-S-001"], "owner"), disabled: true });
    repo.users.set("staff-a", user("staff-a", ["OU-S-001"], "field-staff"));
    repo.users.set("super-admin-user", user("super-admin-user", ["OU-S-001"], "super-admin"));
  };
  const newInvite = (id: string, roleId: string) => ({
    id,
    displayName: id,
    initialPassword: "initial",
    roleId,
    orgUnitIds: ["OU-S-001"],
  });

  it("invites a user into the Owner role", async () => {
    const repo = new InMemoryUserAdminRepository();
    const deps = makeDeps(repo, d1Roles());
    await expect(inviteUser(superUserContext(), deps, newInvite("new-owner", "owner"))).resolves.toMatchObject({
      id: "new-owner",
      roleId: "owner",
      disabled: false,
    });
    expect(await repo.get("new-owner")).toMatchObject({ roleId: "owner" });
  });

  it("disables an Owner while another active Owner remains", async () => {
    const repo = new InMemoryUserAdminRepository();
    seedUsers(repo);
    repo.users.set("owner-b", { ...user("owner-b", ["OU-S-001"], "owner"), disabled: false });
    const deps = makeDeps(repo, d1Roles());
    await expect(setDisabled(superUserContext(), deps, "owner-a", true)).resolves.toMatchObject({ disabled: true });
    expect((await repo.get("owner-a"))?.disabled).toBe(true);
  });

  it("enables a disabled Owner", async () => {
    const repo = new InMemoryUserAdminRepository();
    seedUsers(repo);
    const deps = makeDeps(repo, d1Roles());
    await expect(setDisabled(superUserContext(), deps, "owner-b", false)).resolves.toMatchObject({ disabled: false });
    expect((await repo.get("owner-b"))?.disabled).toBe(false);
  });

  it("changes a field-staff user to the Owner role", async () => {
    const repo = new InMemoryUserAdminRepository();
    seedUsers(repo);
    const deps = makeDeps(repo, d1Roles());
    await expect(changeUser(superUserContext(), deps, "staff-a", { roleId: "owner" })).resolves.toMatchObject({
      roleId: "owner",
    });
    expect((await repo.get("staff-a"))?.roleId).toBe("owner");
  });

  it("changes an Owner to another role while another active Owner remains", async () => {
    const repo = new InMemoryUserAdminRepository();
    seedUsers(repo);
    repo.users.set("owner-b", { ...user("owner-b", ["OU-S-001"], "owner"), disabled: false });
    const deps = makeDeps(repo, d1Roles());
    await expect(changeUser(superUserContext(), deps, "owner-a", { roleId: "field-staff" })).resolves.toMatchObject({
      roleId: "field-staff",
    });
    expect((await repo.get("owner-a"))?.roleId).toBe("field-staff");
  });

  it("disables a super-admin user", async () => {
    const repo = new InMemoryUserAdminRepository();
    seedUsers(repo);
    const deps = makeDeps(repo, d1Roles());
    await expect(setDisabled(superUserContext(), deps, "super-admin-user", true)).resolves.toMatchObject({
      disabled: true,
    });
  });

  it("rejects disabling the last valid Owner with the same ConflictError as before", async () => {
    const repo = new InMemoryUserAdminRepository();
    seedUsers(repo);
    const deps = makeDeps(repo, d1Roles());
    await expect(setDisabled(superUserContext(), deps, "owner-a", true)).rejects.toBeInstanceOf(ConflictError);
    await expect(changeUser(superUserContext(), deps, "owner-a", { roleId: "field-staff" })).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(await repo.get("owner-a")).toEqual(user("owner-a", ["OU-S-001"], "owner"));
  });

  it.each([
    { description: "invites a user into the Owner role", run: (ctx: AccessContext, deps: UserAdminDeps) => inviteUser(ctx, deps, newInvite("new-owner", "owner")) },
    { description: "changes a field-staff user to the Owner role", run: (ctx: AccessContext, deps: UserAdminDeps) => changeUser(ctx, deps, "staff-a", { roleId: "owner" }) },
    { description: "changes an Owner to another role", run: (ctx: AccessContext, deps: UserAdminDeps) => changeUser(ctx, deps, "owner-a", { roleId: "field-staff" }) },
    { description: "disables an Owner", run: (ctx: AccessContext, deps: UserAdminDeps) => setDisabled(ctx, deps, "owner-a", true) },
    { description: "enables a disabled Owner", run: (ctx: AccessContext, deps: UserAdminDeps) => setDisabled(ctx, deps, "owner-b", false) },
    { description: "invites a user into the SuperAdmin role", run: (ctx: AccessContext, deps: UserAdminDeps) => inviteUser(ctx, deps, newInvite("new-super", "super-admin")) },
    { description: "changes a field-staff user to the SuperAdmin role", run: (ctx: AccessContext, deps: UserAdminDeps) => changeUser(ctx, deps, "staff-a", { roleId: "super-admin" }) },
    { description: "disables a SuperAdmin user", run: (ctx: AccessContext, deps: UserAdminDeps) => setDisabled(ctx, deps, "super-admin-user", true) },
  ])("a non-super-admin actor gets ForbiddenError when it $description", async ({ run }) => {
    const repo = new InMemoryUserAdminRepository();
    seedUsers(repo);
    const deps = makeDeps(repo, d1Roles());
    const before = JSON.stringify([...repo.users.values()]);
    await expect(run(nonSuperUserContext(), deps)).rejects.toBeInstanceOf(ForbiddenError);
    expect(JSON.stringify([...repo.users.values()])).toBe(before);
  });
});
