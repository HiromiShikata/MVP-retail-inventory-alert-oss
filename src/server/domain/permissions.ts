export const permissionBundleIds = [
  "user-management",
  "role-management",
  "organization-management",
  "data-import",
  "ordering",
  "price-change",
  "voucher-confirmation",
  "audit-log-viewing",
] as const;
export type PermissionBundleId = (typeof permissionBundleIds)[number];
export type PermissionId = PermissionBundleId | "tenant-switching";
export const permissionBundleLabels: Record<PermissionBundleId, string> = {
  "user-management": "利用者の管理",
  "role-management": "ロールの管理",
  "organization-management": "組織の管理",
  "data-import": "データの取り込み",
  ordering: "発注",
  "price-change": "売価の変更",
  "voucher-confirmation": "帳票の確定",
  "audit-log-viewing": "監査ログの閲覧",
};
export const hasPermission = (
  held: readonly PermissionId[],
  needed: PermissionId,
): boolean => held.includes(needed);
