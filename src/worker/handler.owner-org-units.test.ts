/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryAuthDeps } from "../server/adapter/memory/auth";
import { hashPassword } from "../server/domain/passwordHash";
import { loginUser } from "../server/usecases/auth";
import { handleRequest } from "./handler";

const tenantId = "T-SAMPLE";
const rootUnit = {
  id: "OU-T-SAMPLE",
  tenantId,
  parentId: null,
  name: "株式会社サンプル",
  kind: "会社",
};
const childUnit = {
  id: "OU-T-SAMPLE-STORE",
  tenantId,
  parentId: rootUnit.id,
  name: "SAMPLE本店",
  kind: "店舗",
};

const request = (path: string, init?: RequestInit) =>
  new Request(`https://test.local${path}`, init);

const signedInRequest = async (
  roleId: "owner" | "field-staff",
  affiliateOwner = false,
) => {
  const auth = new MemoryAuthDeps();
  auth.addRole("owner", "テナント管理者", ["organization-management"]);
  auth.addRole("field-staff", "現場担当者", []);
  auth.addTenant({ id: tenantId, name: "株式会社サンプル" });
  auth.addOrgUnit(rootUnit);
  auth.addOrgUnit(childUnit);
  const userId = `${roleId}-user`;
  await auth.users.upsert({
    id: userId,
    displayName: roleId,
    passwordHash: await hashPassword("secret"),
    disabled: false,
    roleId,
    tenantId,
  });
  if (roleId === "field-staff" || affiliateOwner)
    auth.affiliate(userId, childUnit.id);
  const login = await loginUser(
    auth,
    { userId, password: "secret" },
    new Date("2026-12-20T00:00:00.000Z"),
  );
  return {
    auth,
    request: request("/api/org-units", {
      headers: { cookie: `session=${login!.sessionToken}` },
    }),
  };
};

describe("GET /api/org-units", () => {
  it("returns every tenant unit to an owner without an org-unit affiliation", async () => {
    const current = await signedInRequest("owner");

    const response = await handleRequest(current.request, {
      auth: current.auth,
      rateLimits: { disabledForLocalDevelopment: true },
      assets: { fetch: async () => new Response("asset") },
      api: undefined,
      depsForTenant: () => {
        throw new Error("depsForTenant is not expected in this test");
      },
      now: () => new Date("2026-12-20T00:00:00.000Z"),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([rootUnit, childUnit]);
  });

  it("returns every tenant unit to an owner affiliated with the child unit", async () => {
    const current = await signedInRequest("owner", true);

    const response = await handleRequest(current.request, {
      auth: current.auth,
      rateLimits: { disabledForLocalDevelopment: true },
      assets: { fetch: async () => new Response("asset") },
      api: undefined,
      depsForTenant: () => {
        throw new Error("depsForTenant is not expected in this test");
      },
      now: () => new Date("2026-12-20T00:00:00.000Z"),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([rootUnit, childUnit]);
  });

  it("returns only visible units to field staff", async () => {
    const current = await signedInRequest("field-staff");

    const response = await handleRequest(current.request, {
      auth: current.auth,
      rateLimits: { disabledForLocalDevelopment: true },
      assets: { fetch: async () => new Response("asset") },
      api: undefined,
      depsForTenant: () => {
        throw new Error("depsForTenant is not expected in this test");
      },
      now: () => new Date("2026-12-20T00:00:00.000Z"),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([childUnit]);
  });
});
