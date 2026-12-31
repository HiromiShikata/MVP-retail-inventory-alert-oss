import { cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Alert, Product, Store } from "../server/domain/types";
import { useAlerts } from "./adapter/repository/useAlerts";
import Alerts from "./index";

const { api, referenceGate } = vi.hoisted(() => {
  const referenceGate = { promise: Promise.resolve() };
  const row: Alert = {
    id: "shortage-1",
    kind: "shortage-risk",
    productId: "product-1",
    storeId: "store-1",
    status: "未対応",
    createdAt: "2026-12-18",
  };
  const summary = { sellThroughRate: 0.5, crossRatio: 1.5, productsWithoutCostCount: 0 };
  const products: Product[] = [];
  const stores: Store[] = [];
  const api = {
    alerts: vi.fn(async () => [row]),
    alertSummary: vi.fn(async () => summary),
    products: vi.fn(async () => {
      await referenceGate.promise;
      return products;
    }),
    stores: vi.fn(async () => {
      await referenceGate.promise;
      return stores;
    }),
  };
  return { api, referenceGate };
});

vi.mock("../api/client", () => ({ api }));

afterEach(() => {
  vi.clearAllMocks();
});

describe("useAlerts counts do not wait for the reference lists", () => {
  it("has the counts loaded with the alert rows while products and stores are still pending", async () => {
    let releaseReference = (): void => {};
    referenceGate.promise = new Promise<void>((resolve) => {
      releaseReference = resolve;
    });

    const { result } = renderHook(() => useAlerts(""));

    await waitFor(() => expect(result.current.countsLoaded).toBe(true));
    expect(result.current.loaded).toBe(false);
    expect(result.current.rows).toHaveLength(1);
    expect(result.current.summary.productsWithoutCostCount).toBe(0);
    expect(result.current.products).toHaveLength(0);

    releaseReference();
    await waitFor(() => expect(api.products).toHaveBeenCalledTimes(1));
  });

  it("reports a load failure when products fail even though the counts loaded", async () => {
    api.products.mockRejectedValueOnce(new Error("products failed"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { result } = renderHook(() => useAlerts(""));

    await waitFor(() => expect(result.current.loadFailed).toBe(true));
    expect(result.current.countsLoaded).toBe(true);
  });
});

describe("alerts container while the product and store lists are pending", () => {
  it("shows loading placeholders instead of IDs for row names until the lists load", async () => {
    window.history.replaceState({}, "", "/#/alerts?tab=procurement");
    let releaseReference = (): void => {};
    referenceGate.promise = new Promise<void>((resolve) => {
      releaseReference = resolve;
    });

    render(<Alerts />);

    await waitFor(() => expect(screen.getAllByTestId("loading-placeholder").length).toBeGreaterThan(0));
    expect(screen.queryByText("product-1")).toBeNull();

    releaseReference();
    await waitFor(() => expect(screen.getByText("product-1")).toBeInTheDocument());
    cleanup();
  });
});
