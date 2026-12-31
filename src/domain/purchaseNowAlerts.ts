import type { AlertKind, AlertStatus } from "../server/domain/types";

type PurchaseNowAlert = {
  id: string;
  kind: AlertKind;
  status: AlertStatus;
  productId: string;
  storeId: string;
  stockDays: number | null;
};

export const selectPurchaseNowAlerts = <T extends PurchaseNowAlert>(
  rows: readonly T[],
): T[] => {
  const selected = new Map<string, T>();
  for (const row of rows) {
    if (
      row.status !== "未対応" ||
      !["shortage-risk", "reorder-point-breach"].includes(row.kind)
    )
      continue;
    const key = `${row.storeId}\u0000${row.productId}`;
    const existing = selected.get(key);
    if (
      !existing ||
      (existing.kind === "reorder-point-breach" && row.kind === "shortage-risk")
    )
      selected.set(key, row);
  }
  return [...selected.values()].sort(
    (a, b) =>
      (a.stockDays ?? Number.POSITIVE_INFINITY) -
      (b.stockDays ?? Number.POSITIVE_INFINITY),
  );
};
