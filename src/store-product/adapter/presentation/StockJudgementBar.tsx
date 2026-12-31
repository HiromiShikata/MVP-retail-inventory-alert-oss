import type { StoreProductStock } from "../../../domain/storeProductStock";
import { Badge } from "../../../components/ui/badge";
import { Panel } from "../../../components/ui/panel";

export function StockJudgementBar({ stock }: { stock: StoreProductStock }) {
  const max = Math.max(
    stock.stockDays ?? 0,
    stock.leadTime.maxDays ?? 0,
    48,
    1,
  );
  const marker = (value: number | null, label: string, above = false) =>
    value === null ? null : (
      <span
        className="absolute top-0 h-8 border-l border-foreground"
        style={{ left: `${Math.min((value / max) * 100, 100)}%` }}
      >
        <small
          className={`absolute ${above ? "bottom-8" : "top-8"} -translate-x-1/2 whitespace-nowrap text-[10px]`}
        >
          {label} {label === "在庫" ? value.toFixed(1) : value}日
        </small>
      </span>
    );
  return (
    <Panel>
      <div className="mb-5 flex items-center gap-2">
        <h3 className="font-semibold text-primary">在庫日数 × リードタイム</h3>
        {stock.judgement.kind === "judged" && (
          <Badge className="bg-[#e4f2e9] text-[#0f6b3e]">
            {stock.judgement.status}
          </Badge>
        )}
      </div>
      {stock.judgement.kind === "noSales" ? (
        <strong>販売なし</strong>
      ) : stock.judgement.kind === "noLeadTimeSample" ? (
        <strong>実績なし</strong>
      ) : (
        <>
          <div className="relative mx-2 mt-8 h-8 rounded-full bg-muted">
            <div
              className="h-3 rounded-full bg-[#0f6b3e]"
              style={{
                width: `${Math.min(((stock.stockDays ?? 0) / max) * 100, 100)}%`,
              }}
            />
            {marker(stock.leadTime.minDays, "最短")}
            {marker(stock.leadTime.medianDays, "中央値", true)}
            {marker(stock.leadTime.maxDays, "最大")}
            {marker(stock.stockDays, "在庫", true)}
          </div>
          <div className="mt-8 flex justify-between text-xs">
            <span>0日</span>
            <span>{max}日</span>
          </div>
          <div className="mt-3 border-t border-border pt-3 text-sm">
            発注期限 <strong>{stock.judgement.orderDeadline}</strong>
          </div>
        </>
      )}
    </Panel>
  );
}
