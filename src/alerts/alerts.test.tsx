import { describe, expect, it } from "vitest";
import { alertKindMeta } from "./index";

describe("alert kind metadata", () => {
  it("uses the approved tinted token pairs", () => {
    expect(alertKindMeta["shortage-risk"]).toMatchObject({ backgroundToken: "destructive-soft", foregroundToken: "destructive-soft-foreground", iconToken: "destructive-icon" });
    expect(alertKindMeta["reorder-point-breach"]).toMatchObject({ backgroundToken: "warning", foregroundToken: "warning-foreground", iconToken: "warning-icon" });
    expect(alertKindMeta["price-drift"]).toMatchObject({ backgroundToken: "info", foregroundToken: "info-foreground", iconToken: "info-icon" });
  });

  it("gives every alert kind an icon and label", () => {
    for (const meta of Object.values(alertKindMeta)) {
      expect(meta.icon).toBeDefined();
      expect(meta.label).toBeTruthy();
    }
  });
});
