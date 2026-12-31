import { act, cleanup, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Alert, Product, Store } from "../server/domain/types";
import { AlertsPresentation, alertKindMeta } from "./adapter/presentation";
import { useAlerts } from "./adapter/repository/useAlerts";
import Alerts from "./index";

const { fixtures, gate, api } = vi.hoisted(() => {
  const gate = {
    promise: Promise.resolve(),
    open: () => {},
  };
  const base = { storeId: "store-1", createdAt: "2026-12-18" };
  const rows: Alert[] = [
    { ...base, id: "shortage-1", kind: "shortage-risk", productId: "product-1", status: "未対応" },
    { ...base, id: "shortage-2", kind: "shortage-risk", productId: "product-2", status: "未対応" },
    { ...base, id: "shortage-3", kind: "shortage-risk", productId: "product-3", status: "対応中" },
    { ...base, id: "reorder-1", kind: "reorder-point-breach", productId: "product-4", status: "未対応" },
    { ...base, id: "stagnation-1", kind: "stagnation", productId: "product-5", status: "未対応" },
    { ...base, id: "stagnation-2", kind: "stagnation", productId: "product-6", status: "未対応" },
    { ...base, id: "price-1", kind: "price-drift", productId: "product-7", status: "対応済み" },
  ];
  const products: Product[] = Array.from({ length: 7 }, (_, index) => ({
    id: `product-${index + 1}`,
    name: `product-${index + 1}`,
    code: `code-${index + 1}`,
    jan: `jan-${index + 1}`,
    department: "本",
    condition: "new",
    price: 100,
    leadTimeDays: 1,
    safetyStock: 1,
    targetStock: 2,
  }));
  const summary = { sellThroughRate: 0.5, crossRatio: 1.5, productsWithoutCostCount: 2 };
  const stores: Store[] = [];
  const api = {
    alerts: vi.fn(async () => {
      await gate.promise;
      return rows;
    }),
    products: vi.fn(async () => {
      await gate.promise;
      return products;
    }),
    stores: vi.fn(async () => {
      await gate.promise;
      return stores;
    }),
    alertSummary: vi.fn(async () => {
      await gate.promise;
      return summary;
    }),
    updateAlert: vi.fn(),
    createOrderFromAlert: vi.fn(),
    updateProductPrice: vi.fn(),
  };
  return { fixtures: { rows, products, summary, stores }, gate, api };
});

vi.mock("../api/client", () => ({ api }));

// Counts derived from the fixture above:
// unhandled (未対応) rows: shortage-1, shortage-2, reorder-1, stagnation-1, stagnation-2
const UNHANDLED_COUNT = 5;
// procurement kinds: shortage-1, shortage-2, shortage-3, reorder-1
const PROCUREMENT_COUNT = 4;
// inventory kinds: stagnation-1, stagnation-2, price-1
const INVENTORY_COUNT = 3;

const summaryCardLabels = ["未対応アラート件数", "在庫日数の中央値", "消化率", "交差比率"];
const procurementKinds = ["shortage-risk", "reorder-point-breach"] as const;

const renderPresentation = (
  extra: Partial<ComponentProps<typeof AlertsPresentation>> & { loaded?: boolean } = {},
) =>
  render(
    <AlertsPresentation
      rows={fixtures.rows}
      products={fixtures.products}
      stores={fixtures.stores}
      summary={fixtures.summary}
      onSelect={vi.fn()}
      onUpdate={vi.fn()}
      onCreateOrder={vi.fn()}
      onSavePrice={vi.fn()}
      orderMessage=""
      priceMessage=""
      activeTab="procurement"
      onAlertTabChange={vi.fn()}
      kind=""
      onAlertKindChange={vi.fn()}
      {...extra}
    />,
  );

const cardValue = (label: string): HTMLElement => {
  const value = screen.getByText(label).nextElementSibling;
  if (!(value instanceof HTMLElement)) throw new Error(`no value element for card ${label}`);
  return value;
};

const kindButton = (label: string): HTMLElement => {
  const button = screen
    .getAllByRole("button")
    .find((element) => element.textContent?.startsWith(label));
  if (!button) throw new Error(`no kind button starting with ${label}`);
  return button;
};

const expectLoadingPlaceholdersOnly = () => {
  for (const label of summaryCardLabels) {
    const value = cardValue(label);
    expect(within(value).getByTestId("loading-placeholder")).toBeInTheDocument();
    expect(value.textContent).not.toMatch(/\d/);
    expect(value.textContent).not.toContain("データなし");
  }
  const tabs = screen.getAllByRole("tab");
  expect(tabs).toHaveLength(2);
  for (const tab of tabs) {
    expect(within(tab).getByTestId("loading-placeholder")).toBeInTheDocument();
    expect(tab.textContent).not.toMatch(/\d/);
  }
};

beforeEach(() => {
  gate.promise = new Promise<void>((resolve) => {
    gate.open = resolve;
  });
});

afterEach(() => {
  cleanup();
});

describe("alerts presentation while loaded is false", () => {
  it("pins the loading placeholder rendering until alerts are loaded", () => {
    const view = renderPresentation({ loaded: false });
    const placeholders = screen.getAllByTestId("loading-placeholder");

    expect(placeholders.length).toBeGreaterThan(0);
    expect(new Set(placeholders.map((placeholder) => placeholder.className))).toEqual(
      new Set(["inline-block h-[1em] w-12 animate-pulse rounded bg-muted align-middle"]),
    );

    view.rerender(
      <AlertsPresentation
        rows={fixtures.rows}
        products={fixtures.products}
        stores={fixtures.stores}
        summary={fixtures.summary}
        onSelect={vi.fn()}
        onUpdate={vi.fn()}
        onCreateOrder={vi.fn()}
        onSavePrice={vi.fn()}
        orderMessage=""
        priceMessage=""
        activeTab="procurement"
        onAlertTabChange={vi.fn()}
        kind=""
        onAlertKindChange={vi.fn()}
        loaded
      />,
    );

    expect(screen.queryAllByTestId("loading-placeholder")).toHaveLength(0);
  });

  it.each(summaryCardLabels)(
    "shows a loading placeholder instead of a value in the %s card",
    (label) => {
      renderPresentation({ loaded: false });

      const value = cardValue(label);
      expect(within(value).getByTestId("loading-placeholder")).toBeInTheDocument();
      expect(value.textContent).not.toMatch(/\d/);
      expect(value.textContent).not.toContain("データなし");
    },
  );

  it("shows a loading placeholder instead of a count in each tab", () => {
    renderPresentation({ loaded: false });

    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(2);
    for (const tab of tabs) {
      expect(within(tab).getByTestId("loading-placeholder")).toBeInTheDocument();
      expect(tab.textContent).not.toMatch(/\d/);
    }
  });

  it.each(procurementKinds)(
    "shows a loading placeholder instead of a count for the %s kind",
    (kind) => {
      renderPresentation({ loaded: false });

      const button = kindButton(alertKindMeta[kind].label);
      expect(within(button).getByTestId("loading-placeholder")).toBeInTheDocument();
      expect(button.textContent).not.toMatch(/\d/);
    },
  );
});

describe("alerts presentation once data is loaded", () => {
  it.each([
    { name: "loaded is true", extra: { loaded: true } },
    { name: "loaded is omitted", extra: {} },
  ])("shows the real unhandled count when $name", ({ extra }) => {
    renderPresentation(extra);

    expect(cardValue("未対応アラート件数").textContent).toBe(String(UNHANDLED_COUNT));
    expect(screen.queryAllByTestId("loading-placeholder")).toHaveLength(0);
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      `仕入れアラート${PROCUREMENT_COUNT}`,
      `在庫アラート${INVENTORY_COUNT}`,
    ]);
  });
});

describe("alerts container before and after the API responds", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/#/alerts?tab=procurement");
  });

  it("shows placeholders and no counts until the API responds, then the real counts", async () => {
    render(<Alerts />);

    expectLoadingPlaceholdersOnly();

    gate.open();

    await waitFor(() =>
      expect(cardValue("未対応アラート件数").textContent).toBe(String(UNHANDLED_COUNT)),
    );
    expect(screen.queryAllByTestId("loading-placeholder")).toHaveLength(0);
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      `仕入れアラート${PROCUREMENT_COUNT}`,
      `在庫アラート${INVENTORY_COUNT}`,
    ]);
  });
});

describe("useAlerts loaded flag", () => {
  it("is false until all four API calls resolve, then true", async () => {
    const { result } = renderHook(() => useAlerts(""));

    expect(result.current.loaded).toBe(false);

    await act(async () => {
      gate.open();
    });

    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.rows).toHaveLength(fixtures.rows.length);
  });
});

const nextGate = () => {
  gate.promise = new Promise<void>((resolve) => {
    gate.open = resolve;
  });
};

const LOAD_FAILED_MESSAGE = "アラートを読み込めませんでした。時間をおいて再度開いてください。";
const apiNames = ["alerts", "products", "stores", "alertSummary"] as const;

describe("useAlerts when the store changes", () => {
  it("is not loaded again until the new store's fetch resolves", async () => {
    const { result, rerender } = renderHook(({ storeId }) => useAlerts(storeId), {
      initialProps: { storeId: "S-001" },
    });
    await act(async () => {
      gate.open();
    });
    await waitFor(() => expect(result.current.loaded).toBe(true));

    nextGate();
    rerender({ storeId: "S-002" });
    expect(result.current.loaded).toBe(false);

    await act(async () => {
      gate.open();
    });
    await waitFor(() => expect(result.current.loaded).toBe(true));
  });
});

describe("alerts container when the store changes", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/#/alerts?tab=procurement");
  });

  it("shows placeholders instead of the previous store's values while the new store loads", async () => {
    const { rerender } = render(<Alerts storeId="S-001" />);
    await act(async () => {
      gate.open();
    });
    await waitFor(() => expect(screen.queryAllByTestId("loading-placeholder")).toHaveLength(0));

    nextGate();
    rerender(<Alerts storeId="S-002" />);
    expectLoadingPlaceholdersOnly();

    await act(async () => {
      gate.open();
    });
    await waitFor(() => expect(screen.queryAllByTestId("loading-placeholder")).toHaveLength(0));
  });
});

describe("useAlerts when an API call fails", () => {
  it.each(apiNames)("exposes loadFailed and keeps loaded false when %s rejects", async (name) => {
    api[name].mockImplementationOnce(async () => {
      throw new Error(`${name} failed`);
    });
    const { result } = renderHook(() => useAlerts(""));
    await act(async () => {
      gate.open();
    });
    await waitFor(() => expect(result.current.loadFailed).toBe(true));
    expect(result.current.loaded).toBe(false);
  });
});

describe("alerts container when api.alerts rejects", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/#/alerts?tab=procurement");
  });

  it("renders the load failure message in an alert role", async () => {
    api.alerts.mockImplementationOnce(async () => {
      throw new Error("alerts failed");
    });
    render(<Alerts />);
    await act(async () => {
      gate.open();
    });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(LOAD_FAILED_MESSAGE);
  });
});

describe("alerts container when a later successful load follows a failed store", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/#/alerts?tab=procurement");
  });

  it("removes the load failure message once the failed store loads successfully", async () => {
    api.alerts.mockImplementationOnce(async () => {
      throw new Error("alerts failed");
    });
    const { rerender } = render(<Alerts storeId="store-1" />);
    await act(async () => {
      gate.open();
    });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(LOAD_FAILED_MESSAGE);

    nextGate();
    rerender(<Alerts storeId="store-2" />);
    await act(async () => {
      gate.open();
    });
    await waitFor(() => expect(screen.queryAllByTestId("loading-placeholder")).toHaveLength(0));

    nextGate();
    rerender(<Alerts storeId="store-1" />);
    expectLoadingPlaceholdersOnly();
    await act(async () => {
      gate.open();
    });
    await waitFor(() => expect(screen.queryAllByTestId("loading-placeholder")).toHaveLength(0));
    expect(cardValue("未対応アラート件数").textContent).toBe(String(UNHANDLED_COUNT));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
