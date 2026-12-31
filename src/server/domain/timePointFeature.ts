export const TIME_POINT_FEATURE_ENV_NAME = "TIME_POINT_ENABLED";

export const isTimePointFeatureEnabled = (value: string | undefined): boolean =>
  value === "true";

export const withoutDisabledTimePoint = (
  request: Request,
  enabled: boolean,
): Request => {
  if (enabled) return request;
  const url = new URL(request.url);
  if (!url.searchParams.has("asOf")) return request;
  url.searchParams.delete("asOf");
  return new Request(url, request);
};
