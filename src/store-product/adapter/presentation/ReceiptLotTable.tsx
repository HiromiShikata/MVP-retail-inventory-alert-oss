import type { StoreProductStock } from "../../../domain/storeProductStock";
import { Panel } from "../../../components/ui/panel";

const dash = (value: string | number | null) => (value === null ? "—" : value);
type ReceiptRow =
  | StoreProductStock["receiptLots"][number]
  | { unknown: true; remainingQuantity: number };
export function ReceiptLotTable({ stock }: { stock: StoreProductStock }) {
  const rows: ReceiptRow[] = [
    ...stock.receiptLots,
    ...(stock.unknownRemainingQuantity > 0
      ? [
          {
            unknown: true as const,
            remainingQuantity: stock.unknownRemainingQuantity,
          },
        ]
      : []),
  ];
  return (
    <Panel>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-semibold text-primary">仕入日別明細</h3>
        <small>新しい順</small>
      </div>
      <div className="hidden overflow-hidden sm:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border">
              <th className="p-2">仕入日</th>
              <th className="p-2">発注日</th>
              <th className="p-2 text-right">リードタイム(日)</th>
              <th className="p-2 text-right">仕入数</th>
              <th className="p-2 text-right">残数</th>
              <th className="p-2 text-right">経過日数</th>
              <th className="p-2">仕入先</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) =>
              "unknown" in row ? (
                <tr key={`unknown-${index}`} className="border-b border-border">
                  <td className="p-2">仕入日不明</td>
                  <td colSpan={3} className="p-2">
                    —
                  </td>
                  <td className="p-2 text-right">{row.remainingQuantity}</td>
                  <td className="p-2 text-right">—</td>
                  <td className="p-2">—</td>
                </tr>
              ) : (
                <ReceiptDesktopRow key={row.receipt.id} row={row} />
              ),
            )}
          </tbody>
        </table>
      </div>
      <div className="space-y-2 sm:hidden">
        {rows.map((row, index) => (
          <ReceiptMobileRow
            key={"unknown" in row ? `unknown-${index}` : row.receipt.id}
            row={row}
          />
        ))}
      </div>
    </Panel>
  );
}
function ReceiptDesktopRow({
  row,
}: {
  row: StoreProductStock["receiptLots"][number];
}) {
  return (
    <tr className="border-b border-border">
      <td className="p-2">{row.receipt.receivedOn}</td>
      <td className="p-2">{dash(row.receipt.orderedOn)}</td>
      <td className="p-2 text-right">{dash(row.leadTimeDays)}</td>
      <td className="p-2 text-right">{row.receipt.quantity}</td>
      <td className="p-2 text-right">{row.remainingQuantity}</td>
      <td className="p-2 text-right">{row.ageDays}</td>
      <td className="p-2">{dash(row.receipt.supplierName)}</td>
    </tr>
  );
}
function ReceiptMobileRow({ row }: { row: ReceiptRow }) {
  if ("unknown" in row)
    return (
      <div className="border-b border-border p-2">
        <div className="flex justify-between">
          <span>仕入日不明</span>
          <strong>{row.remainingQuantity}/—</strong>
        </div>
        <small>発注日 — · LT — · 仕入先 —</small>
      </div>
    );
  return (
    <div className="border-b border-border p-2">
      <div className="flex justify-between">
        <span>{row.receipt.receivedOn}</span>
        <strong>
          {row.remainingQuantity}/{row.receipt.quantity}
        </strong>
        <span className="ml-auto">{row.ageDays}日</span>
      </div>
      <small className="block">
        {row.receipt.orderedOn ?? "—"} · LT {row.leadTimeDays ?? "—"}日 ·{" "}
        {row.receipt.supplierName ?? "—"}
      </small>
    </div>
  );
}
