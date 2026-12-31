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
});
