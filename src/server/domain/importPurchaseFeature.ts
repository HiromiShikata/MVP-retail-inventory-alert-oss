export const IMPORT_PURCHASE_FEATURE_ENV_NAME = "IMPORT_PURCHASE_ENABLED";

export const isImportPurchaseFeatureEnabled = (value: string | undefined): boolean =>
  value === "true";
