import type { AccessContext } from "./accessContext";
import { ConflictError, ForbiddenError, NotFoundError, InvalidInputError } from "../domain/errors";
import {
  permissionBundleIds,
  hasPermission,
  type PermissionId,
} from "../domain/permissions";
import { OWNER_ROLE_ID, type Role } from "../domain/role";
import type { ManagedUser } from "./users";
import type { ActionLogRepository } from "./ports";
import { auditActorOf } from "./auditLogs";
export type RoleView = Role & { userCount: number };
export type RoleAdminDeps = {
  saasEnabled?: boolean;
  roles: {
    list(): Promise<Role[]>;
    get(id: string): Promise<Role | undefined>;
    save(role: Role): Promise<unknown>;
    delete(id: string): Promise<unknown>;
  };
  users: { list(tenantId: string): Promise<ManagedUser[]> };
  actions?: ActionLogRepository;
};
const record = (deps: RoleAdminDeps, ...args: Parameters<ActionLogRepository["append"]>) =>
  deps.saasEnabled === false ? Promise.resolve() : deps.actions?.append(...args) ?? Promise.resolve();
const visiblePermissions = (deps: RoleAdminDeps, permissions: PermissionId[]) =>
  deps.saasEnabled === false ? permissions.filter((permission) => permission !== "audit-log-viewing") : permissions;
const requireTenant = (ctx: AccessContext) => {
  if (!ctx.tenantId) throw new InvalidInputError("テナントを選択してください");
  return ctx.tenantId;
};
const requirePermission = (ctx: AccessContext, permission: PermissionId) => {
  if (!hasPermission(ctx.permissions, permission)) throw new ForbiddenError();
};
const validatePermissions = (
  permissions: readonly string[],
): PermissionId[] => {
  if (
    permissions.some((value) => !permissionBundleIds.includes(value as never))
  )
    throw new InvalidInputError("不正なリクエストです");
  return [...permissions] as PermissionId[];
};
const validateName = (name: string) => {
  const value = name.trim();
  if (!value) throw new InvalidInputError("不正なリクエストです");
  return value;
};
const getTenantRole = async (
  ctx: AccessContext,
  deps: RoleAdminDeps,
  id: string,
) => {
  const tenantId = requireTenant(ctx);
  const role = await deps.roles.get(id);
  if (!role || (role.tenantId !== null && role.tenantId !== tenantId))
    throw new NotFoundError();
  return role;
};
const canGrant = (ctx: AccessContext, permissions: readonly PermissionId[]) => {
  if (
    permissions.some(
      (permission) => !hasPermission(ctx.permissions, permission),
    )
  )
    throw new ForbiddenError();
};
export const listRoles = async (
  ctx: AccessContext,
  deps: RoleAdminDeps,
): Promise<RoleView[]> => {
  if (
    !hasPermission(ctx.permissions, "user-management") &&
    !hasPermission(ctx.permissions, "role-management")
  )
    throw new ForbiddenError();
  const tenantId = requireTenant(ctx);
  const users = await deps.users.list(tenantId);
  return (await deps.roles.list())
    .filter(
      (role) =>
        role.id === OWNER_ROLE_ID ||
        (role.tenantId === tenantId && role.kind === "custom"),
    )
    .map((role) => ({
      ...role,
      permissions: visiblePermissions(deps, role.permissions),
      userCount: users.filter((user) => user.roleId === role.id).length,
    }));
};
export const createRole = async (
  ctx: AccessContext,
  deps: RoleAdminDeps,
  input: { name: string; permissions: string[] },
): Promise<Role> => {
  requirePermission(ctx, "role-management");
  const tenantId = requireTenant(ctx);
  const name = validateName(input.name);
  const permissions = validatePermissions(input.permissions);
  if (deps.saasEnabled === false) {
    const index = permissions.indexOf("audit-log-viewing");
    if (index >= 0) permissions.splice(index, 1);
  }
  canGrant(ctx, permissions);
  if (
    (await deps.roles.list()).some(
      (role) => role.tenantId === tenantId && role.name === name,
    )
  )
    throw new ConflictError("同じ名前のロールがあります");
  const role: Role = {
    id: crypto.randomUUID(),
    tenantId,
    name,
    kind: "custom",
    permissions,
  };
  await deps.roles.save(role);
  await record(deps, "role", role.id, null, role, auditActorOf(ctx));
  return role;
};
export const updateRole = async (
  ctx: AccessContext,
  deps: RoleAdminDeps,
  id: string,
  input: { name: string; permissions: string[] },
): Promise<Role> => {
  requirePermission(ctx, "role-management");
  const role = await getTenantRole(ctx, deps, id);
  if (role.kind !== "custom") throw new ForbiddenError();
  const name = validateName(input.name);
  const permissions = validatePermissions(input.permissions);
  if (deps.saasEnabled === false) {
    const index = permissions.indexOf("audit-log-viewing");
    if (index >= 0) permissions.splice(index, 1);
    if (role.permissions.includes("audit-log-viewing")) permissions.push("audit-log-viewing");
  }
  canGrant(ctx, permissions);
  if (
    (await deps.roles.list()).some(
      (candidate) =>
        candidate.id !== id &&
        candidate.tenantId === role.tenantId &&
        candidate.name === name,
    )
  )
    throw new ConflictError("同じ名前のロールがあります");
  const updated = { ...role, name, permissions };
  await deps.roles.save(updated);
  await record(deps, "role", id, role, updated, auditActorOf(ctx));
  return updated;
};
export const deleteRole = async (
  ctx: AccessContext,
  deps: RoleAdminDeps,
  id: string,
): Promise<void> => {
  requirePermission(ctx, "role-management");
  const role = await getTenantRole(ctx, deps, id);
  if (role.kind !== "custom") throw new ForbiddenError();
  canGrant(ctx, role.permissions);
  if (
    (await deps.users.list(requireTenant(ctx))).some(
      (user) => user.roleId === id,
    )
  )
    throw new ConflictError("このロールの利用者がいるため削除できません");
  await deps.roles.delete(id);
  await record(deps, "role", id, role, null, auditActorOf(ctx));
};
