import { describe, expect, it } from "vitest";
import { ForbiddenError } from "../domain/errors";
import { importStoreRejectionReason } from "./importStoreRejectionReason";

const storesGetting = (outcome: "missing" | "visible" | "forbidden") => ({
  stores: {
    get: async () => {
      if (outcome === "forbidden") throw new ForbiddenError();
      return outcome === "visible" ? { id: "S-X", name: "X store", departments: [] } : undefined;
    },
  },
});

describe("importStoreRejectionReason", () => {
  it.each([
    { label: "the store cell matches no registered store", outcome: "missing" as const, expected: "店舗が未登録です" },
    { label: "the store is registered and in scope", outcome: "visible" as const, expected: "担当範囲外です" },
    { label: "the store is registered but outside the user's scope", outcome: "forbidden" as const, expected: "担当範囲外です" },
  ])("returns $expected when $label", async ({ outcome, expected }) => {
    expect(await importStoreRejectionReason(storesGetting(outcome) as never, "S-X")).toBe(expected);
  });

  it("rethrows errors other than a scope rejection", async () => {
    const deps = { stores: { get: async () => { throw new Error("database unavailable"); } } };
    await expect(importStoreRejectionReason(deps as never, "S-X")).rejects.toThrow("database unavailable");
  });
});
