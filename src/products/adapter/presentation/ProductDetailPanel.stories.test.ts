import { describe, expect, it } from "vitest";
import * as stories from "./ProductDetailPanel.stories";

describe("ProductDetailPanel stories", () => {
  it("loads household and commercial detail states without an API server", () => {
    expect(stories).toEqual(
      expect.objectContaining({
        Household: expect.anything(),
        Commercial: expect.anything(),
      }),
    );
  });
});
