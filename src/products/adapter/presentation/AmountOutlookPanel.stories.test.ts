import { describe, expect, it } from "vitest";
import * as stories from "./AmountOutlookPanel.stories";

describe("AmountOutlookPanel stories", () => {
  it("exports the household, commercial and not-yet-available states", () => {
    expect(stories).toEqual(
      expect.objectContaining({
        HouseholdSpendingWithActuals: expect.anything(),
        StoreSalesAmountWithActuals: expect.anything(),
        ActualsNotYetAvailable: expect.anything(),
      }),
    );
  });
});
