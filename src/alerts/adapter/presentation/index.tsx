import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Ban,
  Clock3,
  CircleDollarSign,
  PackageX,
} from "lucide-react";
import type { Alert as StoredAlert, Product, Store } from "../../../server/domain/types";
import type { AlertAmounts } from "../../../api/client";

type Alert = StoredAlert & Partial<AlertAmounts> & { reorderBreakdown?: import("../../../server/domain/types").ReorderBreakdown; stockCounts?: import("../../../server/domain/stockHistory").StockCount[] };
import {
  alertTabKinds,
  alertTabLabel,
  alertTabs,
  countAlertsByTab,
  type AlertTab,
} from "../../domain/alertTabs";
import { Page } from "../../../components/ui/page";
import { Panel } from "../../../components/ui/panel";
import { days, yen } from "../../../components/ui/screen";
import { formatYen } from "../../../lib/money";
import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { selectPurchaseNowAlerts } from "../../../domain/purchaseNowAlerts";
import { LoadingPlaceholder } from "../../../components/ui/loading-placeholder";
import { Skeleton } from "../../../components/ui/skeleton";
import { ReorderPointBreakdown } from "./ReorderPointBreakdown";
import { StockCountList } from "./StockCountList";
export const alertKindMeta = {
  "shortage-risk": {
    label: "欠品の恐れ",
    icon: PackageX,
    variant: "destructive-soft" as const,
    backgroundToken: "destructive-soft",
    foregroundToken: "destructive-soft-foreground",
    iconToken: "destructive-icon",
    iconClass: "text-destructive-icon",
  },
  "reorder-point-breach": {
    label: "発注点割れ",
    icon: AlertTriangle,
    variant: "warning" as const,
    backgroundToken: "warning",
    foregroundToken: "warning-foreground",
    iconToken: "warning-icon",
    iconClass: "text-warning-icon",
  },
  stagnation: {
    label: "滞留",
    icon: Clock3,
    variant: "muted" as const,
    backgroundToken: "muted",
    foregroundToken: "badge-muted-foreground",
    iconToken: "badge-muted-icon",
    borderToken: "badge-muted-border",
    handledBorderToken: null,
    iconClass: "text-badge-muted-icon",
  },
  "return-deadline": {
    label: "返品期限",
    icon: Ban,
    variant: "muted" as const,
    backgroundToken: "muted",
    foregroundToken: "badge-muted-foreground",
    iconToken: "badge-muted-icon",
    borderToken: "badge-muted-border",
    handledBorderToken: null,
    iconClass: "text-badge-muted-icon",
  },
  "price-drift": {
    label: "相場ずれ",
    icon: CircleDollarSign,
    variant: "info" as const,
    backgroundToken: "info",
    foregroundToken: "info-foreground",
    iconToken: "info-icon",
    iconClass: "text-info-icon",
  },
};
export function AlertKindBadge({
  kind,
  handled = false,
}: {
  kind: Alert["kind"];
  handled?: boolean;
}) {
  const meta = alertKindMeta[kind];
  const Icon = meta.icon;
  const kindBadgeBorder =
    "borderToken" in meta && meta.borderToken
      ? `border-[1px] border-${meta.borderToken}`
      : "";
  return (
    <Badge
      variant={meta.variant}
      className={`inline-flex items-center gap-1 ${handled ? "border-0 opacity-60" : kindBadgeBorder}`}
    >
      <Icon size={14} className={meta.iconClass ?? undefined} />
      {meta.label}
    </Badge>
  );
}
export type AlertsPresentationProps = {
  rows: Alert[];
  products: Product[];
  stores: Store[];
  selected?: Alert;
  detailAlert?: Alert;
  summary: {
    sellThroughRate: number | null;
    crossRatio: number | null;
    productsWithoutCostCount: number;
    stockoutRate?: number | null;
  };
  onSelect: (alert: Alert) => void;
  onUpdate: (status: Alert["status"]) => void;
  onCreateOrder: () => void;
  creatingOrderAlertIds?: ReadonlySet<string>;
  onSavePrice: (value: string) => void;
  orderMessage: string;
  priceMessage: string;
  stockDaysMedian?: number | null;
  activeTab?: AlertTab;
  onAlertTabChange?: (tab: AlertTab) => void;
  kind?: Alert["kind"] | "";
  onAlertKindChange?: (kind: Alert["kind"] | "") => void;
  loaded?: boolean;
  listView?: "all" | "purchase-now";
  referencesLoaded?: boolean;
  salesColumnsEnabled?: boolean;
};
const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b),
    middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};
export function AlertsPresentation({
  rows,
  products,
  stores,
  selected,
  detailAlert,
  summary,
  onSelect,
  onUpdate,
  onCreateOrder,
  creatingOrderAlertIds = new Set(),
  onSavePrice,
  orderMessage,
  priceMessage,
  stockDaysMedian,
  activeTab,
  onAlertTabChange,
  kind = "",
  onAlertKindChange,
  loaded = true,
  listView = "all",
  referencesLoaded = true,
  salesColumnsEnabled = false,
}: AlertsPresentationProps) {
  const productById = new Map(products.map((p) => [p.id, p])),
    storeById = new Map(stores.map((s) => [s.id, s])),
    rate = (value: number | null) =>
      value === null ? "データなし" : `${Math.round(value * 100)}%`;
  const activeKinds = activeTab
    ? alertTabKinds[activeTab]
    : (Object.keys(alertKindMeta) as Alert["kind"][]);
  const kinds = activeKinds;
  const [routeKind, setRouteKind] = useState<Alert["kind"] | "">(() => {
    const value = new URLSearchParams(location.hash.split("?")[1] ?? "").get(
      "kind",
    );
    return value as Alert["kind"] | "";
  });
  useEffect(() => {
    if (activeTab) return;
    const syncKind = () =>
      setRouteKind(
        new URLSearchParams(location.hash.split("?")[1] ?? "").get("kind") as
          | Alert["kind"]
          | "",
      );
    addEventListener("hashchange", syncKind);
    return () => removeEventListener("hashchange", syncKind);
  }, [activeTab]);
  const selectedKindValue = activeTab ? kind : routeKind;
  const selectedKind = kinds.includes(selectedKindValue as Alert["kind"])
    ? selectedKindValue
    : "";
  const purchaseNowRows = selectPurchaseNowAlerts(
    rows.map((row) => ({ ...row, stockDays: row.stockDays ?? null })),
  );
  const listRows =
    listView === "purchase-now" && activeTab === "procurement"
      ? purchaseNowRows
      : rows;
  const visibleRows = listRows.filter((row) => activeKinds.includes(row.kind));
  const filtered = visibleRows.filter(
    (row) => !selectedKind || row.kind === selectedKind,
  );
  const detailSelected =
    (detailAlert ?? selected) &&
    filtered.some((row) => row.id === (detailAlert ?? selected)?.id)
      ? detailAlert ?? selected
      : undefined;
  const ordered = [...filtered].sort((a, b) => {
    if (a.status !== b.status) return a.status === "対応済み" ? 1 : -1;
    const severity = {
      "shortage-risk": 5,
      "reorder-point-breach": 4,
      "return-deadline": 3,
      "price-drift": 2,
      stagnation: 1,
    };
    return severity[b.kind] - severity[a.kind];
  });
  return (
    <Page title="アラート">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {[
          [
            "未対応アラート件数",
            rows.filter((x) => x.status === "未対応").length,
          ],
          [
            "在庫日数の中央値",
            days(
              stockDaysMedian !== undefined
                ? stockDaysMedian
                : median(
                    products
                      .map((p) =>
                        p.averageDailySales && p.averageDailySales > 0
                          ? (p.stock ?? 0) / p.averageDailySales
                          : null,
                      )
                      .filter((v): v is number => v !== null),
                  ),
            ),
          ],
          ["消化率", rate(summary.sellThroughRate)],
          [
            "交差比率",
            summary.crossRatio === null
              ? "データなし"
              : `${summary.crossRatio.toFixed(2)}倍`,
          ],
          ["欠品率", rate(summary.stockoutRate ?? null)],
        ].map(([label, value]) => (
          <Panel key={String(label)}>
            <div className="text-sm text-muted-foreground">{label}</div>
            <div className="mt-2 text-2xl font-semibold">
              {loaded ? value : <LoadingPlaceholder />}
            </div>
          </Panel>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        原価の無い品目{" "}
        {loaded ? (
          summary.productsWithoutCostCount.toLocaleString("ja-JP")
        ) : (
          <LoadingPlaceholder />
        )}{" "}
        件は金額に含めていません
      </p>
      <Panel>
        {activeTab && (
          <div
            role="tablist"
            className="mb-3 flex flex-wrap gap-1 border-b border-border"
          >
            {alertTabs.map((item) => (
              <button
                key={item}
                role="tab"
                aria-selected={activeTab === item}
                onClick={() => onAlertTabChange?.(item)}
                className={`rounded-t px-3 py-2 text-sm hover:bg-accent ${activeTab === item ? "bg-accent font-medium" : ""}`}
              >
                {alertTabLabel(item)}
                {loaded ? (
                  activeTab === "procurement" &&
                  item === "procurement" &&
                  listView === "purchase-now" ? (
                    purchaseNowRows.length
                  ) : (
                    countAlertsByTab(rows)[item]
                  )
                ) : (
                  <LoadingPlaceholder />
                )}
              </button>
            ))}
          </div>
        )}
        <div className="mb-3 flex flex-wrap gap-2">
          {kinds.map((item) => (
            <Button
              key={item}
              variant={selectedKind === item ? "default" : "secondary"}
              onClick={() =>
                (onAlertKindChange ?? ((nextKind) => {
                  setRouteKind(nextKind);
                  const params = new URLSearchParams(
                    location.hash.split("?")[1] ?? "",
                  );
                  if (nextKind) params.set("kind", nextKind);
                  else params.delete("kind");
                  history.replaceState(
                    {},
                    "",
                    `${location.pathname}${nextKind ? `?kind=${encodeURIComponent(nextKind)}` : ""}#/alerts?${params}`,
                  );
                }))(
                  activeKinds.includes(item)
                    ? selectedKind === item
                      ? ""
                      : item
                    : "",
                )
              }
              aria-label={
                loaded
                  ? `${alertKindMeta[item].label} ${rows.filter((row) => row.kind === item).length}`
                  : alertKindMeta[item].label
              }
            >
              {alertKindMeta[item].label}{" "}
              {loaded ? (
                visibleRows.filter((row) => row.kind === item).length
              ) : (
                <LoadingPlaceholder />
              )}
            </Button>
          ))}
        </div>
        {loaded ? (
          <>
        <div className={`hidden ${salesColumnsEnabled ? "grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_80px_100px_70px_70px_90px_90px_70px]" : "grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_80px_70px_70px_90px_90px_70px]"} gap-2 border-b border-border pb-2 text-sm font-medium md:grid`}>
          <span>商品・店舗</span>
          <span>種類</span>
          <span role="columnheader">在庫日数</span>
          {salesColumnsEnabled && <span role="columnheader">直近4週販売数</span>}
          <span role="columnheader">返品期限</span>
          <span role="columnheader">価格</span>
          <span role="columnheader">仕入れ額</span>
          <span role="columnheader">利益額</span>
          <span role="columnheader">状態</span>
        </div>
        {ordered.map((alert) => {
          const product = productById.get(alert.productId);
          const recentSales = alert.recent4WeeksSales ?? product?.recent4WeeksSales ?? 0;
          const previousSales = alert.previous4WeeksSales ?? product?.previous4WeeksSales ?? 0;
          const salesDifference = recentSales - previousSales;
          return (
          <button
            key={alert.id}
            onClick={() => onSelect(alert)}
            className={`grid w-full min-w-0 gap-2 border-b border-border py-3 text-left ${salesColumnsEnabled ? "md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_80px_100px_70px_70px_90px_90px_70px]" : "md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_80px_70px_70px_90px_90px_70px]"} md:items-center ${alert.status === "対応済み" ? "text-muted-foreground opacity-60" : ""}`}
          >
            <span className="min-w-0">
              <strong className="block break-words">
                {referencesLoaded ? (
                  (productById.get(alert.productId)?.name ?? alert.productId)
                ) : (
                  <LoadingPlaceholder />
                )}
              </strong>
              <small className="block break-words text-muted-foreground">
                {referencesLoaded ? (
                  <>
                    {productById.get(alert.productId)?.jan ?? ""} ・{" "}
                    {storeById.get(alert.storeId)?.name ?? alert.storeId}
                  </>
                ) : (
                  <LoadingPlaceholder />
                )}
              </small>
            </span>
            <span>
              <AlertKindBadge
                kind={alert.kind}
                handled={alert.status === "対応済み"}
              />
            </span>
            <span>
              <small className="mr-1 text-muted-foreground md:hidden">
                {alert.kind === "return-deadline" ? "" : "在庫日数"}
              </small>
              {alert.kind === "return-deadline"
                ? `期限まで ${days(alert.stockDays ?? null)}`
                : days(alert.stockDays ?? null)}
            </span>
            {salesColumnsEnabled && (
            <span>
              <small className="mr-1 text-muted-foreground md:hidden">直近4週販売数</small>
              <span>{recentSales}</span> <span className="text-sm text-muted-foreground">{salesDifference > 0 ? `+${salesDifference}` : salesDifference}</span>
            </span>
            )}
            <span>
              <small className="mr-1 text-muted-foreground md:hidden">
                期限
              </small>
              {alert.returnDeadline ?? "－"}
            </span>
            <span>
              <small className="mr-1 text-muted-foreground md:hidden">価格</small>
              {formatYen(alert.price ?? null)}
            </span>
            <span>
              <small className="mr-1 text-muted-foreground md:hidden">仕入れ額</small>
              {formatYen(alert.purchaseAmount ?? null)}
            </span>
            <span>
              <small className="mr-1 text-muted-foreground md:hidden">利益額</small>
              {formatYen(alert.profitAmount ?? null)}
            </span>
            <span className="text-muted-foreground">
              <Badge className="text-muted-foreground">{alert.status}</Badge>
            </span>
          </button>
          );
        })}
          </>
        ) : (
          <Skeleton role="status" className="min-h-24 animate-pulse rounded-md bg-muted">
            読み込み中
          </Skeleton>
        )}
      </Panel>
      <Panel>
        <h3 className="mb-4 font-semibold">
          {selected
            ? productById.get(selected.productId)?.name ?? "アラート詳細"
            : "アラート詳細"}
        </h3>
        {detailSelected && (
          <div className="space-y-3">
            <AlertKindBadge kind={detailSelected.kind} />
            <p>
              売価{" "}
              {productById.get(detailSelected.productId)
                ? yen(productById.get(detailSelected.productId)!.price)
                : "－"}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => onUpdate("対応中")}>対応中にする</Button>
              <Button variant="secondary" onClick={() => onUpdate("対応済み")}>
                対応済みにする
              </Button>
            </div>
            {["shortage-risk", "reorder-point-breach"].includes(
              detailSelected.kind,
            ) && (
              <Button
                disabled={creatingOrderAlertIds.has(detailSelected.id)}
                className="disabled:opacity-50"
                onClick={onCreateOrder}
              >
                発注を作成
              </Button>
            )}
            {orderMessage && <p role="status">{orderMessage}</p>}
            <p>
              返品可否{" "}
              <Badge variant="secondary">
                {detailSelected.returnable ? "返品可" : "返品不可"}
              </Badge>
            </p>
            {detailSelected.kind === "price-drift" && (
              <div className="flex items-end gap-2">
                <Input
                  className="min-w-0 flex-1"
                  aria-label="新しい売価"
                  placeholder="新しい売価"
                  inputMode="numeric"
                />
                <Button
                  className="min-w-max whitespace-nowrap"
                  onClick={() =>
                    onSavePrice(
                      (
                        document.querySelector(
                          "input[aria-label='新しい売価']",
                        ) as HTMLInputElement
                      )?.value ?? "",
                    )
                  }
                >
                  売価を保存
                </Button>
              </div>
            )}
            {priceMessage && <p role="status">{priceMessage}</p>}
          </div>
        )}
      </Panel>
      {detailSelected?.reorderBreakdown && <ReorderPointBreakdown breakdown={detailSelected.reorderBreakdown} />}
      {!!detailSelected?.stockCounts?.length && <StockCountList stockCounts={detailSelected.stockCounts} />}
    </Page>
  );
}
export default AlertsPresentation;
