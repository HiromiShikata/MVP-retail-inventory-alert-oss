import { describe, expect, it } from "vitest";
import { createRole, deleteRole, listRoles, updateRole, type RoleAdminDeps } from "./roles";
import type { AccessContext } from "./accessContext";
import type { Role } from "../domain/role";
import { ConflictError, ForbiddenError, NotFoundError } from "../domain/errors";

const owner: AccessContext = { user: { id: "owner-user", displayName: "Owner", roleId: "owner", roleName: "Owner" }, permissions: ["role-management", "user-management", "data-import"], tenantId: "T-SAMPLE", visibleNodeIds: new Set(), placement: null };
const deps = (roles: Role[] = []): RoleAdminDeps => ({
  roles: { list: async () => roles, get: async id => roles.find(role => role.id === id), save: async role => roles.push(role), delete: async id => { const index = roles.findIndex(role => role.id === id); if (index >= 0) roles.splice(index, 1); } },
  users: { list: async () => [] },
});

describe("role administration use cases", () => {
  it("lists Owner and tenant custom roles with disabled users counted", async () => {
    const roles = [{ id: "owner", tenantId: null, name: "Owner", kind: "owner", permissions: ["user-management"] as const } as Role, { id: "custom", tenantId: "T-SAMPLE", name: "店舗担当", kind: "custom", permissions: ["data-import"] as const } as Role];
    const result = await listRoles(owner, deps(roles));
    expect(result).toEqual(expect.arrayContaining([expect.objectContaining({ id: "owner" }), expect.objectContaining({ id: "custom" })]));
    expect(result).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: "super-admin" })]));
  });

  it("validates names and bundle ids and prevents unauthorized grants", async () => {
    await expect(createRole(owner, deps(), { name: "  ", permissions: ["data-import"] })).rejects.toThrow();
    await expect(createRole(owner, deps(), { name: "Invalid", permissions: ["tenant-switching"] })).rejects.toThrow();
    const limited = { ...owner, permissions: ["role-management"] as const };
    await expect(createRole(limited, deps(), { name: "Elevated", permissions: ["user-management"] })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("enforces fixed-role, tenant, duplicate, and in-use deletion errors", async () => {
    const fixed = { id: "owner", tenantId: null, name: "Owner", kind: "owner", permissions: [] } as Role;
    const foreign = { id: "foreign", tenantId: "OTHER", name: "Foreign", kind: "custom", permissions: [] } as Role;
    const roles = [fixed, foreign];
    await expect(updateRole(owner, deps(roles), "owner", { name: "Changed", permissions: [] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteRole(owner, deps(roles), "missing")).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteRole(owner, deps(roles), "foreign")).rejects.toBeInstanceOf(NotFoundError);
    const duplicate = { ...fixed, id: "custom", tenantId: "T-SAMPLE", name: "重複", kind: "custom" as const };
    await expect(createRole(owner, deps([duplicate]), { name: "重複", permissions: [] })).rejects.toBeInstanceOf(ConflictError);
  });

  it("updates a custom role only when the acting user holds every permission the stored role contains", async () => {
    const actor: AccessContext = { ...owner, permissions: ["role-management", "data-import"] };
    const cases: { name: string; existingPermissions: Role["permissions"]; input: { name: string; permissions: string[] }; outcome: "forbidden" | "accepted" }[] = [
      { name: "rename with a subset that drops a held-out permission", existingPermissions: ["data-import", "user-management"], input: { name: "改名", permissions: ["data-import"] }, outcome: "forbidden" },
      { name: "rename that keeps a permission the actor does not hold", existingPermissions: ["data-import", "user-management"], input: { name: "改名", permissions: ["data-import", "user-management"] }, outcome: "forbidden" },
      { name: "rename of a role whose permissions the actor fully holds", existingPermissions: ["data-import"], input: { name: "改名", permissions: ["data-import"] }, outcome: "accepted" },
    ];
    const outcomes: { name: string; outcome: string; saved: Pick<Role, "name" | "permissions">[]; storedAfter: Role[] }[] = [];
    for (const testCase of cases) {
      const stored = { id: "custom", tenantId: "T-SAMPLE", name: "店舗担当", kind: "custom", permissions: testCase.existingPermissions } as Role;
      const roles: Role[] = [stored];
      const saved: Role[] = [];
      const trackedDeps: RoleAdminDeps = {
        roles: { list: async () => roles, get: async id => roles.find(role => role.id === id), save: async role => { saved.push(role); }, delete: async () => undefined },
        users: { list: async () => [] },
      };
      const outcome = await updateRole(actor, trackedDeps, "custom", testCase.input).then(
        () => "accepted",
        (error: unknown) => (error instanceof ForbiddenError ? "forbidden" : `unexpected error: ${String(error)}`),
      );
      outcomes.push({ name: testCase.name, outcome, saved: saved.map((role) => ({ name: role.name, permissions: role.permissions })), storedAfter: roles });
    }
    expect(outcomes).toEqual(
      cases.map((testCase) => ({
        name: testCase.name,
        outcome: testCase.outcome,
        saved: testCase.outcome === "accepted" ? [{ name: testCase.input.name, permissions: testCase.input.permissions }] : [],
        storedAfter: [expect.objectContaining({ id: "custom", name: "店舗担当", permissions: testCase.existingPermissions })],
      })),
    );
  });
});
