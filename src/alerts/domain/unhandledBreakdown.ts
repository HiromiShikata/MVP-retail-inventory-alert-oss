import type { InventoryAlert } from "../../domain/entities";
import { alertRows } from "./alertRows";
import { countByKind } from "./metrics";
export const unhandledBreakdown = (alerts: InventoryAlert[]) => {
  const rows = alertRows(alerts.filter((alert) => alert.status === "未対応"));
  return { total: rows.length, byKind: countByKind(rows) };
};
