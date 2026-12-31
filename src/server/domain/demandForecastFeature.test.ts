import { describe, expect, it } from "vitest";
import {
  DEMAND_FORECAST_FEATURE_ENV_NAME,
  isDemandForecastFeatureEnabled,
} from "./demandForecastFeature";

describe("demand forecast feature flag DEMAND_FORECAST_ENABLED", () => {
  it("is named DEMAND_FORECAST_ENABLED", () => {
    expect(DEMAND_FORECAST_FEATURE_ENV_NAME).toBe("DEMAND_FORECAST_ENABLED");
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
    "returns $expected for DEMAND_FORECAST_ENABLED=$value",
    ({ value, expected }) => {
      expect(isDemandForecastFeatureEnabled(value)).toBe(expected);
    },
  );
});
