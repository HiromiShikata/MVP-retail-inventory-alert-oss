/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../memory";
import { scopeDeps } from "./scopedDeps";
import type { AccessContext } from "../../usecases/accessContext";

const placement = {
  storeNodeIds: new Map([["S-LINKED-HIDDEN", "OU-HIDDEN"]]),
  departmentNodeIds: new Map(),
};

const access = (permissions: AccessContext["permissions"]): AccessContext => ({
  user: { id: "owner", displayName: "Owner", roleId: "field-staff", roleName: "Owner" },
  permissions,
  tenantId: "T-SAMPLE",
  visibleNodeIds: new Set(["OU-T-SAMPLE"]),
  placement,
});

const seeded = () => {
  const raw = new MemoryDeps("T-SAMPLE");
  raw.storesData.length = 0;
  raw.storesData.push(
    { id: "S-UNLINKED", name: "Unlinked store", code: "STORE-UNLINKED", departments: [] },
    { id: "S-LINKED-HIDDEN", name: "Hidden store", code: "STORE-HIDDEN", departments: [] },
  );
  raw.orgUnitsData.push(
    { id: "OU-T-SAMPLE", tenantId: "T-SAMPLE", parentId: null, name: "SAMPLE", kind: "company" },
    { id: "OU-HIDDEN", tenantId: "T-SAMPLE", parentId: null, name: "Hidden", kind: "store" },
  );
  raw.storeOrgUnitsData.push({ storeId: "S-LINKED-HIDDEN", orgUnitId: "OU-HIDDEN" });
  return raw;
};

describe("scoped organization store listing", () => {
  it("U2: hides an unlinked store without organization management", async () => {
    const listed = await scopeDeps(seeded(), access([])).stores.listWithOrgUnit!();

    expect(listed).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "S-UNLINKED" }),
    ]));
  });

  it("U3: hides a linked store outside the visible nodes", async () => {
    const listed = await scopeDeps(seeded(), access(["organization-management"])).stores.listWithOrgUnit!();

    expect(listed).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "S-LINKED-HIDDEN", orgUnitId: "OU-HIDDEN" }),
    ]));
  });

  it("U5: hides an unlinked store without organization management from the scoped list", async () => {
    const listed = await scopeDeps(seeded(), access([])).stores.list();

    expect(listed).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "S-UNLINKED" }),
    ]));
  });
});
