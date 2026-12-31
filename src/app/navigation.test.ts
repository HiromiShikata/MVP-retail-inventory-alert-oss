import { describe, expect, it } from "vitest";
import { NAVIGATION_LABELS } from "./navigation";

describe("NAVIGATION_LABELS", () => {
  it("contains the navigation labels in order", () => {
    expect(NAVIGATION_LABELS).toEqual(["アラート", "商品", "店舗", "発注", "帳票"]);
  });
});
