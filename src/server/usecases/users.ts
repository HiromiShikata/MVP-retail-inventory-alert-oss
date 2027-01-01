import type { AccessContext } from "./accessContext";
import { ConflictError, ForbiddenError, NotFoundError } from "../domain/errors";
import { checkOwnerChange } from "../domain/lastOwner";
import { OWNER_ROLE_ID, SUPER_ADMIN_ROLE_ID, type Role } from "../domain/role";
import { hasPermission, type PermissionId } from "../domain/permissions";
import type { ActionLogRepository } from "./ports";
import { auditActorOf } from "./auditLogs";

export type ManagedUser = {
  id: string;
  displayName: string;
  tenantId: string;
  roleId: string;
  orgUnitIds: string[];
  disabled: boolean;
  passwordHash?: string;
  email?: string;
};
export interface UserAdminRepository {
  list(tenantId: string): Promise<ManagedUser[]>;
  get(id: string): Promise<ManagedUser | undefined>;
  save(user: ManagedUser): Promise<void>;
  delete?(id: string): Promise<void>;
}
export type UserAdminDeps = {
  saasEnabled?: boolean;
  users: UserAdminRepository;
  roles?: { get(id: string): Promise<Role | undefined> };
  hashPassword: (password: string) => Promise<string>;
  rolePermissions?: (roleId: string) => Promise<PermissionId[]>;
  actions?: ActionLogRepository;
};
const record = (
  deps: UserAdminDeps,
  ...args: Parameters<ActionLogRepository["append"]>
) =>
  deps.saasEnabled === false
    ? Promise.resolve()
    : (deps.actions?.append(...args) ?? Promise.resolve());
type InviteInput = {
  id: string;
  displayName: string;
  initialPassword: string;
  roleId: string;
  orgUnitIds: string[];
  email?: string;
};
type ChangeInput = {
  roleId?: string;
  orgUnitIds?: string[];
  disabled?: boolean;
  email?: string;
};
const safe = (user: ManagedUser): ManagedUser => {
  const result = { ...user };
  delete result.passwordHash;
  return result;
};
const requireTenant = (ctx: AccessContext) => {
  if (!ctx.tenantId) throw new Error("テナントを選択してください");
  return ctx.tenantId;
};
const requirePermission = (ctx: AccessContext, permission: PermissionId) => {
  if (!hasPermission(ctx.permissions, permission)) throw new ForbiddenError();
};
const roleOf = async (deps: UserAdminDeps, id: string) => {
  const role = deps.roles ? await deps.roles.get(id) : undefined;
  if (role) return role;
  const builtIn = id === OWNER_ROLE_ID || id === SUPER_ADMIN_ROLE_ID;
  if (builtIn && deps.rolePermissions)
    return {
      id,
      tenantId: null,
      name: id,
      kind: id === OWNER_ROLE_ID ? "owner" : "super-admin",
      permissions: await deps.rolePermissions(id),
    } as Role;
  throw new NotFoundError();
};
const rolePermissions = async (deps: UserAdminDeps, role: Role) =>
  deps.rolePermissions ? deps.rolePermissions(role.id) : role.permissions;
const requireRoleUsable = async (
  ctx: AccessContext,
  deps: UserAdminDeps,
  role: Role,
) => {
  if (role.kind === "super-admin" && ctx.user.roleId !== SUPER_ADMIN_ROLE_ID)
    throw new ForbiddenError();
  if (ctx.user.roleId === SUPER_ADMIN_ROLE_ID) return;
  const permissions = await rolePermissions(deps, role);
  if (
    permissions.some(
      (permission) => !hasPermission(ctx.permissions, permission),
    )
  )
    throw new ForbiddenError();
};
const requireScope = (ctx: AccessContext, ids: readonly string[]) => {
  if (ids.some((id) => !ctx.visibleNodeIds.has(id))) throw new ForbiddenError();
};
const seesRoot = (ctx: AccessContext) =>
  (ctx.orgUnits ?? []).some(
    (unit) =>
      unit.tenantId === ctx.tenantId &&
      unit.parentId === null &&
      ctx.visibleNodeIds.has(unit.id),
  );
const targetInScope = (ctx: AccessContext, user: ManagedUser) =>
  seesRoot(ctx) ||
  (user.orgUnitIds.length > 0 &&
    user.orgUnitIds.every((id) => ctx.visibleNodeIds.has(id)));
const ownerInvariant = async (
  deps: UserAdminDeps,
  tenantId: string,
  userId: string,
  change: { kind: "disable" } | { kind: "change-role"; toOwner: boolean },
) => {
  const activeOwnerUserIds = (await deps.users.list(tenantId))
    .filter((user) => user.roleId === OWNER_ROLE_ID && !user.disabled)
    .map((user) => user.id);
  if (!checkOwnerChange({ activeOwnerUserIds, userId, change }).allowed)
    throw new ConflictError("テナントには有効な Owner が 1 人以上必要です");
};

export const inviteUser = async (
  ctx: AccessContext,
  deps: UserAdminDeps,
  input: InviteInput,
): Promise<ManagedUser> => {
  requirePermission(ctx, "user-management");
  const tenantId = requireTenant(ctx);
  const role = await roleOf(deps, input.roleId);
  if (role.tenantId !== null && role.tenantId !== tenantId)
    throw new NotFoundError();
  await requireRoleUsable(ctx, deps, role);
  requireScope(ctx, input.orgUnitIds);
  if (await deps.users.get(input.id))
    throw new ConflictError("このIDは既に使われています");
  const user: ManagedUser = {
    id: input.id,
    displayName: input.displayName,
    tenantId,
    roleId: input.roleId,
    orgUnitIds: [...input.orgUnitIds],
    disabled: false,
    passwordHash: await deps.hashPassword(input.initialPassword),
    ...(input.email === undefined ? {} : { email: input.email }),
  };
  await deps.users.save(user);
  await record(deps, "user", user.id, null, safe(user), auditActorOf(ctx));
  return user;
};
export const changeUser = async (
  ctx: AccessContext,
  deps: UserAdminDeps,
  userId: string,
  input: ChangeInput,
): Promise<ManagedUser> => {
  requirePermission(ctx, "user-management");
  const tenantId = requireTenant(ctx);
  const target = await deps.users.get(userId);
  if (!target || target.tenantId !== tenantId) throw new NotFoundError();
  if (!targetInScope(ctx, target)) throw new ForbiddenError();
  const currentRole = await roleOf(deps, target.roleId);
  const roleChanges =
    input.roleId !== undefined && input.roleId !== target.roleId;
  const emailChanges =
    input.email !== undefined && input.email !== target.email;
  if (
    roleChanges ||
    emailChanges ||
    currentRole.id === OWNER_ROLE_ID ||
    currentRole.kind === "super-admin"
  )
    await requireRoleUsable(ctx, deps, currentRole);
  const nextRole =
    input.roleId === undefined ? currentRole : await roleOf(deps, input.roleId);
  if (nextRole.tenantId !== null && nextRole.tenantId !== tenantId)
    throw new NotFoundError();
  if (roleChanges) {
    await requireRoleUsable(ctx, deps, nextRole);
    await ownerInvariant(deps, tenantId, userId, {
      kind: "change-role",
      toOwner: input.roleId === OWNER_ROLE_ID,
    });
  }
  if (input.orgUnitIds !== undefined) requireScope(ctx, input.orgUnitIds);
  if (input.disabled === true && !target.disabled) {
    if (ctx.user.id === userId)
      throw new ConflictError("自分自身は無効にできません");
    await ownerInvariant(deps, tenantId, userId, { kind: "disable" });
  }
  const changed = {
    ...target,
    roleId: input.roleId ?? target.roleId,
    orgUnitIds: input.orgUnitIds
      ? [...input.orgUnitIds]
      : [...target.orgUnitIds],
    disabled: input.disabled ?? target.disabled,
  };
  if (input.email !== undefined) {
    if (input.email === "") delete changed.email;
    else changed.email = input.email;
  }
  await deps.users.save(changed);
  await record(
    deps,
    "user",
    changed.id,
    safe(target),
    safe(changed),
    auditActorOf(ctx),
  );
  return safe(changed);
};
export const listUsers = async (
  ctx: AccessContext,
  deps: UserAdminDeps,
): Promise<ManagedUser[]> => {
  requirePermission(ctx, "user-management");
  const tenantId = requireTenant(ctx);
  const users = await deps.users.list(tenantId);
  if (seesRoot(ctx)) return users.map(safe);
  return users
    .filter((user) => user.orgUnitIds.some((id) => ctx.visibleNodeIds.has(id)))
    .map((user) =>
      safe({
        ...user,
        orgUnitIds: user.orgUnitIds.filter((id) => ctx.visibleNodeIds.has(id)),
      }),
    );
};
