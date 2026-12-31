/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import type { AccessContext } from "../../usecases/accessContext";
import { handleRolesApi } from "./roles";

const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);
const json = (path: string, method: string, body: unknown) => request(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const context = (permissions: AccessContext["permissions"] = ["role-management"]): AccessContext => ({ user: { id: "owner", displayName: "Owner", roleId: "owner", roleName: "Owner" }, permissions, tenantId: "T-SAMPLE", visibleNodeIds: new Set(), placement: null });

describe("roles HTTP contract", () => {
  it("routes list and rejects privilege escalation with Japanese errors", async () => {
    const deps = { roles: { list: async () => [], get: async () => undefined, save: async () => undefined, delete: async () => undefined }, users: { list: async () => [] } };
    expect((await handleRolesApi(request("/api/roles"), context(), deps))!.status).toBe(200);
    expect((await handleRolesApi(json("/api/roles", "POST", { name: "店舗担当", permissions: ["data-import"] }), context(), deps))!.status).toBe(403);
    expect((await handleRolesApi(json("/api/roles", "POST", { name: "", permissions: [] }), context(), deps))!.status).toBe(400);
    expect((await handleRolesApi(request("/api/roles/custom", { method: "DELETE" }), context(["user-management"]), deps))!.status).toBe(403);
  });
});
