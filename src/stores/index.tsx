import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Store } from "../server/domain/types";
import { useStores } from "./adapter/repository/useStores";
import StoresPresentation from "./adapter/presentation";
type StoreAlert = NonNullable<Store["alerts"]>[number] & { storeId: string };

export default function Stores({ storeId = "" }: { storeId?: string }) {
  const { rows: allRows } = useStores();
  const rows = storeId ? allRows.filter((store) => store.id === storeId) : allRows;
  const queryStoreId = new URLSearchParams(location.hash.split("?")[1] ?? "").get("store") ?? "";
  const [selected, setSelected] = useState<Store | undefined>(() => rows.find((store) => store.id === (storeId || queryStoreId)));
  const [alerts, setAlerts] = useState<StoreAlert[]>([]);
  const current = rows.find((store) => store.id === selected?.id) ?? rows.find((store) => store.id === (storeId || queryStoreId));
  const selectedStoreId = current?.id;
  const embeddedAlerts = selectedStoreId ? rows.find((store) => store.id === selectedStoreId)?.alerts : undefined;
  useEffect(() => {
    if (!selectedStoreId || embeddedAlerts) return;
    let active = true;
    Promise.all([api.alerts(selectedStoreId), api.products()]).then(([storeAlerts, products]) => { if (!active) return; setAlerts(storeAlerts.filter((alert) => alert.storeId === selectedStoreId).map((alert) => ({ id: alert.id, name: products.find((product) => product.id === alert.productId)?.name ?? alert.productId, jan: products.find((product) => product.id === alert.productId)?.jan, kind: alert.kind, status: alert.status, storeId: alert.storeId }))); }).catch(() => { if (active) setAlerts([]); });
    return () => { active = false; };
  }, [embeddedAlerts, rows, selectedStoreId]);
  const selectedWithAlerts = current ? { ...current, alerts: embeddedAlerts ? embeddedAlerts.filter((alert) => (alert as { storeId?: string }).storeId === selectedStoreId).map((alert) => ({ ...alert, storeId: selectedStoreId })) : alerts.filter((alert) => alert.storeId === selectedStoreId) } : current;
  const selectStore = (store: Store) => { setSelected((value) => value?.id === store.id ? undefined : store); location.hash = valueHash(store.id, location.hash); };
  return <StoresPresentation rows={rows} selected={selectedWithAlerts} onSelect={selectStore} />;
}
const valueHash = (storeId: string, hash: string) => { const [path] = hash.split("?"); return `${path}?store=${encodeURIComponent(storeId)}`; };
