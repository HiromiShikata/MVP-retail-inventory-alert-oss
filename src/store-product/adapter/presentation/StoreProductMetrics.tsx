import type { StoreProductStock } from "../../../domain/storeProductStock";
import { Panel } from "../../../components/ui/panel";

const display = (value: number | null, digits = 0) =>
  value === null ? "—" : value.toFixed(digits);
export function StoreProductMetrics({ stock }: { stock: StoreProductStock }) {
  const items: [string, string, string][] = [
    ["在庫", display(stock.onHand), "点"],
    ["入荷待ち", display(stock.inTransit), "点"],
    ["発注残", display(stock.onOrder), "点"],
    ["1日あたり販売 (直近28日)", display(stock.averageDailySales28, 2), "点"],
    ["在庫日数", display(stock.stockDays, 1), "日"],
    ["最古の残り", display(stock.oldestRemainingAgeDays), "日"],
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
      {items.map(([label, number, unit]) => (
        <Panel key={label} className="p-3">
          <small className="text-muted-foreground">{label}</small>
          <strong className="mt-1 block text-2xl">
            {number}
            <span className="ml-1 text-xs font-normal">{unit}</span>
          </strong>
        </Panel>
      ))}
    </div>
  );
}
