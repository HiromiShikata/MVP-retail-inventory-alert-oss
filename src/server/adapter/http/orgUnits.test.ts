/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../memory";
import { handleApi } from "./router";
import { scopeDeps } from "./scopedDeps";
import type { AccessContext } from "../../usecases/accessContext";
import type { OrgUnit } from "../../domain/orgTree";

const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);
const json = (value: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(value), headers: { "content-type": "application/json" } });
const patch = (value: unknown): RequestInit => ({ method: "PATCH", body: JSON.stringify(value), headers: { "content-type": "application/json" } });
const put = (value: unknown): RequestInit => ({ method: "PUT", body: JSON.stringify(value), headers: { "content-type": "application/json" } });

const units: OrgUnit[] = [
  { id: "R", tenantId: "A", parentId: null, name: "Root", kind: "company" },
  { id: "X", tenantId: "A", parentId: "R", name: "X", kind: "store" },
  { id: "X1", tenantId: "A", parentId: "X", name: "X1", kind: "department" },
  { id: "X1a", tenantId: "A", parentId: "X1", name: "X1a", kind: "group" },
  { id: "X2", tenantId: "A", parentId: "X", name: "X2", kind: "任意" },
  { id: "Y", tenantId: "A", parentId: "R", name: "Y", kind: "store" },
  { id: "Y1", tenantId: "A", parentId: "Y", name: "Y1", kind: "department" },
  { id: "S", tenantId: "B", parentId: null, name: "S", kind: "company" },
  { id: "S1", tenantId: "B", parentId: "S", name: "S1", kind: "store" },
];

const access = (visibleNodeIds: string[] = ["X", "X1", "X1a", "X2"], permissions: AccessContext["permissions"] = ["organization-management", "organization-management"]): AccessContext => ({
  user: { id: "manager", displayName: "Manager", roleId: "scoped-admin", roleName: "Scoped admin" },
  permissions,
  tenantId: "A",
  visibleNodeIds: new Set(visibleNodeIds),
  placement: { storeNodeIds: new Map(), departmentNodeIds: new Map() },
});

const seeded = (context = access()) => {
  const deps = new MemoryDeps("A");
  deps.orgUnitsData.push(...units.map(unit => ({ ...unit })));
  return { deps: scopeDeps(deps, context), raw: deps };
};

const responseBody = async (response: Response) => await response.json() as Record<string, unknown>;

describe("org unit management", () => {
  it("creates an org unit below an in-scope parent and stores the created node", async () => {
    const { deps, raw } = seeded();
    const response = await handleApi(request("/api/org-units", json({ parentId: "X", name: "New node", kind: "任意" })), deps);
    const body = await responseBody(response);
    expect(response.status).toBe(201);
    expect(body).toMatchObject({ tenantId: "A", parentId: "X", name: "New node", kind: "任意" });
    expect(raw.orgUnitsData).toContainEqual(expect.objectContaining({ id: body.id, parentId: "X", name: "New node", kind: "任意" }));
  });

  it("POST rejects a blank or non-string name or kind with 400 and creates no node", async () => {
    const cases = [
      { name: "blank name", payload: { name: "", kind: "store" }, status: 400 },
      { name: "whitespace-only name", payload: { name: "   ", kind: "store" }, status: 400 },
      { name: "blank kind", payload: { name: "New node", kind: "" }, status: 400 },
      { name: "whitespace-only kind", payload: { name: "New node", kind: "   " }, status: 400 },
      { name: "valid name and kind", payload: { name: "New node", kind: "store" }, status: 201 },
    ];

    for (const testCase of cases) {
      const { deps, raw } = seeded();
      const seededOrgUnitsLength = raw.orgUnitsData.length;
      const response = await handleApi(request("/api/org-units", json({ parentId: "X", ...testCase.payload })), deps);
      expect(response.status, testCase.name).toBe(testCase.status);
      if (testCase.status === 400) {
        expect(raw.orgUnitsData).toHaveLength(seededOrgUnitsLength);
      }
    }
  });

  it("rejects create without permission, outside scope, and across tenants", async () => {
    const cases = [
      { name: "missing permission", context: access(undefined, []), parentId: "X", status: 403 },
      { name: "outside scope", context: access(["X"]), parentId: "Y", status: 403 },
      { name: "other tenant", context: access(), parentId: "S", status: 404 },
    ];
    for (const testCase of cases) {
      const { deps } = seeded(testCase.context);
      const response = await handleApi(request("/api/org-units", json({ parentId: testCase.parentId, name: testCase.name, kind: "node" })), deps);
      expect(response.status, testCase.name).toBe(testCase.status);
    }
  });

  it("renames an in-scope node and rejects invalid or inaccessible targets", async () => {
    const { deps, raw } = seeded();
    const response = await handleApi(request("/api/org-units/X", patch({ name: "Renamed", kind: "部署" })), deps);
    expect(response.status).toBe(200);
    expect(raw.orgUnitsData.find(unit => unit.id === "X")).toMatchObject({ name: "Renamed", kind: "部署" });

    const invalid = await handleApi(request("/api/org-units/X", patch({ name: " ", kind: "部署" })), deps);
    const outside = await handleApi(request("/api/org-units/Y", patch({ name: "No", kind: "部署" })), deps);
    const otherTenant = await handleApi(request("/api/org-units/S", patch({ name: "No", kind: "部署" })), deps);
    expect(invalid.status).toBe(400);
    expect(outside.status).toBe(403);
    expect(otherTenant.status).toBe(404);
  });

  it("moves a node between in-scope parents and persists the parent", async () => {
    const { deps, raw } = seeded(access(["X", "X1", "X1a", "X2", "Y", "Y1"]));
    const response = await handleApi(request("/api/org-units/X2/parent", patch({ parentId: "Y" })), deps);
    expect(response.status).toBe(200);
    expect(raw.orgUnitsData.find(unit => unit.id === "X2")?.parentId).toBe("Y");
  });

  it("rejects a move when either node is outside scope or another tenant", async () => {
    const cases = [
      { id: "X", parentId: "Y", context: access(["X", "X1", "X1a", "X2"]), status: 403 },
      { id: "Y", parentId: "X", context: access(["X", "X1", "X1a", "X2"]), status: 403 },
      { id: "X", parentId: "S", context: access(), status: 404 },
      { id: "S", parentId: "X", context: access(), status: 404 },
    ];
    for (const testCase of cases) {
      const { deps } = seeded(testCase.context);
      const response = await handleApi(request(`/api/org-units/${testCase.id}/parent`, patch({ parentId: testCase.parentId })), deps);
      expect(response.status).toBe(testCase.status);
    }
  });

  it("move a node under its own descendant is rejected with 409", async () => {
    const { deps, raw } = seeded();
    const response = await handleApi(request("/api/org-units/X/parent", patch({ parentId: "X1a" })), deps);
    expect(response.status).toBe(409);
    expect(raw.orgUnitsData.find(unit => unit.id === "X")?.parentId).toBe("R");
  });

  it("writes settings only with settings permission and within scope", async () => {
    const { deps, raw } = seeded();
    const response = await handleApi(request("/api/org-units/X/settings/reorder-point", put({ value: "12" })), deps);
    expect(response.status).toBe(200);
    expect(raw.orgUnitSettingsData).toContainEqual({ orgUnitId: "X", key: "reorder-point", value: "12" });

    const missingPermission = await handleApi(request("/api/org-units/X/settings/reorder-point", put({ value: "13" })), seeded(access(undefined, [])).deps);
    const outside = await handleApi(request("/api/org-units/Y/settings/reorder-point", put({ value: "13" })), deps);
    const otherTenant = await handleApi(request("/api/org-units/S/settings/reorder-point", put({ value: "13" })), deps);
    const invalid = await handleApi(request("/api/org-units/X/settings/reorder-point", put({ value: " " })), deps);
    expect(missingPermission.status).toBe(403);
    expect(outside.status).toBe(403);
    expect(otherTenant.status).toBe(404);
    expect(invalid.status).toBe(400);
  });

  it("case 23: 子か所属がある節点の削除は拒否する", async () => {
    const cases = [
      { id: "X", memberships: [], status: 409, remaining: "X" },
      { id: "X1a", memberships: [{ userId: "member", orgUnitId: "X1a" }], status: 409, remaining: "X1a" },
      { id: "X2", memberships: [], status: 204, remaining: undefined },
    ];
    for (const testCase of cases) {
      const { deps, raw } = seeded();
      raw.membershipsData.push(...testCase.memberships);
      const response = await handleApi(request(`/api/org-units/${testCase.id}`, { method: "DELETE" }), deps);
      expect(response.status).toBe(testCase.status);
      expect(raw.orgUnitsData.some(unit => unit.id === testCase.id)).toBe(testCase.remaining !== undefined);
    }
  });

  it("DELETE on a sub-path does not delete the node", async () => {
    const { deps, raw } = seeded();
    const response = await handleApi(request("/api/org-units/X2/settings/reorder-point", { method: "DELETE" }), deps);
    expect(raw.orgUnitsData.some(unit => unit.id === "X2")).toBe(true);
    expect(response.status).not.toBe(204);
  });
});
