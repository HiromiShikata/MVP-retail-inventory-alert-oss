import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../memory";
import { handleApi } from "./router";
import { scopeDeps } from "./scopedDeps";
import type { AccessContext } from "../../usecases/accessContext";

const request = (path: string, value: unknown): Request => new Request(`https://test.local${path}`, {
  method: "PUT",
  body: JSON.stringify(value),
  headers: { "content-type": "application/json" },
});

const access = (permissions: AccessContext["permissions"]): AccessContext => ({
  user: { id: "manager", displayName: "Manager", roleId: "manager", roleName: "Manager" },
  permissions,
  tenantId: "A",
  visibleNodeIds: new Set(["OU-A", "OU-B"]),
  placement: { storeNodeIds: new Map([["S-NEW", "OU-A"]]), departmentNodeIds: new Map() },
});

const seeded = () => {
  const raw = new MemoryDeps("A");
  raw.storesData.length = 0;
  raw.storesData.push({ id: "S-NEW", name: "新店舗", code: "STORE-NEW", departments: [] });
  raw.orgUnitsData.push(
    { id: "OU-A", tenantId: "A", parentId: null, name: "A組織", kind: "店舗" },
    { id: "OU-B", tenantId: "A", parentId: null, name: "B組織", kind: "店舗" },
  );
  const links = new Map<string, string>();
  const stores = raw.stores as typeof raw.stores & {
    setOrgUnit: (storeId: string, orgUnitId: string) => Promise<void>;
    listWithOrgUnit: () => Promise<Array<(typeof raw.storesData)[number] & { orgUnitId: string | null }>>;
  };
  stores.setOrgUnit = async (storeId, orgUnitId) => { links.set(storeId, orgUnitId); };
  stores.listWithOrgUnit = async () => raw.storesData.map((store) => ({ ...store, orgUnitId: links.get(store.id) ?? null }));
  return { raw, deps: scopeDeps(raw, access(["organization-management"])), links };
};

describe("store org-unit linking route", () => {
  it("links a store and returns the store and org unit ids", async () => {
    const { deps, links } = seeded();
    const response = await handleApi(request("/api/stores/S-NEW/org-unit", { orgUnitId: "OU-B" }), deps);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ storeId: "S-NEW", orgUnitId: "OU-B" });
    expect(links.get("S-NEW")).toBe("OU-B");
  });

  it("requires organization-management and leaves the link unchanged", async () => {
    const { raw, links } = seeded();
    const deps = scopeDeps(raw, access([]));
    const response = await handleApi(request("/api/stores/S-NEW/org-unit", { orgUnitId: "OU-B" }), deps);

    expect(response.status).toBe(403);
    expect(links.has("S-NEW")).toBe(false);
  });

  it.each([
    ["unknown store", "/api/stores/S-MISSING/org-unit", { orgUnitId: "OU-A" }, 404],
    ["unknown org unit", "/api/stores/S-NEW/org-unit", { orgUnitId: "OU-MISSING" }, 404],
    ["missing org unit", "/api/stores/S-NEW/org-unit", {}, 400],
    ["empty org unit", "/api/stores/S-NEW/org-unit", { orgUnitId: "" }, 400],
  ] as const)("rejects %s", async (_name, path, input, status) => {
    const { deps, links } = seeded();
    const response = await handleApi(request(path, input), deps);

    expect(response.status).toBe(status);
    expect(links.has("S-NEW")).toBe(false);
  });

  it("makes the linked store visible only through the affiliated org unit", async () => {
    const { raw, deps, links } = seeded();
    await handleApi(request("/api/stores/S-NEW/org-unit", { orgUnitId: "OU-B" }), deps);
    expect(links.get("S-NEW")).toBe("OU-B");

    const outside = scopeDeps(raw, { ...access(["data-import"]), visibleNodeIds: new Set(["OU-A"]), placement: { storeNodeIds: new Map([["S-NEW", "OU-B"]]), departmentNodeIds: new Map() } });
    const inside = scopeDeps(raw, { ...access(["data-import"]), visibleNodeIds: new Set(["OU-B"]), placement: { storeNodeIds: new Map([["S-NEW", "OU-B"]]), departmentNodeIds: new Map() } });
    expect(await outside.stores.list()).toEqual([]);
    expect(await inside.stores.list()).toEqual(expect.arrayContaining([expect.objectContaining({ id: "S-NEW" })]));
  });
});

describe("store org-unit linking for the owner", () => {
  it("links a store without a placement and lists it under its org unit", async () => {
    const raw = new MemoryDeps("A");
    raw.storesData.length = 0;
    raw.storesData.push({ id: "S-FREE", name: "未所属の店舗", code: "STORE-FREE", departments: [] });
    raw.orgUnitsData.push({ id: "OU-A", tenantId: "A", parentId: null, name: "A組織", kind: "店舗" });
    const links = new Map<string, string>();
    const stores = raw.stores as typeof raw.stores & {
      setOrgUnit: (storeId: string, orgUnitId: string) => Promise<void>;
      listWithOrgUnit: () => Promise<Array<(typeof raw.storesData)[number] & { orgUnitId: string | null }>>;
    };
    stores.setOrgUnit = async (storeId, orgUnitId) => { links.set(storeId, orgUnitId); };
    stores.listWithOrgUnit = async () => raw.storesData.map((store) => ({ ...store, orgUnitId: links.get(store.id) ?? null }));
    const owner: AccessContext = {
      user: { id: "owner", displayName: "Owner", roleId: "owner", roleName: "Owner" },
      permissions: ["organization-management"],
      tenantId: "A",
      visibleNodeIds: new Set(["OU-A"]),
      placement: { storeNodeIds: new Map(), departmentNodeIds: new Map() },
    };
    const deps = scopeDeps(raw, owner);

    const linked = await handleApi(request("/api/stores/S-FREE/org-unit", { orgUnitId: "OU-A" }), deps);
    expect(linked.status).toBe(200);
    expect(links.get("S-FREE")).toBe("OU-A");

    const listed = await handleApi(new Request("https://test.local/api/stores?scope=organization"), deps);
    expect(await listed.json()).toEqual([expect.objectContaining({ id: "S-FREE", orgUnitId: "OU-A" })]);
  });

  it("rejects a non-owner with organization-management linking an unlinked store", async () => {
    const raw = new MemoryDeps("A");
    raw.storesData.length = 0;
    raw.storesData.push({ id: "S-FREE", name: "未所属の店舗", code: "STORE-FREE", departments: [] });
    raw.orgUnitsData.push({ id: "OU-A", tenantId: "A", parentId: null, name: "A組織", kind: "店舗" });
    const links = new Map<string, string>();
    const stores = raw.stores as typeof raw.stores & {
      setOrgUnit: (storeId: string, orgUnitId: string) => Promise<void>;
      listWithOrgUnit: () => Promise<Array<(typeof raw.storesData)[number] & { orgUnitId: string | null }>>;
    };
    stores.setOrgUnit = async (storeId, orgUnitId) => { links.set(storeId, orgUnitId); };
    stores.listWithOrgUnit = async () => raw.storesData.map((store) => ({ ...store, orgUnitId: links.get(store.id) ?? null }));
    const generalManager: AccessContext = {
      user: { id: "general-manager", displayName: "General manager", roleId: "general-manager", roleName: "General manager" },
      permissions: ["organization-management"],
      tenantId: "A",
      visibleNodeIds: new Set(["OU-A"]),
      placement: { storeNodeIds: new Map([["S-OTHER", "OU-A"]]), departmentNodeIds: new Map() },
    };
    const deps = scopeDeps(raw, generalManager);

    const linked = await handleApi(request("/api/stores/S-FREE/org-unit", { orgUnitId: "OU-A" }), deps);
    expect(linked.status).toBe(403);
    expect(links.has("S-FREE")).toBe(false);
  });
});
