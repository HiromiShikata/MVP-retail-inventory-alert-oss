import type { ManagedUser, OrgUnit } from "../../../api/client";
import { Button } from "../../../components/ui/button";
import { Panel } from "../../../components/ui/panel";
import { orgUnitDisplayName } from "../../../domain/orgUnitDisplayName";
import { SUPER_ADMIN_ROLE_ID } from "../../../server/domain/role";

export type UserListRole = { id: string; name: string };
type UserListProps = {
  users: ManagedUser[];
  roles: UserListRole[];
  orgUnits: OrgUnit[];
  onInvite?: () => void;
  onSelect: (id: string) => void;
};
const namesById = (values: Array<{ id: string; name: string }>) =>
  new Map(values.map((value) => [value.id, value.name]));

export function UserList({
  users,
  roles,
  orgUnits,
  onInvite,
  onSelect,
}: UserListProps) {
  const roleNames = namesById(roles);
  const unitsById = new Map(orgUnits.map((unit) => [unit.id, unit]));
  const affiliationNames = (ids: string[]) =>
    [...new Set(ids.map((id) => {
      const unit = unitsById.get(id);
      if (!unit) return id;
      const label = unit.orgUnitDisplayName ?? orgUnitDisplayName(unit);
      if (unit.kind !== "部署") return label;
      const store = unitsById.get(unit.parentId ?? "");
      return store
        ? `${store.orgUnitDisplayName ?? orgUnitDisplayName(store)} ${label}`
        : label;
    }))].join("、");
  return (
    <Panel className="space-y-4">
      {onInvite && (
        <div className="flex justify-end">
          <Button type="button" onClick={onInvite}>
            招待
          </Button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-0 text-left text-sm md:min-w-[560px]">
          <thead className="hidden md:table-header-group">
            <tr className="border-b">
              {(["ID", "名前", "ロール", "所属", "状態"] as const).map(
                (heading) => (
                  <th className="px-3 py-2 font-medium" key={heading}>
                    {heading}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody className="block md:table-row-group">
            {users.map((user) => (
              <tr
                className="block cursor-pointer border-b py-2 last:border-0 hover:bg-muted/50 md:table-row md:py-0"
                key={user.id}
                onClick={() => onSelect(user.id)}
              >
                <td className="block px-3 py-1 md:table-cell md:py-2">
                  <span aria-hidden="true" className="mr-3 font-medium md:hidden">ID</span>
                  <a
                    className="underline"
                    href={`#/users/${encodeURIComponent(user.id)}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      location.hash = `#/users/${encodeURIComponent(user.id)}`;
                    }}
                  >
                    {user.id}
                  </a>
                </td>
                <td className="block px-3 py-1 md:table-cell md:py-2">
                  <span aria-hidden="true" className="mr-3 font-medium md:hidden">名前</span>
                  {user.displayName}
                </td>
                <td className="block px-3 py-1 md:table-cell md:py-2">
                  <span aria-hidden="true" className="mr-3 font-medium md:hidden">ロール</span>
                  {user.roleId === SUPER_ADMIN_ROLE_ID
                    ? "SuperAdmin"
                    : (roleNames.get(user.roleId ?? "") ?? user.roleId)}
                </td>
                <td className="block max-w-[260px] px-3 py-1 break-words md:table-cell md:py-2">
                  <span aria-hidden="true" className="mr-3 font-medium md:hidden">所属</span>
                  {affiliationNames(user.orgUnitIds)}
                </td>
                <td className="block px-3 py-1 md:table-cell md:py-2">
                  <span aria-hidden="true" className="mr-3 font-medium md:hidden">状態</span>
                  {user.disabled ? "無効" : "有効"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
