import { describe, expect, it } from "vitest";
import { isSaasFeatureEnabled, SAAS_FEATURE_ENV_NAME } from "./saasFeature";

describe("SaaS feature flag SAAS_ENABLED", () => {
  it("is named SAAS_ENABLED", () => {
    expect(SAAS_FEATURE_ENV_NAME).toBe("SAAS_ENABLED");
  });

  it.each([
    { value: undefined, expected: false },
    { value: "", expected: false },
    { value: "false", expected: false },
    { value: "0", expected: false },
    { value: "TRUE", expected: false },
    { value: " true", expected: false },
    { value: "true", expected: true },
  ])(
    "returns $expected for SAAS_ENABLED=$value (default off, on only when exactly \"true\")",
    ({ value, expected }) => {
      expect(isSaasFeatureEnabled(value)).toBe(expected);
    },
  );
});
