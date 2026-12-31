import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => ({ me: vi.fn(), stores: vi.fn().mockResolvedValue([]) }));
vi.mock("../../../api/client", () => ({ api: apiMock }));
vi.mock("../../../api/timePoint", () => ({ setSelectedAsOf: vi.fn() }));
vi.mock("../../../dashboard", () => ({ default: () => <div>dashboard-screen</div> }));
vi.mock("../../../alerts", () => ({ default: () => <div>alerts-screen</div> }));
vi.mock("../../../inventory", () => ({ default: () => <div>inventory-screen</div> }));
vi.mock("../../../products", () => ({ default: (props: { demandForecastEnabled?: boolean }) => <div data-testid="products-screen">{String(props.demandForecastEnabled)}</div> }));
vi.mock("../../../stores", () => ({ default: () => <div>stores-screen</div> }));
vi.mock("../../../orders", () => ({ default: () => <div>orders-screen</div> }));
vi.mock("../../../vouchers", () => ({ default: () => <div>vouchers-screen</div> }));
vi.mock("../../../import", () => ({ default: () => <div>import-screen</div> }));
vi.mock("../../../org", () => ({ default: () => <div>org-screen</div> }));
vi.mock("../../../users", () => ({ default: () => <div>users-screen</div> }));

import { App } from "../../../App";

const user = (demandForecastEnabled: boolean) => ({
  userId: "user-1", displayName: "利用者", permissions: [], roleId: "staff",
  tenantId: "tenant-1", tenantName: "株式会社サンプル", demandForecastEnabled,
});

afterEach(() => {
  window.location.hash = "";
  apiMock.me.mockReset();
  apiMock.stores.mockResolvedValue([]);
});

describe("demand forecast flag channel", () => {
  it.each([
    { enabled: false, expected: "false" },
    { enabled: true, expected: "true" },
  ])("passes demandForecastEnabled=$enabled from auth to the products screen", async ({ enabled, expected }) => {
    apiMock.me.mockResolvedValueOnce(user(enabled));
    window.location.hash = "#/products";
    render(<App />);
    await act(async () => {});
    expect(screen.getByTestId("products-screen")).toHaveTextContent(expected);
  });
});
