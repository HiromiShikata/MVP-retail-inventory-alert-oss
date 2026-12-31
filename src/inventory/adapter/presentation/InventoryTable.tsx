import type { InventoryRow } from "../../../api/client";
import { formatYen } from "../../../lib/money";

export function InventoryTable({ rows }: { rows: InventoryRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="border-b border-border text-left">
            <th className="py-2">店舗</th>
            <th>商品</th>
            <th className="text-right">在庫数</th>
            <th className="text-right">発注残</th>
            <th className="text-right">有効在庫</th>
            <th className="text-right">原価</th>
            <th className="text-right">在庫金額</th>
            <th className="text-right">売り切れまで</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.storeId}|${row.productId}`} className="border-b border-border">
              <td className="py-2">{row.storeName}</td>
              <td>{row.productName}</td>
              <td className="text-right">{row.onHand.toLocaleString("ja-JP")}</td>
              <td className="text-right">{row.onOrder.toLocaleString("ja-JP")}</td>
              <td className="text-right">{row.effectiveStock.toLocaleString("ja-JP")}</td>
              <td className="text-right">{formatYen(row.unitCost)}</td>
              <td className="text-right">{formatYen(row.stockValueAmount)}</td>
              <td className="text-right">
                {row.stockDays === null ? "－" : `${Math.floor(row.stockDays)} 日`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
