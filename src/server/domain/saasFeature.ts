export const SAAS_FEATURE_ENV_NAME = "SAAS_ENABLED";

export const isSaasFeatureEnabled = (value: string | undefined): boolean =>
  value === "true";
