import type { PermissionId } from "./permissions";
export const SUPER_ADMIN_ROLE_ID = "super-admin";
export const OWNER_ROLE_ID = "owner";
export type RoleKind = "super-admin" | "owner" | "custom";
export type Role = {
  id: string;
  tenantId: string | null;
  name: string;
  kind: RoleKind;
  permissions: PermissionId[];
};
