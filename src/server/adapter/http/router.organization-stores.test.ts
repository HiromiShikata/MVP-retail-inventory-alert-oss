import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../memory";
import { handleApi } from "./router";
import { scopeDeps } from "./scopedDeps";
import type { AccessContext } from "../../usecases/accessContext";

const request = (path: string): Request => new Request(`https://test.local${path}`);

const access = (permissions: AccessContext["permissions"], includeHiddenUnlinkedStore = false): AccessContext => ({
  user: { id: "manager", displayName: "Manager", roleId: "manager", roleName: "Manager" },
  permissions,
  tenantId: "A",
  visibleNodeIds: new Set(["OU-VISIBLE"]),
  placement: {
    storeNodeIds: new Map([
      ["S-LINKED", "OU-VISIBLE"],
      ...(includeHiddenUnlinkedStore ? [["S-UNLINKED", "OU-HIDDEN"] as [string, string]] : []),
    ]),
    departmentNodeIds: new Map(),
  },
});

const ownerAccess = (permissions: AccessContext["permissions"]): AccessContext => ({
  ...access(permissions),
  user: { id: "owner", displayName: "Owner", roleId: "owner", roleName: "Owner" },
});

const seeded = () => {
  const raw = new MemoryDeps("A");
  raw.storesData.length = 0;
  raw.storesData.push(
    { id: "S-LINKED", name: "Linked store", code: "STORE-LINKED", departments: [] },
    { id: "S-UNLINKED", name: "Unlinked store", code: "STORE-UNLINKED", departments: [] },
  );
  raw.storeOrgUnitsData.push({ storeId: "S-LINKED", orgUnitId: "OU-VISIBLE" });
  raw.orgUnitsData.push({ id: "OU-VISIBLE", tenantId: "A", parentId: null, name: "Visible organization", kind: "店舗" });
  return raw;
};

describe("GET /api/stores?scope=organization", () => {
  it("includes visible linked stores and unlinked stores for organization management", async () => {
    const response = await handleApi(
      request("/api/stores?scope=organization"),
      scopeDeps(seeded(), ownerAccess(["organization-management"])),
    );

    expect(response.status).toBe(200);
    const stores = await response.json() as Array<{ id: string; orgUnitId?: string | null }>;
    expect(stores).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "S-LINKED", orgUnitId: "OU-VISIBLE" }),
      expect.objectContaining({ id: "S-UNLINKED", orgUnitId: null }),
    ]));
  });

  it("hides unlinked stores from organization management below the owner", async () => {
    const response = await handleApi(
      request("/api/stores?scope=organization"),
      scopeDeps(seeded(), access(["organization-management"])),
    );

    expect(response.status).toBe(200);
    const stores = await response.json() as Array<{ id: string }>;
    expect(stores.map((store) => store.id)).toEqual(["S-LINKED"]);
  });

  it("rejects organization scope without organization-management", async () => {
    const response = await handleApi(
      request("/api/stores?scope=organization"),
      scopeDeps(seeded(), access([])),
    );

    expect(response.status).toBe(403);
  });

  it("keeps the plain store list restricted to visible linked stores", async () => {
    const response = await handleApi(
      request("/api/stores"),
      scopeDeps(seeded(), access(["organization-management"], true)),
    );

    expect(response.status).toBe(200);
    const stores = await response.json() as Array<{ id: string }>;
    expect(stores.map((store) => store.id)).toEqual(["S-LINKED"]);
  });
});
