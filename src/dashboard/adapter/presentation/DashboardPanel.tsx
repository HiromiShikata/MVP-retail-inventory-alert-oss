import type { DashboardView, AlertView } from "../../../api/client";
import { Button } from "../../../components/ui/button";
import { Card } from "../../../components/ui/card";
import { formatYen } from "../../../lib/money";


export function SummaryCard({
  title,
  count,
  unit,
  amountLabel,
  amount,
}: {
  title: string;
  count: number;
  unit: string;
  amountLabel: string;
  amount: number | null;
}) {
  return (
    <Card className="space-y-1 p-3">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      <p className="text-xl font-semibold md:text-2xl">
        {count.toLocaleString("ja-JP")}
        <span className="ml-1 text-sm font-normal">{unit}</span>
      </p>
      <p className="text-xs">
        {amountLabel} {formatYen(amount)}
      </p>
    </Card>
  );
}

export function PurchaseRow({
  alert,
  onCreateOrder,
  isCreatingOrder,
}: {
  alert: AlertView;
  onCreateOrder: (alertId: string) => void;
  isCreatingOrder: boolean;
}) {
  return (
    <li className="grid gap-2 border-b border-border py-3 md:grid-cols-[minmax(0,2fr)_90px_90px_110px_110px_auto] md:items-center">
      <span className="min-w-0">
        <strong className="block break-words">{alert.productName ?? alert.productId}</strong>
        <small className="block break-words text-muted-foreground">{alert.storeName ?? alert.storeId}</small>
      </span>
      <span className="text-sm">
        在庫日数 {alert.stockDays === null ? "－" : Math.floor(alert.stockDays)}
      </span>
      <span className="text-sm">推奨 {alert.quantity.toLocaleString("ja-JP")}</span>
      <span className="text-sm">仕入れ額 {formatYen(alert.purchaseAmount)}</span>
      <span className="text-sm">利益額 {formatYen(alert.profitAmount)}</span>
      <Button type="button" disabled={isCreatingOrder} className="disabled:opacity-50" onClick={() => onCreateOrder(alert.id)}>
        発注を作る
      </Button>
    </li>
  );
}

export function StagnantRow({ alert }: { alert: AlertView }) {
  return (
    <li className="grid gap-2 border-b border-border py-3 md:grid-cols-[minmax(0,2fr)_90px_130px] md:items-center">
      <span className="min-w-0">
        <strong className="block break-words">{alert.productName ?? alert.productId}</strong>
        <small className="block break-words text-muted-foreground">{alert.storeName ?? alert.storeId}</small>
      </span>
      <span className="text-sm">在庫 {alert.quantity.toLocaleString("ja-JP")}</span>
      <span className="text-sm">在庫金額 {formatYen(alert.stockValueAmount)}</span>
    </li>
  );
}

const dashboardListLimit = 5;

export function DashboardPanel({
  data,
  onCreateOrder,
  creatingOrderAlertIds = new Set(),
}: {
  data: DashboardView;
  onCreateOrder: (alertId: string) => void;
  creatingOrderAlertIds?: ReadonlySet<string>;
}) {
  const { summary } = data;
  const toPurchaseRows = data.toPurchase.slice(0, dashboardListLimit);
  const stagnantRows = data.stagnant.slice(0, dashboardListLimit);
  return (
    <div className="space-y-4">
      <section aria-label="サマリー" className="grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-3">
        <SummaryCard title="在庫" count={summary.stock.productCount} unit="品目" amountLabel="在庫金額" amount={summary.stock.amount} />
        <SummaryCard title="今すぐ仕入れ" count={summary.toPurchase.count} unit="件" amountLabel="仕入れ額" amount={summary.toPurchase.amount} />
        <SummaryCard title="滞留" count={summary.stagnant.count} unit="件" amountLabel="在庫金額" amount={summary.stagnant.amount} />
        <SummaryCard title="売り逃し見込み" count={summary.shortageRisk.count} unit="件" amountLabel="見込み利益" amount={summary.shortageRisk.profitAmount} />
      </section>
      <p className="text-sm text-muted-foreground">
        原価の無い品目 {summary.productsWithoutCostCount.toLocaleString("ja-JP")} 件は金額に含めていません
      </p>
      <section aria-label="今日やること" className="space-y-2">
        <h2 className="text-base font-semibold">今日やること（今すぐ仕入れ）</h2>
        <ul>
          {toPurchaseRows.map((alert) => (
            <PurchaseRow key={alert.id} alert={alert} onCreateOrder={onCreateOrder} isCreatingOrder={creatingOrderAlertIds.has(alert.id)} />
          ))}
        </ul>
        {data.toPurchase.length > dashboardListLimit && (
          <a className="text-sm underline" href="#/alerts?tab=procurement&view=purchase-now">
            仕入れアラートをすべて見る（{data.toPurchase.length.toLocaleString("ja-JP")} 件）
          </a>
        )}
      </section>
      <section aria-label="滞留" className="space-y-2">
        <h2 className="text-base font-semibold">滞留（在庫金額の大きい順）</h2>
        <ul>
          {stagnantRows.map((alert) => (
            <StagnantRow key={alert.id} alert={alert} />
          ))}
        </ul>
        {data.stagnant.length > dashboardListLimit && (
          <a className="text-sm underline" href="#/alerts?tab=inventory">
            在庫アラートをすべて見る（{data.stagnant.length.toLocaleString("ja-JP")} 件）
          </a>
        )}
      </section>
    </div>
  );
}
