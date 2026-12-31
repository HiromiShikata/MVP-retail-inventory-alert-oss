import type { OutlookMeasure, OutlookUnit } from "../../../server/domain/amountOutlook";
import {
  formatOutlookValue,
  unitLabel,
} from "./AmountOutlookPanel";

export type OutlookTableRow = {
  id: string;
  name: string;
  measure: OutlookMeasure;
  unit: OutlookUnit;
  forecastPeriod: string;
  actualPeriod: string;
  forecast: number;
  actual: number | null;
  asOfActual: number | null;
};

export function OutlookTable({
  rows,
  onSelect,
  asOf,
}: {
  rows: OutlookTableRow[];
  onSelect: (row: OutlookTableRow) => void;
  asOf: string;
}) {
  const asOfPeriod = asOf.slice(0, 7);
  return (
    <div className="w-full overflow-x-auto">
      <table className="w-full table-fixed text-sm">
        <thead>
          <tr className="border-b border-border text-left">
            <th className="w-1/5 py-2 pr-2">商品</th>
            <th className="w-1/5 py-2 pr-2">{asOfPeriod} 実績</th>
            <th className="w-1/5 py-2 pr-2">予測 {rows[0]?.forecastPeriod ?? ""}（当時）</th>
            <th className="w-1/5 py-2 pr-2">実績 {rows[0]?.actualPeriod ?? ""}（その後）</th>
            <th className="w-1/5 py-2">差(%)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const difference =
              row.actual === null || row.forecast === 0
                ? null
                : ((row.actual - row.forecast) / row.forecast) * 100;
            return (
              <tr key={row.id} className="border-b border-border align-top">
                <td className="py-3 pr-2 break-words font-medium">
                  <button
                    type="button"
                    onClick={() => onSelect(row)}
                    className="text-left underline-offset-2 hover:underline"
                  >
                    {row.name}
                  </button>
                </td>
                <td className="py-3 pr-2 break-words">
                  {`${row.asOfActual === null ? "−" : formatOutlookValue(row.asOfActual)} ${unitLabel(row.unit)}`}
                </td>
                <td className="py-3 pr-2 break-words">
                  {formatOutlookValue(row.forecast)}
                </td>
                <td className="py-3 pr-2 break-words">
                  {row.actual === null ? "−" : formatOutlookValue(Math.round(row.actual))}
                </td>
                <td className="py-3 break-words">
                  {difference === null
                    ? "−"
                    : `${difference >= 0 ? "+" : ""}${difference.toFixed(1)}`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
