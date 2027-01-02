/** @vitest-environment node */
import { describe, expect, it, vi } from "vitest";
import { MemoryAuthDeps } from "../server/adapter/memory/auth";
import { hashPassword } from "../server/domain/passwordHash";
import { loginUser } from "../server/usecases/auth";
import type { TenantDataExportPort } from "../server/usecases/tenantDataExport";
import { handleRequest } from "./handler";

const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);
const makeContext = async (roleId?: string, saasEnabled = true, tenantId: string | null = "T-A") => {
  const auth = new MemoryAuthDeps();
  if (tenantId) auth.addTenant({ id: tenantId, name: "Tenant A" });
  if (roleId) auth.addRole(roleId, roleId, []);
  await auth.users.upsert({ id: "staff", displayName: "担当者", passwordHash: await hashPassword("secret"), disabled: false, roleId, tenantId });
  const current = { auth, rateLimits: { disabledForLocalDevelopment: true }, assets: { fetch: async () => new Response("asset") }, now: () => new Date("2026-12-28T00:00:00.000Z"), saasEnabled };
  const login = await loginUser(auth, { userId: "staff", password: "secret" }, current.now());
  return { current, cookie: `session=${login!.sessionToken}` };
};
const exportPort = (tenant: { id: string; dataDeletedAt: string | null } | null): TenantDataExportPort => ({
  findTenant: vi.fn(async () => tenant),
  exportTenantRows: vi.fn(async () => ({ stores: [] })),
});

vi.mock("../server/domain/passwordHash", async () => (await import("../server/domain/passwordHash.testSupport")).fastPasswordHashModule);

describe("tenant export handler", () => {
  it("keeps the export path unknown when SaaS is disabled", async () => {
    const { current, cookie } = await makeContext("owner", false);
    const exportResponse = await handleRequest(request("/api/tenant/export", { headers: { cookie } }), current);
    const unknownResponse = await handleRequest(request("/api/does-not-exist", { headers: { cookie } }), current);
    expect([exportResponse.status, await exportResponse.text()]).toEqual([unknownResponse.status, await unknownResponse.text()]);
  });

  it.each([
    { description: "unauthenticated", roleId: undefined, expectedStatus: 401 },
    { description: "non-owner", roleId: "member", expectedStatus: 403 },
  ])("returns $expectedStatus for $description export requests", async ({ roleId, expectedStatus }) => {
    const { current, cookie } = await makeContext(roleId);
    const response = await handleRequest(request("/api/tenant/export", roleId ? { headers: { cookie } } : undefined), { ...current, tenantDataExport: exportPort(null) });
    expect(response.status).toBe(expectedStatus);
  });

  it.each([
    { description: "deleted tenant", tenantId: "T-A", tenantDataExport: exportPort({ id: "T-A", dataDeletedAt: "2026-12-27T00:00:00.000Z" }), expectedStatus: 404 },
    { description: "missing tenantDataExport port", tenantId: "T-A", tenantDataExport: undefined, expectedStatus: 500 },
    { description: "no tenant selected", tenantId: null, tenantDataExport: exportPort(null), expectedStatus: 400 },
  ])("returns $expectedStatus with a non-empty error for $description", async ({ tenantId, tenantDataExport, expectedStatus }) => {
    const { current, cookie } = await makeContext("owner", true, tenantId);
    if (tenantId === null) current.auth.addRole("owner", "owner", ["tenant-switching"]);
    const response = await handleRequest(request("/api/tenant/export", { headers: { cookie } }), { ...current, tenantDataExport });
    expect(response.status).toBe(expectedStatus);
    const body = await response.json() as { error?: unknown };
    expect(typeof body.error).toBe("string");
    expect(body.error).not.toBe("");
  });

  it("returns the owner export as an uncacheable attachment", async () => {
    const { current, cookie } = await makeContext("owner");
    const body = JSON.stringify({ tenantId: "T-A", exportedAt: "2026-12-28T00:00:00.000Z", tables: { stores: [] } });
    const response = await handleRequest(request("/api/tenant/export", { headers: { cookie } }), { ...current, tenantDataExport: exportPort({ id: "T-A", dataDeletedAt: null }) });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="tenant-export-T-A-20261228.json"');
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe(body);
  });
});
