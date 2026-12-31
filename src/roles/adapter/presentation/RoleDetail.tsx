import { useState } from "react";
import type { RoleView } from "../../../api/client";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { Panel } from "../../../components/ui/panel";
import { Checkbox } from "../../../components/ui/checkbox";
import { Dialog } from "../../../components/ui/dialog";
import {
  permissionBundleIds,
  permissionBundleLabels,
  type PermissionBundleId,
} from "../../../server/domain/permissions";
type RoleDetailProps = {
  role: Pick<RoleView, "id" | "name" | "kind" | "permissions">;
  onSave: (input: {
    name: string;
    permissions: PermissionBundleId[];
  }) => void | Promise<void>;
  onDelete: () => void | Promise<void>;
  auditLogAvailable?: boolean;
};

export function RoleDetail({ role, onSave, onDelete, auditLogAvailable = false }: RoleDetailProps) {
  const fixed = role.kind !== "custom";
  const canDelete = !fixed && role.id !== "";
  const [name, setName] = useState(role.name);
  const [permissions, setPermissions] = useState<PermissionBundleId[]>(
    role.permissions.filter((permission): permission is PermissionBundleId =>
      permissionBundleIds.includes(permission as PermissionBundleId),
    ),
  );
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  return (
    <Panel className="max-w-2xl space-y-5">
      <div className="space-y-2">
        <Label htmlFor="role-name">ロール名</Label>
        <Input
          id="role-name"
          aria-label="ロール名"
          disabled={fixed}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <fieldset className="space-y-3">
        <legend className="font-medium">権限</legend>
        {permissionBundleIds.filter((permission) => auditLogAvailable || permission !== "audit-log-viewing").map((permission) => (
          <label className="flex items-center gap-2" key={permission}>
            <Checkbox
              aria-label={permissionBundleLabels[permission]}
              checked={permissions.includes(permission)}
              disabled={fixed}
              onChange={(event) =>
                setPermissions((current) =>
                  event.target.checked
                    ? [...current, permission]
                    : current.filter((value) => value !== permission),
                )
              }
            />
            {permissionBundleLabels[permission]}
          </label>
        ))}
      </fieldset>
      {!fixed && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={() => void onSave({ name, permissions })}
          >
            保存
          </Button>
          {canDelete && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setConfirmingDelete(true)}
            >
              削除
            </Button>
          )}
        </div>
      )}
      {confirmingDelete && (
        <Dialog role="dialog" aria-label="ロールを削除する" className="fixed inset-0 z-10 grid place-items-center bg-black/30 p-4">
          <div className="w-full max-w-md space-y-4 rounded-md bg-background p-5 shadow-lg">
          <p className="mb-3">このロールを削除しますか？</p>
          <div className="flex gap-2">
            <Button type="button" onClick={() => void onDelete()}>
              削除する
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setConfirmingDelete(false)}
            >
              キャンセル
            </Button>
          </div>
          </div>
        </Dialog>
      )}
      <a
        className="block underline"
        href="#/roles"
        onClick={() => {
          location.hash = "#/roles";
        }}
      >
        ロール一覧へ戻る
      </a>
    </Panel>
  );
}
