export const DEMAND_FORECAST_FEATURE_ENV_NAME = "DEMAND_FORECAST_ENABLED";

export const isDemandForecastFeatureEnabled = (value: string | undefined): boolean =>
  value === "true";
