/** @vitest-environment node */
import { describe, expect, it, vi } from "vitest";
import type { AccessContext } from "../../usecases/accessContext";
import type { ManagedUser, UserAdminDeps, UserAdminRepository } from "../../usecases/users";
import type { PermissionId } from "../../domain/permissions";
import { handleUsersApi } from "./users";

const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);
const jsonRequest = (path: string, method: string, body: unknown) => request(path, {
  method,
  body: JSON.stringify(body),
  headers: { "content-type": "application/json" },
});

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

const context: AccessContext = {
  user: { id: "caller", displayName: "Caller", roleId: "area-admin", roleName: "Area admin" },
  permissions: ["user-management", "user-management", "user-management", "user-management", "data-import"],
  tenantId: "A",
  visibleNodeIds: new Set(["X", "X1", "X1a", "X2"]),
  placement: null,
};

const makeDeps = (repo: InMemoryUserAdminRepository, roles = new Map<string, PermissionId[]>()): UserAdminDeps => ({
  users: repo,
  rolePermissions: async roleId => roles.get(roleId) ?? ["data-import"],
  roles: { get: async roleId => ({ id: roleId, tenantId: "A", name: roleId, kind: roleId === "owner" ? "owner" : "custom", permissions: roles.get(roleId) ?? ["data-import"] }) },
  hashPassword: async password => `hash:${password}`,
});

it("http: an unexpected error from the usecase returns 500 and is logged", async () => {
  const error = new Error("boom");
  const deps: UserAdminDeps = {
    users: {
      list: async () => { throw error; },
      get: async () => undefined,
      save: async () => undefined,
      delete: async () => undefined,
    },
    rolePermissions: async () => ["data-import"],
    roles: { get: async roleId => ({ id: roleId, tenantId: "A", name: roleId, kind: "custom", permissions: ["data-import"] }) },
    hashPassword: async password => `hash:${password}`,
  };
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

  try {
    const response = await handleUsersApi(request("/api/users"), context, deps);

    expect(response!.status).toBe(500);
    expect(await response!.json()).toEqual({ error: "サーバーでエラーが発生しました" });
    expect(consoleError).toHaveBeenCalledOnce();
  } finally {
    consoleError.mockRestore();
  }
});

const user = (id: string, orgUnitIds: string[], tenantId = "A"): ManagedUser => ({
  id,
  displayName: id,
  tenantId,
  roleId: "field-staff",
  orgUnitIds,
  disabled: false,
});

describe("user management HTTP API", () => {
  it("http: returns null for a path outside /api/users", async () => {
    const response = await handleUsersApi(request("/api/products"), context, makeDeps(new InMemoryUserAdminRepository()));

    expect(response).toBeNull();
  });

  it("http: POST creates a user inside scope with 201 and no password fields in the body", async () => {
    const repo = new InMemoryUserAdminRepository();
    const initialPassword = "initial-password";
    const response = await handleUsersApi(jsonRequest("/api/users", "POST", {
      id: "new-x2-user",
      displayName: "X2 user",
      initialPassword,
      roleId: "field-staff",
      orgUnitIds: ["X2"],
    }), context, makeDeps(repo));
    const body = await response!.json() as ManagedUser & { initialPassword?: string };

    expect(response!.status).toBe(201);
    expect(body).toEqual({ id: "new-x2-user", displayName: "X2 user", tenantId: "A", roleId: "field-staff", orgUnitIds: ["X2"], disabled: false });
    expect(body).not.toHaveProperty("passwordHash");
    expect(body).not.toHaveProperty("initialPassword");
    expect(await repo.get("new-x2-user")).toEqual({ ...body, passwordHash: `hash:${initialPassword}` });
  });

  it("http: POST with an affiliation outside scope returns 403 and stores nothing", async () => {
    const repo = new InMemoryUserAdminRepository();
    const response = await handleUsersApi(jsonRequest("/api/users", "POST", {
      id: "new-y-user", displayName: "Y user", initialPassword: "initial", roleId: "field-staff", orgUnitIds: ["Y"],
    }), context, makeDeps(repo));

    expect(response!.status).toBe(403);
    expect(await repo.get("new-y-user")).toBeUndefined();
  });

  it("http: POST with a role whose permissions the caller lacks returns 403", async () => {
    const repo = new InMemoryUserAdminRepository();
    const roles = new Map<string, PermissionId[]>([["store-admin", ["data-import", "organization-management"]]]);
    const response = await handleUsersApi(jsonRequest("/api/users", "POST", {
      id: "store-admin-user", displayName: "Store admin", initialPassword: "initial", roleId: "store-admin", orgUnitIds: ["X2"],
    }), context, makeDeps(repo, roles));

    expect(response!.status).toBe(403);
    expect(await repo.get("store-admin-user")).toBeUndefined();
  });

  it("http: POST with malformed JSON returns 400", async () => {
    const response = await handleUsersApi(request("/api/users", {
      method: "POST",
      body: "{ malformed",
      headers: { "content-type": "application/json" },
    }), context, makeDeps(new InMemoryUserAdminRepository()));

    expect(response!.status).toBe(400);
  });

  it("http: GET lists only tenant A users affiliated inside scope", async () => {
    const repo = new InMemoryUserAdminRepository();
    await repo.save(user("visible-user", ["X1"]));
    await repo.save(user("outside-user", ["Y"]));
    await repo.save(user("tenant-b-user", ["Z"], "B"));

    const response = await handleUsersApi(request("/api/users"), context, makeDeps(repo));

    expect(response!.status).toBe(200);
    expect(await response!.json()).toEqual([user("visible-user", ["X1"])]);
  });

  it("http: GET /api/users returns 403 without a user-management permission", async () => {
    const callerWithoutUserManagementPermission: AccessContext = {
      ...context,
      permissions: ["data-import"],
    };

    const response = await handleUsersApi(
      request("/api/users"),
      callerWithoutUserManagementPermission,
      makeDeps(new InMemoryUserAdminRepository()),
    );

    expect(response!.status).toBe(403);
  });

  it("http: PATCH on a tenant B user id returns 404", async () => {
    const repo = new InMemoryUserAdminRepository();
    await repo.save(user("tenant-b-user", ["X1"], "B"));

    const response = await handleUsersApi(jsonRequest("/api/users/tenant-b-user", "PATCH", { roleId: "field-staff" }), context, makeDeps(repo));

    expect(response!.status).toBe(404);
  });

  it("http: PATCH on a user affiliated to Y returns 403 and leaves the user unchanged", async () => {
    const repo = new InMemoryUserAdminRepository();
    const original = user("outside-user", ["Y"]);
    await repo.save(original);

    const response = await handleUsersApi(jsonRequest("/api/users/outside-user", "PATCH", { orgUnitIds: ["X2"] }), context, makeDeps(repo));

    expect(response!.status).toBe(403);
    expect(await repo.get("outside-user")).toEqual(original);
  });

  it("http: PATCH disables an in-scope user and keeps the row", async () => {
    const repo = new InMemoryUserAdminRepository();
    await repo.save(user("visible-user", ["X1"]));
    const response = await handleUsersApi(jsonRequest("/api/users/visible-user", "PATCH", { disabled: true }), context, makeDeps(repo));
    expect(response!.status).toBe(200);
    expect((await repo.get("visible-user"))?.disabled).toBe(true);
  });

  it("case 24: the last tenant admin of a tenant can be neither deleted nor have its role changed", async () => {
    const repo = new InMemoryUserAdminRepository();
    const roles = new Map<string, PermissionId[]>([
      ["owner", ["data-import"]],
      ["field-staff", ["data-import"]],
    ]);
    const lastAdmin: ManagedUser = { ...user("ADMIN-LAST", ["X1"]), roleId: "owner" };
    await repo.save(lastAdmin);

    const disableLast = await handleUsersApi(jsonRequest("/api/users/ADMIN-LAST", "PATCH", { disabled: true }), context, makeDeps(repo, roles));
    expect(disableLast!.status).toBe(409);
    expect(await repo.get("ADMIN-LAST")).toEqual(lastAdmin);

    const changeLastRole = await handleUsersApi(
      jsonRequest("/api/users/ADMIN-LAST", "PATCH", { roleId: "field-staff" }),
      context,
      makeDeps(repo, roles),
    );
    expect(changeLastRole!.status).toBe(409);
    expect((await repo.get("ADMIN-LAST"))?.roleId).toBe("owner");

    await repo.save({ ...user("ADMIN-SECOND", ["X2"]), roleId: "owner" });
    const disableWithAnotherOwner = await handleUsersApi(
      jsonRequest("/api/users/ADMIN-LAST", "PATCH", { disabled: true }),
      context,
      makeDeps(repo, roles),
    );
    expect(disableWithAnotherOwner!.status).toBe(200);
  });

  it("http: PATCH disabling a user affiliated to Y returns 403", async () => {
    const repo = new InMemoryUserAdminRepository();
    await repo.save(user("outside-user", ["Y"]));
    const response = await handleUsersApi(jsonRequest("/api/users/outside-user", "PATCH", { disabled: true }), context, makeDeps(repo));
    expect(response!.status).toBe(403);
  });

  it("http: POST with an existing id returns 409 and stores nothing new", async () => {
    const repo = new InMemoryUserAdminRepository();
    const existing = user("existing-http-user", ["Y"], "B");
    await repo.save(existing);

    const response = await handleUsersApi(jsonRequest("/api/users", "POST", {
      id: existing.id,
      displayName: "Replacement user",
      initialPassword: "initial",
      roleId: "field-staff",
      orgUnitIds: ["X2"],
    }), context, makeDeps(repo));

    expect(response!.status).toBe(409);
    expect(await repo.get(existing.id)).toEqual(existing);
  });
});
