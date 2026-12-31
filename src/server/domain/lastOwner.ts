export type OwnerChange =
  { kind: "disable" } | { kind: "change-role"; toOwner: boolean };
export type OwnerChangeOutcome =
  { allowed: true } | { allowed: false; reason: "last-owner" };
export const checkOwnerChange = (input: {
  activeOwnerUserIds: readonly string[];
  userId: string;
  change: OwnerChange;
}): OwnerChangeOutcome => {
  const removesOwner = input.change.kind === "disable" || !input.change.toOwner;
  return input.activeOwnerUserIds.length === 1 &&
    input.activeOwnerUserIds[0] === input.userId &&
    removesOwner
    ? { allowed: false, reason: "last-owner" }
    : { allowed: true };
};
