import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const { alerts, products, stores, alertSummary } = vi.hoisted(() => ({
  alerts: vi.fn(),
  products: vi.fn(),
  stores: vi.fn(),
  alertSummary: vi.fn()
}));

vi.mock("../api/client", () => ({ api: { alerts, products, stores, alertSummary } }));

import Alerts from "./index";

describe("alerts container scoped to a store", () => {
  it("asks for the store's summary and shows that store's median stock days", async () => {
    alerts.mockResolvedValue([]);
    products.mockResolvedValue([]);
    stores.mockResolvedValue([{ id: "S-001", name: "店舗", departments: [], stockDaysMedian: 42 }, { id: "S-002", name: "別店舗", departments: [], stockDaysMedian: 7 }]);
    alertSummary.mockResolvedValue({ sellThroughRate: 0.25, crossRatio: 1.5, productsWithoutCostCount: 0 });
    render(<Alerts storeId="S-001" />);
    await waitFor(() => expect(screen.getByText("25%")).toBeTruthy());
    expect(alertSummary).toHaveBeenCalledWith("S-001");
    expect(screen.getByText("42日")).toBeTruthy();
    expect(screen.queryByText("7日")).toBeNull();
  });
});
