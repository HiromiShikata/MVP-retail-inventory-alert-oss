import type { AlertKind } from "../../domain/alert";

export type AlertTab = "procurement" | "inventory";

export const alertTabs: readonly AlertTab[] = ["procurement", "inventory"];

export const alertTabKinds: Record<AlertTab, readonly AlertKind[]> = {
  procurement: ["shortage-risk", "reorder-point-breach"],
  inventory: ["stagnation", "return-deadline", "price-drift"],
};

export function alertTabOfKind(kind: AlertKind): AlertTab {
  return alertTabKinds.procurement.includes(kind) ? "procurement" : "inventory";
}

export function parseAlertTab(value: string | null | undefined): AlertTab {
  return value === "inventory" ? "inventory" : "procurement";
}

export function alertTabLabel(tab: AlertTab): string {
  return tab === "procurement" ? "仕入れアラート" : "在庫アラート";
}

export function countAlertsByTab(
  rows: readonly { kind: AlertKind }[],
): Record<AlertTab, number> {
  return rows.reduce(
    (counts, row) => {
      counts[alertTabOfKind(row.kind)] += 1;
      return counts;
    },
    { procurement: 0, inventory: 0 },
  );
}
