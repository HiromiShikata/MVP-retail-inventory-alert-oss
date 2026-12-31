import { describe, expect, it } from "vitest";
import { checkOwnerChange } from "./lastOwner";

describe("owner invariant", () => {
  it.each([
    { activeOwnerUserIds: ["U-1"], userId: "U-1", change: { kind: "disable" } as const, expected: { allowed: false, reason: "last-owner" } },
    { activeOwnerUserIds: ["U-1"], userId: "U-1", change: { kind: "change-role", toOwner: false } as const, expected: { allowed: false, reason: "last-owner" } },
    { activeOwnerUserIds: ["U-1"], userId: "U-1", change: { kind: "change-role", toOwner: true } as const, expected: { allowed: true } },
    { activeOwnerUserIds: ["U-1", "U-2"], userId: "U-1", change: { kind: "disable" } as const, expected: { allowed: true } },
  ])("returns the owner invariant result for $change.kind", testCase => {
    expect(checkOwnerChange(testCase)).toEqual(testCase.expected);
  });
});
