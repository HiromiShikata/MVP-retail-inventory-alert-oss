import type { StoreProductStock } from "../../../domain/storeProductStock";
import { Panel } from "../../../components/ui/panel";

export function LeadTimeCard({ stock }: { stock: StoreProductStock }) {
  const values = [
    ["最短", stock.leadTime.minDays],
    ["中央値", stock.leadTime.medianDays],
    ["最大", stock.leadTime.maxDays],
  ];
  return (
    <Panel>
      <h3 className="mb-3 font-semibold text-primary">
        リードタイム（発注→納品）
      </h3>
      {stock.leadTime.sampleCount === 0 ? (
        <strong>実績なし</strong>
      ) : (
        <div className="grid grid-cols-4 gap-2">
          {values.map(([label, value]) => (
            <div key={label} className="rounded bg-muted p-3">
              <small>{label}</small>
              <strong className="mt-1 block">
                {value} <span className="text-xs font-normal">日</span>
              </strong>
            </div>
          ))}
          <div className="rounded bg-muted p-3">
            <small>実績</small>
            <strong className="mt-1 block">
              {stock.leadTime.sampleCount}{" "}
              <span className="text-xs font-normal">件</span>
            </strong>
            <small className="block">直近365日</small>
          </div>
        </div>
      )}
    </Panel>
  );
}
