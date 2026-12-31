import { describe, expect, it } from "vitest";
import * as stories from "./TimePointSelect.stories";

describe("TimePointSelect stories", () => {
  it("exports the default, latest and chosen-month states", () => {
    expect(stories).toEqual(
      expect.objectContaining({
        Default: expect.anything(),
        Latest: expect.anything(),
        ChosenMonth: expect.anything(),
      }),
    );
  });
});
