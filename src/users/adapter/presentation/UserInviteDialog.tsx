import { Button } from "../../../components/ui/button";
import { Dialog } from "../../../components/ui/dialog";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { Select } from "../../../components/ui/select";
import type { OrgUnit } from "../../../api/client";
import { UserAffiliationGroups } from "./UserAffiliationGroups";

export type UserInviteDialogResult = {
  loginUrl: string;
  id: string;
  oneTimePassword: string;
};
type UserInviteDialogProps = {
  open: boolean;
  id: string;
  displayName: string;
  roleId: string;
  roleOptions: Array<{ id: string; name: string }>;
  orgUnits: OrgUnit[];
  orgUnitIds: string[];
  result: UserInviteDialogResult | null;
  error: string | null;
  onChangeId: (value: string) => void;
  onChangeDisplayName: (value: string) => void;
  onChangeRoleId: (value: string) => void;
  onToggleGroup: (unitIds: string[], checked: boolean) => void;
  onSubmit: () => void;
  onCopy: () => void;
  onClose: () => void;
};

export function UserInviteDialog({
  open,
  id,
  displayName,
  roleId,
  roleOptions,
  orgUnits,
  orgUnitIds,
  result,
  error,
  onChangeId,
  onChangeDisplayName,
  onChangeRoleId,
  onToggleGroup,
  onSubmit,
  onCopy,
  onClose,
}: UserInviteDialogProps) {
  if (!open) return null;
  return (
    <Dialog
      role="dialog"
      aria-modal="true"
      aria-label={result ? "招待情報" : "利用者を招待する"}
      className="fixed inset-0 z-10 grid place-items-center overflow-y-auto bg-black/30 p-4"
    >
      <div className="my-auto w-full max-w-lg space-y-4 rounded-md bg-background p-5 shadow-lg">
        {result ? (
          <>
            <h2 className="text-lg font-semibold">招待情報</h2>
            <p>ログインURL・ID・ワンタイムパスワード</p>
            <dl className="grid min-w-0 gap-3 text-sm">
              <div>
                <dt className="font-medium">ログインURL</dt>
                <dd className="break-all">{result.loginUrl}</dd>
              </div>
              <div>
                <dt className="font-medium">ID</dt>
                <dd className="break-all">{result.id}</dd>
              </div>
              <div>
                <dt className="font-medium">ワンタイムパスワード</dt>
                <dd className="break-all">{result.oneTimePassword}</dd>
              </div>
            </dl>
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={onCopy}>コピー</Button>
              <Button type="button" variant="secondary" onClick={onClose}>閉じる</Button>
            </div>
          </>
        ) : (
          <>
            <h2 className="text-lg font-semibold">利用者を招待する</h2>
            {error && <div role="alert" className="rounded-md border border-destructive p-3 text-destructive">{error}</div>}
            <div className="space-y-2">
              <Label htmlFor="invite-id">ID</Label>
              <Input id="invite-id" value={id} onChange={(event) => onChangeId(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-display-name">表示名</Label>
              <Input id="invite-display-name" value={displayName} onChange={(event) => onChangeDisplayName(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-role">ロール</Label>
              <Select id="invite-role" className="block w-full" value={roleId || roleOptions[0]?.id || ""} onChange={(event) => onChangeRoleId(event.target.value)}>
                {roleOptions.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
              </Select>
            </div>
            <fieldset className="space-y-2">
              <legend className="font-medium">所属</legend>
              <div className="max-h-[40vh] overflow-y-auto pr-1" data-affiliation-scroll>
                <UserAffiliationGroups
                  orgUnits={orgUnits}
                  selectedIds={orgUnitIds}
                  onToggle={onToggleGroup}
                />
              </div>
            </fieldset>
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={onSubmit}>招待を送信</Button>
              <Button type="button" variant="secondary" onClick={onClose}>キャンセル</Button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
