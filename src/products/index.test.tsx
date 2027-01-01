import { act, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const { productsRows, presentation, useNetTrendMock, apiMeMock } = vi.hoisted(() => ({
  productsRows: { current: [] as Array<{ id: string; name: string }> },
  presentation: vi.fn(() => null),
  useNetTrendMock: vi.fn(() => ({ status: "loading" as const })),
  apiMeMock: vi.fn(() => Promise.resolve({ permissions: [] })),
}));

vi.mock("./adapter/repository/useProducts", () => ({
  useProducts: () => ({ rows: productsRows.current, setRows: vi.fn() }),
}));
vi.mock("./adapter/repository/useNetTrend", () => ({
  useNetTrend: useNetTrendMock,
}));
vi.mock("./adapter/repository/useAmountOutlook", () => ({
  useAmountOutlookRows: () => [],
  useProductAmountOutlook: () => null,
}));
vi.mock("../api/client", () => ({
  api: {
    me: apiMeMock,
    updateNetTrendTerm: vi.fn(),
    demandForecast: vi.fn().mockResolvedValue({
      trend: { state: "noTerm" },
      forecast: {
        annualDaily: null,
        regularDaily: null,
        correction: { state: "noData" },
        correctedDaily: null,
      },
    }),
  },
}));
vi.mock("./adapter/presentation", () => ({
  default: presentation,
}));

import Products from "./index";

const lastPresentationProps = () =>
  (presentation.mock.calls as unknown as Array<[{ onSelect: (product: { id: string }) => void }]>).at(-1)![0];

describe("products container", () => {
  it("selects the first product and loads its net trend when products arrive", () => {
    const productA = { id: "P-A", name: "Product A" };
    const productB = { id: "P-B", name: "Product B" };
    const { rerender } = render(<Products />);

    productsRows.current = [productA, productB];
    rerender(<Products />);

    expect(useNetTrendMock).toHaveBeenLastCalledWith(productA.id, undefined);
    expect(presentation).toHaveBeenLastCalledWith(
      expect.objectContaining({ selected: productA }),
      undefined,
    );
  });

  it("keeps the selected product out of the URL when the time-point feature is off", () => {
    const productA = { id: "P-A", name: "Product A" };
    const productB = { id: "P-B", name: "Product B" };
    productsRows.current = [productA, productB];
    history.replaceState(null, "", "#/products");

    render(<Products />);
    const props = lastPresentationProps();
    act(() => props.onSelect(productB));

    expect(location.hash).toBe("#/products");
  });

  it("writes the selected product into the URL when the time-point feature is on", () => {
    const productA = { id: "P-A", name: "Product A" };
    const productB = { id: "P-B", name: "Product B" };
    productsRows.current = [productA, productB];
    history.replaceState(null, "", "#/products?asOf=2025-06-30");

    render(<Products timePointEnabled />);
    const props = lastPresentationProps();
    act(() => props.onSelect(productB));

    expect(location.hash).toBe("#/products?asOf=2025-06-30&product=P-B");
  });
});
