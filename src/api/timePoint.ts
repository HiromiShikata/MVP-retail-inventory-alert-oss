let selectedAsOf: string | null = null;

export const setSelectedAsOf = (asOf: string | null): void => {
  selectedAsOf = asOf;
};

export const selectedAsOfForApi = (): string | null => selectedAsOf;
