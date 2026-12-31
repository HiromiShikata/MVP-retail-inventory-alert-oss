import { describe, expect, it } from "vitest";
import * as stories from "./OutlookTable.stories";

describe("OutlookTable stories", () => {
  it("loads household and commercial time-point states without an API server", () => {
    expect(stories).toEqual(
      expect.objectContaining({
        Household: expect.anything(),
        Commercial: expect.anything(),
      }),
    );
  });
});
