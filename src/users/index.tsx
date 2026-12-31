import { useEffect, useState } from "react";
import {
  api,
  type ManagedUser,
  type OrgUnit,
  type RoleView,
} from "../api/client";
import { Page } from "../components/ui/page";
import { Skeleton } from "../components/ui/skeleton";
import { UserDetail } from "./adapter/presentation/UserDetail";
import { UserInviteDialog, type UserInviteDialogResult } from "./adapter/presentation/UserInviteDialog";
import { UserList } from "./adapter/presentation/UserList";
import { userRepository } from "./adapter/repository/userRepository";

const scopeRootUnits = (units: OrgUnit[]): OrgUnit[] => {
  const root = units.find((unit) => unit.parentId === null);
  if (!root) return units;
  const visible = new Set([root.id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const unit of units)
      if (
        unit.parentId &&
        visible.has(unit.parentId) &&
        !visible.has(unit.id)
      ) {
        visible.add(unit.id);
        changed = true;
      }
  }
  return units.filter((unit) => visible.has(unit.id));
};

export default function Users() {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [units, setUnits] = useState<OrgUnit[]>([]);
  const [roles, setRoles] = useState<RoleView[]>([]);
  const [route, setRoute] = useState(() => location.hash);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [canManageUsers, setCanManageUsers] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [invite, setInvite] = useState({
    id: "",
    displayName: "",
    initialPassword: "",
    roleId: "",
    orgUnitIds: [] as string[],
  });
  const [login, setLogin] = useState<UserInviteDialogResult | null>(null);
  const generatedPassword = () =>
    `M${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const reload = async () => {
    const [nextUsers, nextUnits] = await Promise.all([
      userRepository.list(),
      userRepository.units(),
    ]);
    setUsers(nextUsers);
    setUnits(scopeRootUnits(nextUnits));
    try {
      setRoles(await api.roles());
    } catch {
      setRoles([]);
    }
  };
  useEffect(() => {
    const onHashChange = () => setRoute(location.hash);
    window.addEventListener("hashchange", onHashChange);
    void Promise.all([
      userRepository.list(),
      userRepository.units(),
      userRepository.me(),
    ])
      .then(async ([nextUsers, nextUnits, authUser]) => {
        setUsers(nextUsers);
        setUnits(scopeRootUnits(nextUnits));
        setCanManageUsers(
          authUser.permissions?.includes("user-management") ?? false,
        );
        try {
          setRoles(await api.roles());
        } catch {
          setRoles([]);
        }
      })
      .catch((reason) =>
        setError(reason instanceof Error ? reason.message : "読み込めません"),
      )
      .finally(() => setLoaded(true));
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);
  const id = route.match(/^#\/users\/(.+)$/)?.[1];
  const selected = id
    ? users.find((user) => user.id === decodeURIComponent(id))
    : undefined;
  const roleOptions = roles.map(({ id: roleId, name }) => ({
    id: roleId,
    name,
  }));
  const update = async (
    userId: string,
    input: { roleId?: string; orgUnitIds?: string[]; disabled?: boolean },
  ) => {
    await userRepository.update(userId, input);
    await reload();
  };
  const submitInvite = async () => {
    setInviteError(null);
    const initialPassword = invite.initialPassword || generatedPassword();
    try {
      const result = await userRepository.invite({
        ...invite,
        initialPassword,
        roleId: invite.roleId || roleOptions[0]?.id || "",
      });
      await reload();
      setLogin({
        loginUrl: location.origin,
        id: result.id,
        oneTimePassword: result.oneTimePassword ?? initialPassword,
      });
      setInvite({
        id: "",
        displayName: "",
        initialPassword: "",
        roleId: "",
        orgUnitIds: [],
      });
    } catch (reason) {
      setInviteError(reason instanceof Error ? reason.message : "招待できません");
    }
  };
  const toggleInviteUnit = (group: OrgUnit[], checked: boolean) =>
    setInvite((current) => ({
      ...current,
      orgUnitIds: checked
        ? [...new Set([...current.orgUnitIds, ...group.map((unit) => unit.id)])]
        : current.orgUnitIds.filter(
            (idValue) => !group.some((unit) => unit.id === idValue),
          ),
    }));
  return (
    <Page title="利用者">
      {error && (
        <div
          role="alert"
          className="rounded-md border border-destructive p-3 text-destructive"
        >
          {error}
        </div>
      )}
      {!loaded ? (
        <Skeleton role="status" className="min-h-24 animate-pulse rounded-md bg-muted">
          読み込み中
        </Skeleton>
      ) : error ? null : id && selected ? (
        <UserDetail
          key={selected.id}
          user={selected}
          roles={roleOptions}
          orgUnits={units}
          onSave={(userId, input) => update(userId, input)}
          onDisable={(userId, disabled) => update(userId, { disabled })}
        />
      ) : (
        <UserList
          users={users}
          roles={roleOptions}
          orgUnits={units}
          onInvite={
            canManageUsers
              ? () => {
                  setInviteOpen(true);
                  setLogin(null);
                  setInviteError(null);
                }
              : undefined
          }
          onSelect={(userId) => {
            location.hash = `#/users/${encodeURIComponent(userId)}`;
          }}
        />
      )}
      <UserInviteDialog
        open={inviteOpen}
        id={invite.id}
        displayName={invite.displayName}
        roleId={invite.roleId}
        roleOptions={roleOptions}
        orgUnits={units}
        orgUnitIds={invite.orgUnitIds}
        result={login}
        error={inviteError}
        onChangeId={(idValue) => setInvite({ ...invite, id: idValue })}
        onChangeDisplayName={(displayName) => setInvite({ ...invite, displayName })}
        onChangeRoleId={(roleId) => setInvite({ ...invite, roleId })}
        onToggleGroup={(unitIds, checked) =>
          toggleInviteUnit(
            units.filter((unit) => unitIds.includes(unit.id)),
            checked,
          )
        }
        onSubmit={() => void submitInvite()}
        onCopy={() => {
          if (login) void navigator.clipboard.writeText(`${login.loginUrl}\n${login.id}\n${login.oneTimePassword}`);
        }}
        onClose={() => {
          setInviteOpen(false);
          setLogin(null);
          setInviteError(null);
        }}
      />
    </Page>
  );
}
