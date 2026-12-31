export type AlertKind =
  | "shortage-risk"
  | "reorder-point-breach"
  | "stagnation"
  | "return-deadline"
  | "price-drift";

export interface AlertSnapshot {
  onHand: number;
  dailySales: number;
  leadTimeDays: number;
  reorderPoint: number;
  turnoverDays: number;
  categoryBaselineTurnoverDays: number;
  consignment: boolean;
  returnDeadline: string | null;
  asOfDate: string;
  isUsed: boolean;
  resalePrice: number | null;
  marketPrice: number | null;
}

export const deriveAlertKinds = (snapshot: AlertSnapshot): AlertKind[] => {
  const kinds: AlertKind[] = [];
  const days = snapshot.dailySales > 0 ? snapshot.onHand / snapshot.dailySales : null;
  if (days !== null && days < snapshot.leadTimeDays) kinds.push("shortage-risk");
  if (snapshot.onHand < snapshot.reorderPoint) kinds.push("reorder-point-breach");
  if (snapshot.turnoverDays > snapshot.categoryBaselineTurnoverDays) kinds.push("stagnation");
  if (snapshot.consignment && snapshot.returnDeadline) {
    const difference = Date.parse(snapshot.returnDeadline) - Date.parse(snapshot.asOfDate);
    if (difference >= 0 && difference <= 30 * 24 * 60 * 60 * 1000) kinds.push("return-deadline");
  }
  if (
    snapshot.isUsed &&
    snapshot.resalePrice !== null &&
    snapshot.marketPrice !== null &&
    snapshot.marketPrice > 0 &&
    Math.abs(snapshot.resalePrice - snapshot.marketPrice) / snapshot.marketPrice > 0.15
  ) kinds.push("price-drift");
  return kinds;
};
