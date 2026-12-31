import { useState } from "react";
import type { Store } from "../../../server/domain/types";
import { Page } from "../../../components/ui/page";
import { Panel } from "../../../components/ui/panel";
import { days } from "../../../components/ui/screen";
import { Badge } from "../../../components/ui/badge";
import { AlertKindBadge } from "../../../alerts/adapter/presentation";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "../../../components/ui/tabs";
import { buildStoreProductRoute } from "../../../domain/route";

export type StoresPresentationProps = {
  rows: Store[];
  selected?: Store;
  onSelect: (store: Store) => void;
};

export function StoresPresentation({
  rows,
  selected,
  onSelect,
}: StoresPresentationProps) {
  const [expandedId, setExpandedId] = useState<string | undefined>(
    selected?.id,
  );
  const expanded =
    selected?.id === expandedId
      ? selected
      : rows.find((store) => store.id === expandedId);
  const selectStore = (store: Store) => {
    const nextId = expandedId === store.id ? undefined : store.id;
    setExpandedId(nextId);
    onSelect(store);
  };
  return (
    <Page title="店舗">
      <Panel>
        <div className="hidden grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_70px_120px] gap-3 border-b border-border pb-3 text-sm font-medium md:grid">
          <span>店舗名</span>
          <span>部門</span>
          <span>未対応</span>
          <span>売り切れまで</span>
        </div>
        {rows.map((store) => (
          <div key={store.id}>
            <button
              type="button"
              onClick={() => selectStore(store)}
              className="grid w-full gap-2 border-b border-border py-3 text-left md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_70px_120px]"
            >
              <span className="break-words font-medium">{store.name}</span>
              <span className="flex flex-wrap gap-1">
                {store.departments.map((department) => (
                  <span
                    key={department}
                    className="rounded bg-secondary px-2 py-1 text-xs"
                  >
                    {department}
                  </span>
                ))}
              </span>
              <span className="before:mr-2 before:text-muted-foreground before:content-['未対応'] md:before:hidden">
                {store.unhandledAlertCount ?? 0}
              </span>
              <span className="before:mr-2 before:text-muted-foreground before:content-['売り切れまで'] md:before:hidden">
                {days(store.stockDaysMedian)}
              </span>
            </button>
            {expandedId === store.id && expanded && (
              <StoreBreakdown store={expanded} />
            )}
          </div>
        ))}
      </Panel>
    </Page>
  );
}

function StoreBreakdown({ store }: { store: Store }) {
  return (
    <div className="border-b border-border bg-muted/20 p-4">
      <h3 className="mb-4 text-lg font-semibold">{store.name}</h3>
      <Tabs defaultValue="stock">
        <TabsList>
          <TabsTrigger value="stock">在庫</TabsTrigger>
          <TabsTrigger value="alerts">アラート</TabsTrigger>
        </TabsList>
        <TabsContent value="stock">
          <div className="space-y-3">
            {store.departmentDetails?.map((department) => (
              <div
                key={department.key}
                className="flex items-center justify-between gap-3"
              >
                <span>{department.name}</span>
                <span>
                  新品 {days(department.newStockDays)} / 中古{" "}
                  {days(department.usedStockDays)}
                </span>
              </div>
            ))}
          </div>
        </TabsContent>
        <TabsContent value="alerts">
          <div className="hidden grid-cols-[minmax(0,1.5fr)_minmax(120px,1fr)_80px] gap-2 border-b border-border pb-2 text-sm font-medium md:grid">
            <span role="columnheader">商品</span>
            <span role="columnheader">種類</span>
            <span role="columnheader">状態</span>
          </div>
          {store.alerts?.map((alert) => (
            <div
              key={alert.id}
              className="grid min-w-0 gap-2 border-b border-border py-3 md:grid-cols-[minmax(0,1.5fr)_minmax(120px,1fr)_80px] md:items-center"
            >
              <span className="min-w-0">
                <strong className="block break-words">{alert.name}</strong>
                {alert.jan && (
                  <small className="block text-muted-foreground">
                    {alert.jan}
                  </small>
                )}
                {"productId" in alert &&
                  typeof alert.productId === "string" && (
                    <a
                      className="text-primary underline"
                      href={buildStoreProductRoute(store.id, alert.productId)}
                    >
                      店舗在庫
                    </a>
                  )}
              </span>
              <span>
                {alert.kind && (
                  <AlertKindBadge
                    kind={alert.kind}
                    handled={alert.status === "対応済み"}
                  />
                )}
              </span>
              <span>
                {alert.status && (
                  <Badge className="text-muted-foreground">
                    {alert.status}
                  </Badge>
                )}
              </span>
            </div>
          ))}
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default StoresPresentation;
