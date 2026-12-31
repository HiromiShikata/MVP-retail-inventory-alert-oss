import { useState, type ReactNode } from "react";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Panel } from "../../../components/ui/panel";
import { LoadingPlaceholder } from "../../../components/ui/loading-placeholder";
import type { ManagedUser, OrgStore, OrgUnit } from "../../../api/client";
import {
  departmentCanonicalIdMap,
  orgUnitDisplayName,
} from "../../../domain/orgUnitDisplayName";

type OrgPanelProps = {
  units: OrgUnit[];
  users: ManagedUser[];
  stores?: OrgStore[];
  loaded?: boolean;
  onCreate: (input: {
    parentId: string;
    name: string;
    kind: string;
  }) => Promise<unknown>;
  onRename: (
    id: string,
    input: { name: string; kind: string },
  ) => Promise<unknown>;
  onMove: (id: string, parentId: string) => Promise<unknown>;
  onDelete: (id: string) => Promise<unknown>;
  onLinkStore?: (storeId: string, orgUnitId: string) => Promise<unknown>;
};
type DialogMode = "追加" | "名前を変更" | "移動";

export function OrgPanel({
  units: allUnits,
  users,
  stores = [],
  loaded = true,
  onCreate,
  onRename,
  onMove,
  onDelete,
  onLinkStore,
}: OrgPanelProps) {
  const canonicalIds = departmentCanonicalIdMap(allUnits);
  const units = allUnits.filter(
    (unit) => canonicalIds.get(unit.id) === unit.id,
  );
  const [selectedId, setSelectedId] = useState(units[0]?.id ?? "");
  const [menuId, setMenuId] = useState<string | null>(null);
  const [dialogMode, setDialogMode] = useState<DialogMode | null>(null);
  const [dialogTargetId, setDialogTargetId] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const selected = units.find((unit) => unit.id === selectedId) ?? units[0];
  const actionTarget =
    units.find((unit) => unit.id === dialogTargetId) ?? selected;
  const canonicalOf = (id: string) => canonicalIds.get(id) ?? id;
  const selectedUsers = users.filter((user) =>
    user.orgUnitIds.some((id) => canonicalOf(id) === (selected?.id ?? "")),
  );
  const unlinkedStores = stores.filter((store) => store.orgUnitId === null);
  const canDelete = (unitId: string) =>
    !allUnits.some((unit) => unit.parentId === unitId) &&
    !users.some((user) =>
      user.orgUnitIds.some((id) => canonicalOf(id) === unitId),
    );

  const save = async () => {
    if (!actionTarget || !dialogMode) return;
    try {
      setError(null);
      if (dialogMode === "追加")
        await onCreate({
          parentId: actionTarget.id,
          name: value || "新しい部署",
          kind: "部署",
        });
      if (dialogMode === "名前を変更")
        await onRename(actionTarget.id, {
          name: value || actionTarget.name,
          kind: actionTarget.kind,
        });
      if (dialogMode === "移動" && units.some((unit) => unit.id === value))
        await onMove(actionTarget.id, value);
      setDialogMode(null);
      setDialogTargetId(null);
      setValue("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "通信に失敗しました");
    }
  };

  const remove = async (unitId: string) => {
    try {
      setError(null);
      await onDelete(unitId);
      setMenuId(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "通信に失敗しました");
    }
  };

  const renderLevel = (parentId: string | null, level = 0): ReactNode => (
    <div className="space-y-1">
      {units
        .filter((unit) => unit.parentId === parentId)
        .map((unit) => {
          const displayName = orgUnitDisplayName(unit);
          return (
            <div key={unit.id} style={{ marginLeft: level * 20 }}>
              <div
                className={`flex items-center gap-2 border-b border-border px-2 py-3 ${selectedId === unit.id ? "bg-accent" : ""}`}
              >
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate text-left font-medium"
                  onClick={() => setSelectedId(unit.id)}
                >
                  {displayName}
                </button>
                <Button
                  type="button"
                  variant="secondary"
                  className="px-3"
                  aria-label={`${displayName}の操作メニュー`}
                  onClick={() => setMenuId(menuId === unit.id ? null : unit.id)}
                >
                  …
                </Button>
              </div>
              {menuId === unit.id ? (
                <div
                  role="menu"
                  className="flex flex-wrap gap-2 border-b border-border bg-muted p-2"
                >
                  <Button
                    type="button"
                    variant="secondary"
                    role="menuitem"
                    onClick={() => {
                      setDialogTargetId(unit.id);
                      setDialogMode("追加");
                    }}
                  >
                    追加
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    role="menuitem"
                    onClick={() => {
                      setDialogTargetId(unit.id);
                      setDialogMode("名前を変更");
                    }}
                  >
                    名前を変更
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    role="menuitem"
                    onClick={() => {
                      setDialogTargetId(unit.id);
                      setDialogMode("移動");
                    }}
                  >
                    移動
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    role="menuitem"
                    disabled={!canDelete(unit.id)}
                    onClick={() => remove(unit.id)}
                  >
                    削除
                  </Button>
                </div>
              ) : null}
              {renderLevel(unit.id, level + 1)}
            </div>
          );
        })}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(18rem,0.7fr)]">
        <Panel className="p-2">
          {loaded ? (
            renderLevel(null)
          ) : (
            <p className="px-2 py-3 text-sm text-muted-foreground">
              <LoadingPlaceholder />
            </p>
          )}
        </Panel>
        <Panel>
          <h3 className="text-lg font-semibold">
            {selected?.kind === "部署" ? (
              <span>{orgUnitDisplayName(selected)}</span>
            ) : selected ? (
              orgUnitDisplayName(selected)
            ) : (
              "組織"
            )}
            の利用者
          </h3>
          <div className="mt-4 divide-y divide-border">
            {!loaded ? (
              <p className="py-3 text-sm text-muted-foreground">
                <LoadingPlaceholder />
              </p>
            ) : selectedUsers.length === 0 ? (
              <p className="py-3 text-sm text-muted-foreground">
                所属する利用者はいません
              </p>
            ) : (
              selectedUsers.map((user) => (
                <p key={user.id} className="py-3">
                  {user.displayName}
                </p>
              ))
            )}
          </div>
        </Panel>
      </div>
      {unlinkedStores.length > 0 ? (
        <Panel>
          <h3 className="text-lg font-semibold">未所属の店舗</h3>
          <div className="mt-2 divide-y divide-border">
            {unlinkedStores.map((store) => (
              <button
                key={store.id}
                type="button"
                className="block w-full py-3 text-left"
                disabled={!selected}
                onClick={() => selected && onLinkStore?.(store.id, selected.id)}
              >
                <span className="font-medium">{store.name}</span>
                <span className="ml-2 text-sm text-muted-foreground">
                  {store.code}
                </span>
              </button>
            ))}
          </div>
        </Panel>
      ) : null}
      {dialogMode ? (
        <div role="dialog">
          <Panel className="space-y-4">
            <h3 className="font-semibold">{dialogMode}</h3>
            <label htmlFor="org-value" className="block text-sm">
              {dialogMode === "移動" ? "移動先" : "表示名"}
            </label>
            {dialogMode === "移動" ? (
              <select
                id="org-value"
                aria-label={dialogMode}
                className="w-full rounded-md border border-input bg-background px-3 py-2"
                value={value}
                onChange={(event) => setValue(event.target.value)}
              >
                <option value="">移動先を選択</option>
                {units
                  .filter((unit) => unit.id !== actionTarget?.id)
                  .map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {orgUnitDisplayName(unit)}
                    </option>
                  ))}
              </select>
            ) : (
              <Input
                id="org-value"
                aria-label={dialogMode}
                value={value}
                onChange={(event) => setValue(event.target.value)}
              />
            )}
            <div className="flex gap-2">
              <Button type="button" onClick={save}>
                保存
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setDialogMode(null);
                  setDialogTargetId(null);
                }}
              >
                閉じる
              </Button>
            </div>
          </Panel>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
