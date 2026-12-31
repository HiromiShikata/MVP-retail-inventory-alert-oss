import { describe, expect, it } from "vitest";
import type { AlertKind, AlertStatus } from "../server/domain/types";
import { selectPurchaseNowAlerts } from "./purchaseNowAlerts";

type PurchaseNowAlertRow = {
  id: string;
  kind: AlertKind;
  status: AlertStatus;
  productId: string;
  storeId: string;
  stockDays: number | null;
};

const row = (
  id: string,
  overrides: Partial<Omit<PurchaseNowAlertRow, "id">> = {},
): PurchaseNowAlertRow => ({
  id,
  kind: "shortage-risk",
  status: "未対応",
  productId: "P-1",
  storeId: "S-1",
  stockDays: 3,
  ...overrides,
});

describe("selectPurchaseNowAlerts", () => {
  it.each([
    {
      name: "excludes handled statuses",
      input: [
        row("processing", { status: "対応中" }),
        row("done", { status: "対応済み" }),
      ],
      expected: [],
    },
    {
      name: "excludes inventory alert kinds",
      input: [
        row("stagnation", { kind: "stagnation" }),
        row("return", { kind: "return-deadline" }),
        row("price", { kind: "price-drift" }),
      ],
      expected: [],
    },
    {
      name: "keeps a shortage-only store and product",
      input: [row("shortage")],
      expected: ["shortage"],
    },
    {
      name: "keeps a reorder-only store and product",
      input: [row("reorder", { kind: "reorder-point-breach" })],
      expected: ["reorder"],
    },
    {
      name: "prefers shortage risk when both kinds share a store and product",
      input: [
        row("shortage"),
        row("reorder", { kind: "reorder-point-breach", stockDays: 4 }),
      ],
      expected: ["shortage"],
    },
    {
      name: "prefers shortage risk when both kinds share a store and product in reverse order",
      input: [
        row("reorder", { kind: "reorder-point-breach", stockDays: 4 }),
        row("shortage"),
      ],
      expected: ["shortage"],
    },
    {
      name: "keeps the same product in different stores",
      input: [row("store-one"), row("store-two", { storeId: "S-2" })],
      expected: ["store-one", "store-two"],
    },
    {
      name: "sorts by stock days with null last",
      input: [
        row("null", { storeId: "S-3", productId: "P-3", stockDays: null }),
        row("late", { storeId: "S-2", productId: "P-2", stockDays: 8 }),
        row("early", { storeId: "S-1", productId: "P-1", stockDays: 1 }),
      ],
      expected: ["early", "late", "null"],
    },
    {
      name: "returns an empty list for empty input",
      input: [],
      expected: [],
    },
  ])("$name", ({ input, expected }) => {
    expect(selectPurchaseNowAlerts(input).map(({ id }) => id)).toEqual(
      expected,
    );
  });
});
