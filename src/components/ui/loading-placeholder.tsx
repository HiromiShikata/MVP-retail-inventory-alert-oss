export function LoadingPlaceholder() {
  return (
    <span
      data-testid="loading-placeholder"
      aria-hidden="true"
      className="inline-block h-[1em] w-12 animate-pulse rounded bg-muted align-middle"
    />
  );
}
