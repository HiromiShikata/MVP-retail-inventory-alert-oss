import type { Order, Product } from "../../../server/domain/types";
import { Button } from "../../../components/ui/button";
import { LoadingPlaceholder } from "../../../components/ui/loading-placeholder";
import { Page } from "../../../components/ui/page";
import { Panel } from "../../../components/ui/panel";
import { statusBadge, yen } from "../../../components/ui/screen";

export type OrdersPresentationProps = {
  rows: Order[];
  products: Product[];
  selected?: Order;
  onSelect: (order: Order) => void;
  onTransition: (status: Order["status"]) => void;
  loaded?: boolean;
};
const nextStatus = (status: Order["status"]): Order["status"] | null => {
  const next: Record<Order["status"], Order["status"] | null> = {
    提案: "発注済み",
    承認待ち: "発注済み",
    発注済み: "入荷済み",
    入荷済み: null,
  };
  return next[status];
};

export function OrdersPresentation({
  rows,
  products,
  selected,
  onSelect,
  onTransition,
  loaded = true,
}: OrdersPresentationProps) {
  return (
    <Page title="発注">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(300px,1fr)]">
        <Panel>
          {loaded && (
            <div className="hidden grid-cols-[4rem_minmax(0,1fr)_5rem_5rem_4.5rem] gap-2 border-b border-border pb-2 text-sm font-medium md:grid">
              <span>番号</span>
              <span>仕入先</span>
              <span role="columnheader">発注日</span>
              <span>金額</span>
              <span>状態</span>
            </div>
          )}
          {!loaded ? (
            <div className="space-y-3 py-3">
              {[0, 1, 2].map((index) => (
                <LoadingPlaceholder key={index} />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <p className="py-3 text-sm text-muted-foreground">
              発注はありません
            </p>
          ) : (
            rows.map((order) => (
              <button
                key={order.id}
                onClick={() => onSelect(order)}
                className="grid w-full gap-2 border-b border-border py-3 text-left md:grid-cols-[4rem_minmax(0,1fr)_5rem_5rem_4.5rem]"
              >
                <span>{order.displayNumber ?? order.id}</span>
                <span className="before:mr-2 before:text-muted-foreground before:content-['仕入先'] md:before:hidden">
                  {order.supplier}
                </span>
                <span className="whitespace-nowrap before:mr-2 before:text-muted-foreground before:content-['発注日'] md:before:hidden">
                  {order.createdAt.slice(0, 10)}
                </span>
                <span className="whitespace-nowrap before:mr-2 before:text-muted-foreground before:content-['金額'] md:before:hidden">
                  {yen(
                    order.lines.reduce(
                      (total, line) => total + line.quantity * line.unitPrice,
                      0,
                    ),
                  )}
                </span>
                <span className="whitespace-nowrap rounded-full">
                  {statusBadge(order.status)}
                </span>
              </button>
            ))
          )}
        </Panel>
        <Panel>
          {selected && (
            <>
              <h3 className="mb-4 font-semibold">{selected.supplier}</h3>
              {selected.lines.map((line) => (
                <div
                  key={line.productId}
                  className="flex justify-between border-b border-border py-2"
                >
                  <span>
                    {products.find((product) => product.id === line.productId)
                      ?.name ?? line.productId}{" "}
                    × {line.quantity}
                  </span>
                  <span className="whitespace-nowrap">
                    {yen(line.quantity * line.unitPrice)}
                  </span>
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-3 py-3">
                <span className="whitespace-nowrap">次のステップ</span>
                {nextStatus(selected.status) && (
                  <Button
                    className="whitespace-nowrap"
                    onClick={() => onTransition(nextStatus(selected.status)!)}
                  >
                    {nextStatus(selected.status)}
                  </Button>
                )}
                <span className="whitespace-nowrap">現在の状態</span>
                {statusBadge(selected.status)}
              </div>
            </>
          )}
        </Panel>
      </div>
    </Page>
  );
}
export default OrdersPresentation;
