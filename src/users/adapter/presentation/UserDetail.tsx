import { useState } from "react";
import type { ManagedUser, OrgUnit } from "../../../api/client";
import { Button } from "../../../components/ui/button";
import { Label } from "../../../components/ui/label";
import { Panel } from "../../../components/ui/panel";
import { Select } from "../../../components/ui/select";
import { SUPER_ADMIN_ROLE_ID } from "../../../server/domain/role";
import { UserAffiliationGroups } from "./UserAffiliationGroups";

type RoleOption = { id: string; name: string };
type UserDetailProps = {
  user: ManagedUser;
  roles: RoleOption[];
  orgUnits: OrgUnit[];
  onSave: (
    id: string,
    input: { roleId: string; orgUnitIds: string[] },
  ) => Promise<unknown>;
  onDisable: (id: string, disabled: boolean) => Promise<unknown>;
};

export function UserDetail({
  user,
  roles,
  orgUnits,
  onSave,
  onDisable,
}: UserDetailProps) {
  const [roleId, setRoleId] = useState(user.roleId ?? "");
  const [selectedIds, setSelectedIds] = useState<string[]>(user.orgUnitIds);
  const [error, setError] = useState<string | null>(null);
  const isSuperAdmin = user.roleId === SUPER_ADMIN_ROLE_ID;
  const reset = () => {
    setRoleId(user.roleId ?? "");
    setSelectedIds(user.orgUnitIds);
  };
  const save = async () => {
    try {
      setError(null);
      await onSave(user.id, { roleId, orgUnitIds: selectedIds });
    } catch (reason) {
      reset();
      setError(reason instanceof Error ? reason.message : "保存できません");
    }
  };
  const toggleDisabled = async () => {
    try {
      setError(null);
      await onDisable(user.id, !user.disabled);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "変更できません");
    }
  };
  return (
    <Panel className="max-w-2xl space-y-5">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        <dt className="font-medium">ID</dt>
        <dd className="break-all">{user.id}</dd>
        <dt className="font-medium">名前</dt>
        <dd>{user.displayName}</dd>
      </dl>
      <div className="space-y-2">
        <Label htmlFor="user-role">ロール</Label>
        <Select
          id="user-role"
          className="block w-full"
          aria-label="ロール"
          value={roleId}
          disabled={isSuperAdmin}
          onChange={(event) => setRoleId(event.target.value)}
        >
          {isSuperAdmin ? (
            <option value={SUPER_ADMIN_ROLE_ID}>SuperAdmin</option>
          ) : (
            roles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))
          )}
        </Select>
      </div>
      <fieldset className="space-y-3">
        <legend className="font-medium">所属</legend>
        <UserAffiliationGroups
          orgUnits={orgUnits}
          selectedIds={selectedIds}
          onToggle={(unitIds, checked) =>
            setSelectedIds((current) =>
              checked
                ? [...new Set([...current, ...unitIds])]
                : current.filter((id) => !unitIds.includes(id)),
            )
          }
        />
      </fieldset>
      {error && (
        <div
          role="alert"
          className="rounded-md border border-destructive p-3 text-destructive"
        >
          {error}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => void save()}>
          保存
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => void toggleDisabled()}
        >
          {user.disabled ? "有効化" : "無効化"}
        </Button>
      </div>
      <a
        className="block underline"
        href="#/users"
        onClick={() => {
          location.hash = "#/users";
        }}
      >
        利用者一覧へ戻る
      </a>
    </Panel>
  );
}
