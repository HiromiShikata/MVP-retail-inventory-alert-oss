import { useEffect, useState } from "react";
import { api, type RoleView } from "../api/client";
import { Page } from "../components/ui/page";
import { Skeleton } from "../components/ui/skeleton";
import { RoleDetail } from "./adapter/presentation/RoleDetail";
import { RoleList } from "./adapter/presentation/RoleList";
import { roleRepository } from "./adapter/repository/roleRepository";
import { api as clientApi } from "../api/client";

export default function Roles() {
  const [roles, setRoles] = useState<RoleView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [auditLogAvailable, setAuditLogAvailable] = useState(false);
  const [route, setRoute] = useState(() => location.hash);
  useEffect(() => {
    const request = typeof clientApi.me === "function" ? clientApi.me() : undefined;
    if (request) void request.then((user) => setAuditLogAvailable(user.auditLogAvailable === true)).catch(() => undefined);
    const onHashChange = () => setRoute(location.hash);
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);
  useEffect(() => {
    void roleRepository
      .list()
      .then(setRoles)
      .catch((reason) =>
        setLoadError(
          reason instanceof Error ? reason.message : "読み込めません",
        ),
      )
      .finally(() => setLoaded(true));
  }, []);
  const id = route.match(/^#\/roles\/(.+)$/)?.[1];
  const selected =
    id && id !== "new"
      ? roles.find((role) => role.id === decodeURIComponent(id))
      : undefined;
  const save = async (input: { name: string; permissions: string[] }) => {
    setError(null);
    try {
      if (selected) await api.updateRole(selected.id, input);
      else await api.createRole(input);
      setRoles(await roleRepository.list());
      location.hash = "#/roles";
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "保存できません");
    }
  };
  const remove = async () => {
    if (!selected) return;
    setError(null);
    try {
      await roleRepository.remove(selected.id);
      setRoles(await roleRepository.list());
      location.hash = "#/roles";
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "削除できません");
    }
  };
  return (
    <Page title="ロール">
      {(loadError ?? error) && (
        <div
          role="alert"
          className="rounded-md border border-destructive p-3 text-destructive"
        >
          {loadError ?? error}
        </div>
      )}
      {loadError ? null : !loaded ? (
        <Skeleton role="status" className="min-h-24 animate-pulse rounded-md bg-muted">
          読み込み中
        </Skeleton>
      ) : id ? (
        <RoleDetail
          role={
            selected ?? { id: "", name: "", kind: "custom", permissions: [] }
          }
          onSave={save}
          onDelete={remove}
          auditLogAvailable={auditLogAvailable}
        />
      ) : (
        <RoleList
          roles={roles}
          onCreate={() => {
            location.hash = "#/roles/new";
          }}
          onSelect={(roleId) => {
            location.hash = `#/roles/${encodeURIComponent(roleId)}`;
          }}
          auditLogAvailable={auditLogAvailable}
        />
      )}
    </Page>
  );
}
