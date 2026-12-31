/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { handleRequest } from "../../../worker/handler";
import { MemoryAuthDeps } from "../memory/auth";
import { MemoryDeps } from "../memory";
import { hashPassword } from "../../domain/passwordHash";
import { loginUser } from "../../usecases/auth";
import type { PermissionId } from "../../domain/permissions";
import type { Role } from "../../domain/role";
import type { ManagedUser } from "../../usecases/users";

const tenantId = "T-SAMPLE";
const rootUnit = { id: "OU-T-SAMPLE", tenantId, parentId: null, name: "株式会社サンプル", kind: "会社" };
const now = new Date("2026-12-20T00:00:00.000Z");

const signedIn = async (roleId: string, permissions: PermissionId[]) => {
  const auth = new MemoryAuthDeps();
  auth.addRole(roleId, roleId, permissions);
  auth.addTenant({ id: tenantId, name: "株式会社サンプル" });
  auth.addOrgUnit(rootUnit);
  const userId = `${roleId}-user`;
  await auth.users.upsert({
    id: userId,
    displayName: roleId,
    passwordHash: await hashPassword("secret"),
    disabled: false,
    roleId,
    tenantId,
  });
  const login = await loginUser(auth, { userId, password: "secret" }, now);
  const deps = new MemoryDeps(tenantId);
  deps.orgUnitsData.push(rootUnit);
  return { auth, deps, cookie: `session=${login!.sessionToken}` };
};

const send = (
  session: Awaited<ReturnType<typeof signedIn>>,
  path: string,
  init: RequestInit = {},
  options: { saasEnabled?: boolean } = { saasEnabled: true },
) =>
  handleRequest(new Request(`https://test.local${path}`, { ...init, headers: { cookie: session.cookie, ...(init.headers ?? {}) } }), {
    auth: session.auth,
    rateLimits: { disabledForLocalDevelopment: true },
    assets: { fetch: async () => new Response("asset") },
    depsForTenant: () => session.deps,
    now: () => now,
    ...options,
  });

const createOrgUnit = (session: Awaited<ReturnType<typeof signedIn>>, name: string) =>
  send(session, "/api/org-units", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ parentId: rootUnit.id, name, kind: "店舗" }),
  });

describe("GET /api/audit-logs feature gate", () => {
  it.each([
    { options: {}, description: "when saasEnabled is not given" },
    { options: { saasEnabled: false }, description: "when saasEnabled is false" },
  ])("returns 404 to a user holding audit-log-viewing $description", async ({ options }) => {
    const owner = await signedIn("owner", ["organization-management", "audit-log-viewing"]);

    const response = await send(owner, "/api/audit-logs", {}, options);

    expect(response.status).toBe(404);
  });
});

describe("GET /api/audit-logs", () => {
  it("returns 200 with items and total containing the organization change just recorded", async () => {
    const owner = await signedIn("owner", ["organization-management", "audit-log-viewing"]);
    const created = await createOrgUnit(owner, "SAMPLE本店");
    const unit = (await created.json()) as { id: string };

    const response = await send(owner, "/api/audit-logs");

    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: unknown[]; total: number; actors: unknown[]; kinds: string[] };
    expect(body.total).toBeGreaterThanOrEqual(1);
    expect(body.actors).toEqual([{ userId: "owner-user", name: "owner" }]);
    expect(body.kinds).toEqual(["organization"]);
    expect(body.items).toContainEqual(
      expect.objectContaining({ kind: "organization", target: unit.id, actorUserId: "owner-user", actorName: "owner" }),
    );
  });

  it("keeps actors and kinds tenant-wide when item filters are applied", async () => {
    const owner = await signedIn("owner", ["organization-management", "audit-log-viewing"]);
    await createOrgUnit(owner, "SAMPLE本店");

    const response = await send(owner, "/api/audit-logs?kind=user&limit=1");

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      items: [],
      total: 0,
      actors: [{ userId: "owner-user", name: "owner" }],
      kinds: ["organization"],
    });
  });

  it("applies kind, target, limit and offset query parameters", async () => {
    const owner = await signedIn("owner", ["organization-management", "audit-log-viewing"]);
    const first = (await (await createOrgUnit(owner, "SAMPLE一号店")).json()) as { id: string };
    const second = (await (await createOrgUnit(owner, "SAMPLE二号店")).json()) as { id: string };
    const cases: Array<{ query: string; itemTargets: string[]; total: number }> = [
      { query: "?kind=organization", itemTargets: [second.id, first.id], total: 2 },
      { query: "?kind=user", itemTargets: [], total: 0 },
      { query: `?target=${first.id}`, itemTargets: [first.id], total: 1 },
      { query: "?target=SAMPLE一号", itemTargets: [first.id], total: 1 },
      { query: "?target=OU-NOT-RECORDED", itemTargets: [], total: 0 },
      { query: "?kind=organization&limit=1", itemTargets: [second.id], total: 2 },
      { query: "?kind=organization&offset=1&limit=1", itemTargets: [first.id], total: 2 },
    ];

    for (const testCase of cases) {
      const response = await send(owner, `/api/audit-logs${testCase.query}`);
      expect(response.status, testCase.query).toBe(200);
      const body = (await response.json()) as { items: Array<{ target: string }>; total: number };
      expect(body.items.map((item) => item.target), testCase.query).toEqual(testCase.itemTargets);
      expect(body.total, testCase.query).toBe(testCase.total);
    }
  });

  it("records an organization move with the Owner as actor", async () => {
    const owner = await signedIn("owner", ["organization-management", "audit-log-viewing"]);
    const parent = (await (await createOrgUnit(owner, "SAMPLE本館")).json()) as { id: string };
    const moved = (await (await createOrgUnit(owner, "SAMPLE別館")).json()) as { id: string };

    const move = await send(owner, `/api/org-units/${moved.id}/parent`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ parentId: parent.id }),
    });
    expect(move.status).toBe(200);

    const response = await send(owner, `/api/audit-logs?kind=organization&target=${moved.id}`);
    const body = (await response.json()) as { items: unknown[]; total: number };
    expect(response.status).toBe(200);
    expect(body.items).toContainEqual(
      expect.objectContaining({ kind: "organization", target: moved.id, actorUserId: "owner-user" }),
    );
  });

  it("returns 403 with a Japanese error body to a user without audit-log-viewing", async () => {
    const staff = await signedIn("field-staff", []);

    const response = await send(staff, "/api/audit-logs");

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "権限がありません" });
  });
});

describe("/api/auth/me audit-log availability", () => {
  it.each([
    { options: { saasEnabled: true }, available: true },
    { options: { saasEnabled: false }, available: false },
  ])("exposes auditLogAvailable only when SAAS_ENABLED is $available", async ({ options, available }) => {
    const owner = await signedIn("owner", ["organization-management", "audit-log-viewing"]);
    const response = await send(owner, "/api/auth/me", {}, options);
    const body = await response.json() as Record<string, unknown>;

    expect(response.status).toBe(200);
    if (available) expect(body).toHaveProperty("auditLogAvailable", true);
    else expect(body).not.toHaveProperty("auditLogAvailable");
    if (!available) expect(body.permissions).not.toContain("audit-log-viewing");
  });

  it("does not append a login audit row while SAAS_ENABLED is off", async () => {
    const memory = new MemoryDeps(tenantId);
    const auth = new MemoryAuthDeps();
    auth.addTenant({ id: tenantId, name: "株式会社サンプル" });
    await auth.users.upsert({
      id: "flag-off-user",
      displayName: "Flag off user",
      passwordHash: await hashPassword("secret"),
      disabled: false,
      roleId: "field-staff",
      tenantId,
    });
    Object.assign(auth, { actions: memory.actions });

    const response = await handleRequest(new Request("https://test.local/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: "flag-off-user", password: "secret" }),
    }), {
      auth,
      rateLimits: { disabledForLocalDevelopment: true },
      assets: { fetch: async () => new Response("asset") },
      now: () => now,
      saasEnabled: false,
    });

    expect(response.status).toBe(200);
    expect(await memory.actions.list(50)).toEqual([]);
  });
});

describe("flag-off administration audit behavior", () => {
  it("preserves stored audit-log-viewing grants, hides them from role output, and appends no admin rows", async () => {
    const owner = await signedIn("owner", [
      "user-management",
      "role-management",
      "organization-management",
      "audit-log-viewing",
    ]);
    owner.auth.affiliate("owner-user", rootUnit.id);
    const roles: Role[] = [{
      id: "custom-audit-role",
      tenantId,
      name: "監査担当",
      kind: "custom",
      permissions: ["audit-log-viewing"],
    }];
    const users: ManagedUser[] = [{
      id: "managed-user",
      displayName: "管理対象",
      tenantId,
      roleId: "custom-audit-role",
      orgUnitIds: [rootUnit.id],
      disabled: false,
    }];
    Object.assign(owner.auth, {
      roleAdmin: {
        roles: {
          list: async () => roles,
          get: async (id: string) => roles.find((role) => role.id === id),
          save: async (role: Role) => {
            const index = roles.findIndex((current) => current.id === role.id);
            if (index >= 0) roles[index] = role;
            else roles.push(role);
          },
          delete: async (id: string) => {
            const index = roles.findIndex((role) => role.id === id);
            if (index >= 0) roles.splice(index, 1);
          },
        },
        users: { list: async () => users },
        actions: owner.deps.actions,
      },
      userAdmin: {
        users: {
          list: async () => users,
          get: async (id: string) => users.find((user) => user.id === id),
          save: async (user: ManagedUser) => users.push(user),
        },
        rolePermissions: async () => [],
        hashPassword,
        actions: owner.deps.actions,
      },
    });

    const request = (path: string, init: RequestInit = {}) =>
      send(owner, path, init, { saasEnabled: false });
    const list = await request("/api/roles");
    expect(list.status).toBe(200);
    expect((await list.json()) as Array<{ permissions: string[] }>).toEqual([
      expect.objectContaining({ permissions: [] }),
    ]);

    const created = await request("/api/roles", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "新監査役", permissions: ["audit-log-viewing"] }),
    });
    expect(created.status).toBe(201);
    expect((await created.json() as Role).permissions).not.toContain("audit-log-viewing");

    const updated = await request("/api/roles/custom-audit-role", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "監査担当更新", permissions: [] }),
    });
    expect(updated.status).toBe(200);
    expect((await updated.json() as Role).permissions).toContain("audit-log-viewing");

    const invited = await request("/api/users", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "invited-user", displayName: "招待", initialPassword: "secret", roleId: "custom-audit-role", orgUnitIds: [rootUnit.id] }),
    });
    expect(invited.status).toBe(201);
    const changed = await request("/api/users/managed-user", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ disabled: true }),
    });
    expect(changed.status).toBe(200);
    const createdUnit = await request("/api/org-units", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ parentId: rootUnit.id, name: "Flag off unit", kind: "店舗" }),
    });
    expect(createdUnit.status).toBe(201);
    const unit = await createdUnit.json() as { id: string };
    const deletedUnit = await request(`/api/org-units/${unit.id}`, { method: "DELETE" });
    expect(deletedUnit.status).toBe(204);
    expect(await owner.deps.actions.list(50)).toEqual([]);
  });
});
