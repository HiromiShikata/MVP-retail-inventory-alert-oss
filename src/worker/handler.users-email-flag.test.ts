/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryAuthDeps } from "../server/adapter/memory/auth";
import { hashPassword } from "../server/domain/passwordHash";
import type {
  ManagedUser,
  UserAdminDeps,
  UserAdminRepository,
} from "../server/usecases/users";
import { loginUser } from "../server/usecases/auth";
import { handleRequest } from "./handler";

const SAMPLE_TENANT_ID = "T-SAMPLE";
const tenantId = SAMPLE_TENANT_ID;
const rootUnit = {
  id: "OU-T-SAMPLE",
  tenantId,
  parentId: null,
  name: "株式会社サンプル",
  kind: "会社",
};

const request = (path: string, init?: RequestInit) =>
  new Request(`https://test.local${path}`, init);
const passwordHashPromise = hashPassword("secret");

class MemoryUserAdminRepository implements UserAdminRepository {
  readonly users = new Map<string, ManagedUser>();

  async list(tenant: string) {
    return [...this.users.values()].filter((user) => user.tenantId === tenant);
  }

  async get(id: string) {
    return this.users.get(id);
  }

  async save(user: ManagedUser) {
    this.users.set(user.id, user);
  }

  async delete(id: string) {
    this.users.delete(id);
  }
}

const setup = async (saasEnabled: boolean) => {
  const auth = new MemoryAuthDeps();
  auth.addRole("owner", "テナント管理者", ["user-management"]);
  auth.addRole("field-staff", "現場担当者", []);
  auth.addTenant({ id: tenantId, name: "株式会社サンプル" });
  auth.addOrgUnit(rootUnit);
  await auth.users.upsert({
    id: "admin",
    displayName: "管理者",
    passwordHash: await passwordHashPromise,
    disabled: false,
    roleId: "owner",
    tenantId,
  });
  auth.affiliate("admin", rootUnit.id);
  const users = new MemoryUserAdminRepository();
  const target: ManagedUser = {
    id: "existing-user",
    displayName: "既存利用者",
    tenantId,
    roleId: "field-staff",
    orgUnitIds: [rootUnit.id],
    disabled: false,
  };
  await users.save(target);
  const userAdmin: UserAdminDeps = {
    users,
    roles: {
      get: async (id) =>
        id === "owner"
          ? {
              id,
              tenantId: null,
              name: "テナント管理者",
              kind: "owner",
              permissions: ["user-management"],
            }
          : {
              id,
              tenantId,
              name: "現場担当者",
              kind: "custom",
              permissions: [],
            },
    },
    rolePermissions: async (id) => (id === "owner" ? ["user-management"] : []),
    hashPassword,
  };
  (auth as MemoryAuthDeps & { userAdmin: UserAdminDeps }).userAdmin = userAdmin;
  const login = await loginUser(
    auth,
    { userId: "admin", password: "secret" },
    new Date("2026-12-20T00:00:00.000Z"),
  );
  return {
    auth,
    users,
    requestHeaders: {
      cookie: `session=${login!.sessionToken}`,
      "content-type": "application/json",
    },
    context: {
      auth,
      assets: { fetch: async () => new Response("asset") },
      rateLimits: { disabledForLocalDevelopment: true },
      api: undefined,
      depsForTenant: () => {
        throw new Error("depsForTenant is not expected in this test");
      },
      now: () => new Date("2026-12-20T00:00:00.000Z"),
      saasEnabled,
    },
  };
};

describe.each([
  { saasEnabled: false, expectedEmail: undefined },
  { saasEnabled: true, expectedEmail: "new@example.com" },
])(
  "POST /api/users with saasEnabled=$saasEnabled",
  ({ saasEnabled, expectedEmail }) => {
    it("stores email only when SAAS_ENABLED is on", async () => {
      const current = await setup(saasEnabled);
      const response = await handleRequest(
        request("/api/users", {
          method: "POST",
          headers: current.requestHeaders,
          body: JSON.stringify({
            id: "new-user",
            displayName: "新利用者",
            initialPassword: "secret",
            roleId: "field-staff",
            orgUnitIds: [rootUnit.id],
            email: "new@example.com",
          }),
        }),
        current.context,
      );

      expect(response.status).toBe(201);
      expect((await current.users.get("new-user"))?.email).toBe(expectedEmail);
    });
  },
);

describe.each([
  { saasEnabled: false, expectedStatus: 400, expectedEmail: undefined },
  {
    saasEnabled: true,
    expectedStatus: 200,
    expectedEmail: "changed@example.com",
  },
])(
  "PATCH /api/users with saasEnabled=$saasEnabled",
  ({ saasEnabled, expectedStatus, expectedEmail }) => {
    it("accepts an email-only patch only when SAAS_ENABLED is on", async () => {
      const current = await setup(saasEnabled);
      const response = await handleRequest(
        request("/api/users/existing-user", {
          method: "PATCH",
          headers: current.requestHeaders,
          body: JSON.stringify({ email: "changed@example.com" }),
        }),
        current.context,
      );

      expect(response.status).toBe(expectedStatus);
      expect((await current.users.get("existing-user"))?.email).toBe(
        expectedEmail,
      );
    });
  },
);

it("clears a stored email when the PATCH request sends an empty email", async () => {
  const current = await setup(true);
  await current.users.save({
    ...(await current.users.get("existing-user"))!,
    email: "old@example.com",
  });
  const response = await handleRequest(
    request("/api/users/existing-user", {
      method: "PATCH",
      headers: current.requestHeaders,
      body: JSON.stringify({ email: "" }),
    }),
    current.context,
  );

  expect(response.status).toBe(200);
  expect(await response.json()).not.toHaveProperty("email");
  expect(await current.users.get("existing-user")).not.toHaveProperty("email");
});

it.each([
  {
    field: "roleId",
    value: "owner",
    email: "changed@example.com",
    expected: { roleId: "owner" },
  },
  {
    field: "orgUnitIds",
    value: [],
    email: "not-an-email",
    expected: { orgUnitIds: [] },
  },
  {
    field: "disabled",
    value: true,
    email: "changed@example.com",
    expected: { disabled: true },
  },
])(
  "ignores email when SAAS_ENABLED is off and $field changes",
  async ({ field, value, email, expected }) => {
    const current = await setup(false);
    const response = await handleRequest(
      request("/api/users/existing-user", {
        method: "PATCH",
        headers: current.requestHeaders,
        body: JSON.stringify({ [field]: value, email }),
      }),
      current.context,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).not.toHaveProperty("email");
    expect(await current.users.get("existing-user")).toMatchObject(expected);
    expect(await current.users.get("existing-user")).not.toHaveProperty(
      "email",
    );
  },
);

it("rejects an invalid email in a PATCH request", async () => {
  const current = await setup(true);
  const response = await handleRequest(
    request("/api/users/existing-user", {
      method: "PATCH",
      headers: current.requestHeaders,
      body: JSON.stringify({ email: "not-an-email" }),
    }),
    current.context,
  );

  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "不正なリクエストです" });
});
