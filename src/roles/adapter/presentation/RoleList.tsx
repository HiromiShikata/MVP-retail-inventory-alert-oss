import type { RoleView } from "../../../api/client";
import { Button } from "../../../components/ui/button";
import { Panel } from "../../../components/ui/panel";
import {
  permissionBundleLabels,
  type PermissionBundleId,
} from "../../../server/domain/permissions";
type RoleListProps = {
  roles: RoleView[];
  onCreate: () => void;
  onSelect: (id: string) => void;
  auditLogAvailable?: boolean;
};

export function RoleList({ roles, onCreate, onSelect, auditLogAvailable = false }: RoleListProps) {
  return (
    <Panel className="space-y-4">
      <div className="flex justify-end">
        <Button as="a" href="#/roles/new" onClick={onCreate}>
          ロールを作成
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-0 text-left text-sm md:min-w-[520px]">
          <thead className="hidden md:table-header-group">
            <tr className="border-b">
              <th className="px-3 py-2 font-medium">ロール</th>
              <th className="px-3 py-2 font-medium">権限</th>
              <th className="px-3 py-2 font-medium">利用者数</th>
            </tr>
          </thead>
          <tbody className="block md:table-row-group">
            {roles.map((role) => (
              <tr
                className="block cursor-pointer border-b py-2 last:border-0 hover:bg-muted/50 md:table-row md:py-0"
                key={role.id}
                onClick={() => onSelect(role.id)}
              >
                <td className="block px-3 py-1 md:table-cell md:py-2">
                  <span aria-hidden="true" className="mr-3 font-medium md:hidden">ロール</span>
                  <a
                    className="underline"
                    href={`#/roles/${encodeURIComponent(role.id)}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      location.hash = `#/roles/${encodeURIComponent(role.id)}`;
                    }}
                  >
                    {role.name}
                  </a>{" "}
                  {role.kind !== "custom" && (
                    <span className="text-muted-foreground">固定</span>
                  )}
                </td>
                <td className="block max-w-[420px] px-3 py-1 break-words md:table-cell md:py-2">
                  <span aria-hidden="true" className="mr-3 font-medium md:hidden">権限</span>
                  {role.permissions
                    .filter(
                      (permission): permission is PermissionBundleId =>
                        permission in permissionBundleLabels,
                    )
                    .filter((permission) => auditLogAvailable || permission !== "audit-log-viewing")
                    .map((permission) => permissionBundleLabels[permission])
                    .join("、")}
                </td>
                <td className="block px-3 py-1 md:table-cell md:py-2">
                  <span aria-hidden="true" className="mr-3 font-medium md:hidden">利用者数</span>
                  {role.userCount}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
