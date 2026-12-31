import { useEffect, useState } from "react";
import { Page } from "../components/ui/page";
import type { ManagedUser, OrgUnit } from "../api/client";
import { OrgPanel } from "./adapter/presentation/OrgPanel";
import { orgRepository } from "./adapter/repository/orgRepository";

export default function Org() {
  const [units, setUnits] = useState<OrgUnit[]>([]);
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [stores, setStores] = useState<
    Awaited<ReturnType<typeof orgRepository.stores>>
  >([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = async () => {
    const [nextUnits, nextUsers, nextStores] = await Promise.all([
      orgRepository.list(),
      orgRepository.users(),
      orgRepository.stores(),
    ]);
    setUnits(nextUnits);
    setUsers(nextUsers);
    setStores(nextStores);
    setLoaded(true);
  };

  useEffect(() => {
    Promise.all([orgRepository.list(), orgRepository.users(), orgRepository.stores()])
      .then(([nextUnits, nextUsers, nextStores]) => {
        setUnits(nextUnits);
        setUsers(nextUsers);
        setStores(nextStores);
        setLoaded(true);
      })
      .catch((reason) =>
        setError(reason instanceof Error ? reason.message : "読み込めません"),
      );
  }, []);

  return (
    <Page title="組織">
      {error ? (
        <div
          role="alert"
          className="rounded-md border border-destructive p-3 text-destructive"
        >
          {error}
        </div>
      ) : (
        <OrgPanel
          units={units}
          users={users}
          stores={stores}
          loaded={loaded}
          onCreate={async (input) => {
            await orgRepository.create(input);
            await reload();
          }}
          onRename={async (id, input) => {
            await orgRepository.rename(id, input);
            await reload();
          }}
          onMove={async (id, parentId) => {
            await orgRepository.move(id, parentId);
            await reload();
          }}
          onDelete={async (id) => {
            await orgRepository.remove(id);
            await reload();
          }}
          onLinkStore={async (storeId, orgUnitId) => {
            await orgRepository.linkStore(storeId, orgUnitId);
            await reload();
          }}
        />
      )}
    </Page>
  );
}
