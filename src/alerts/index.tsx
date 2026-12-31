import { useEffect, useState } from "react";
import { api } from "../api/client";
import { useAlerts } from "./adapter/repository/useAlerts";
import AlertsPresentation from "./adapter/presentation";
import type { Alert } from "../server/domain/types";
import {
  alertTabKinds,
  parseAlertTab,
  type AlertTab,
} from "./domain/alertTabs";
export { alertKindMeta, AlertKindBadge } from "./adapter/presentation";
export default function Alerts({ storeId = "", demandForecastEnabled = false }: { storeId?: string; demandForecastEnabled?: boolean }) {
  const {
    rows: allRows,
    products,
    stores,
    summary,
    countsLoaded,
    referencesLoaded,
    loadFailed,
    setRows,
    setProducts,
  } = useAlerts(storeId);
  const rows = storeId
    ? allRows.filter((row) => row.storeId === storeId)
    : allRows;
  const [selected, setSelected] = useState<Alert>();
  const [orderMessage, setOrderMessage] = useState(""),
    [priceMessage, setPriceMessage] = useState("");
  const [creatingOrderAlertIds, setCreatingOrderAlertIds] = useState<ReadonlySet<string>>(() => new Set());
  const [activeTab, setActiveTab] = useState<AlertTab>(() =>
    parseAlertTab(
      new URLSearchParams(location.hash.split("?")[1] ?? "").get("tab"),
    ),
  );
  const [kind, setKind] = useState<Alert["kind"] | "">(() => {
    const value = new URLSearchParams(location.hash.split("?")[1] ?? "").get(
      "kind",
    );
    return value && Object.values(alertTabKinds).flat().includes(value as Alert["kind"])
      ? (value as Alert["kind"])
      : "";
  });
  const [listView, setListView] = useState<"all" | "purchase-now">(() =>
    new URLSearchParams(location.hash.split("?")[1] ?? "").get("view") ===
    "purchase-now"
      ? "purchase-now"
      : "all",
  );
  useEffect(() => {
    const syncRoute = () => {
      const params = new URLSearchParams(location.hash.split("?")[1] ?? "");
      const nextTab = parseAlertTab(params.get("tab"));
      const nextKind = params.get("kind");
      const nextListView =
        params.get("view") === "purchase-now" ? "purchase-now" : "all";
      setActiveTab(
        nextTab,
      );
      setKind(
        nextKind && alertTabKinds[nextTab].includes(nextKind as Alert["kind"])
          ? (nextKind as Alert["kind"])
          : "",
      );
      setListView(nextListView);
    };
    const syncTab = () => syncRoute();
    addEventListener("hashchange", syncTab);
    const params = new URLSearchParams(location.hash.split("?")[1] ?? "");
    const currentTab = params.get("tab");
    const nextTab = parseAlertTab(currentTab);
    const currentKind = params.get("kind");
    const nextKind =
      currentKind && alertTabKinds[nextTab].includes(currentKind as Alert["kind"])
        ? currentKind
        : "";
    if (currentTab !== nextTab) {
      params.set("tab", nextTab);
    }
    if (currentKind !== nextKind) {
      if (nextKind) params.set("kind", nextKind);
      else params.delete("kind");
    }
    if (currentTab !== nextTab || currentKind !== nextKind) {
      history.replaceState({}, "", `${location.pathname}#/alerts?${params}`);
    }
    return () => removeEventListener("hashchange", syncTab);
  }, []);
  const selectTab = (nextTab: AlertTab) => {
    setActiveTab(nextTab);
    setKind("");
    const params = new URLSearchParams(location.hash.split("?")[1] ?? "");
    params.set("tab", nextTab);
    params.delete("kind");
    history.replaceState({}, "", `${location.pathname}#/alerts?${params}`);
  };
  const selectKind = (nextKind: Alert["kind"] | "") => {
    setKind(nextKind);
    const params = new URLSearchParams(location.hash.split("?")[1] ?? "");
    if (nextKind) params.set("kind", nextKind);
    else params.delete("kind");
    history.replaceState({}, "", `${location.pathname}#/alerts?${params}`);
  };
  const current = selected ?? rows[0];
  const update = async (status: Alert["status"]) => {
    if (!current) return;
    try {
      const next = await api.updateAlert(current.id, status);
      setRows((value) =>
        value.map((alert) => (alert.id === next.id ? next : alert)),
      );
      setSelected(next);
    } catch {
      setOrderMessage("通信に失敗しました");
    }
  };
  const createOrder = async () => {
    if (!current) return;
    const alertId = current.id;
    setCreatingOrderAlertIds((ids) => new Set(ids).add(alertId));
    try {
      const order = await api.createOrderFromAlert(alertId);
      setOrderMessage(`発注 ${order.id} を作成しました`);
    } catch {
      setOrderMessage("通信に失敗しました");
    } finally {
      setCreatingOrderAlertIds((ids) => {
        const next = new Set(ids);
        next.delete(alertId);
        return next;
      });
    }
  };
  const savePrice = async (value: string) => {
    if (!referencesLoaded) {
      setPriceMessage("商品を読み込み中です。読み込み後にもう一度入力してください");
      return;
    }
    const product = products.find((item) => item.id === current?.productId);
    const price = Number(value);
    if (!product || !Number.isInteger(price) || price <= 0) {
      setPriceMessage("売価は正の整数で入力してください");
      return;
    }
    try {
      const next = await api.updateProductPrice(product.id, price);
      setProducts((items) =>
        items.map((item) => (item.id === next.id ? next : item)),
      );
      setPriceMessage("売価を保存しました");
    } catch {
      setPriceMessage("売価を保存できませんでした");
    }
  };
  return (
    <>
    {loadFailed && (
      <p role="alert" className="text-sm text-destructive">
        アラートを読み込めませんでした。時間をおいて再度開いてください。
      </p>
    )}
    <AlertsPresentation
      salesColumnsEnabled={demandForecastEnabled}
      rows={rows}
      products={products}
      stores={stores}
      selected={selected}
      detailAlert={current}
      summary={summary}
      loaded={countsLoaded}
      referencesLoaded={referencesLoaded}
      onSelect={setSelected}
      onUpdate={update}
      onCreateOrder={createOrder}
      creatingOrderAlertIds={creatingOrderAlertIds}
      onSavePrice={savePrice}
      orderMessage={orderMessage}
      priceMessage={priceMessage}
      activeTab={activeTab}
      onAlertTabChange={selectTab}
      kind={kind}
      onAlertKindChange={selectKind}
      listView={listView}
      stockDaysMedian={
        storeId
          ? (stores.find((store) => store.id === storeId)?.stockDaysMedian ??
            null)
          : undefined
      }
    />
    </>
  );
}
