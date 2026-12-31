/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryAuthDeps } from "../adapter/memory/auth";
import { resolveAccessContext } from "./accessContext";

describe("access context", () => {
  it("case 09: removing an affiliation narrows the next request", async () => {
    const auth = new MemoryAuthDeps();
    await auth.users.upsert({ id: "x-user", displayName: "X user", passwordHash: "hash", disabled: false, roleId: "field-staff", tenantId: "A" });
    await auth.addRole("field-staff", "Field staff", []);
    await auth.addOrgUnit({ id: "X", tenantId: "A", parentId: null, name: "X", kind: "arbitrary" });
    await auth.addOrgUnit({ id: "X1", tenantId: "A", parentId: "X", name: "X1", kind: "arbitrary" });
    await auth.affiliate("x-user", "X");

    const before = await resolveAccessContext(auth, "x-user", null);
    await auth.unaffiliate("x-user", "X");
    const after = await resolveAccessContext(auth, "x-user", null);

    expect([...before.visibleNodeIds]).toEqual(["X", "X1"]);
    expect([...after.visibleNodeIds]).toEqual([]);
  });
});
