import { describe, expect, it } from "vitest";
import { hasPermission, permissionBundleIds, permissionBundleLabels, type PermissionId } from "./permissions";

describe("permission bundles", () => {
  it("keeps the product-defined bundle order and labels", () => {
    expect(permissionBundleIds).toEqual(["user-management", "role-management", "organization-management", "data-import", "ordering", "price-change", "voucher-confirmation", "audit-log-viewing"]);
    expect(permissionBundleLabels).toEqual({ "user-management": "利用者の管理", "role-management": "ロールの管理", "organization-management": "組織の管理", "data-import": "データの取り込み", ordering: "発注", "price-change": "売価の変更", "voucher-confirmation": "帳票の確定", "audit-log-viewing": "監査ログの閲覧" });
  });

  it("allows only the requested bundle or tenant switching", () => {
    const held: PermissionId[] = ["user-management", "tenant-switching"];
    expect(hasPermission(held, "user-management")).toBe(true);
    expect(hasPermission(held, "tenant-switching")).toBe(true);
    expect(hasPermission(held, "data-import")).toBe(false);
  });
});
