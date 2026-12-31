import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => ({
  me: vi.fn().mockResolvedValue({
    userId: "user-1",
    displayName: "利用者",
    permissions: [],
    roleId: "staff",
    tenantId: "tenant-1",
    tenantName: "SAMPLE",
    timePointEnabled: true,
  }),
  stores: vi.fn().mockResolvedValue([]),
  dashboard: vi.fn(() => new Promise(() => undefined)),
}));
const clientMock = vi.hoisted(() => ({ setSelectedAsOf: vi.fn() }));

vi.mock("./api/client", () => ({ api: apiMock }));
vi.mock("./api/timePoint", () => ({
  setSelectedAsOf: clientMock.setSelectedAsOf,
}));
vi.mock("./dashboard", () => ({ default: () => <div>dashboard-screen</div> }));
vi.mock("./alerts", () => ({ default: () => <div>alerts-screen</div> }));
vi.mock("./inventory", () => ({ default: () => <div>inventory-screen</div> }));
vi.mock("./products", () => ({ default: () => <div>products-screen</div> }));
vi.mock("./stores", () => ({ default: () => <div>stores-screen</div> }));
vi.mock("./orders", () => ({ default: () => <div>orders-screen</div> }));
vi.mock("./vouchers", () => ({ default: () => <div>vouchers-screen</div> }));
vi.mock("./import", () => ({ default: () => <div>import-screen</div> }));
vi.mock("./org", () => ({ default: () => <div>org-screen</div> }));
vi.mock("./users", () => ({ default: () => <div>users-screen</div> }));

import { App } from "./App";

beforeEach(() => {
  clientMock.setSelectedAsOf.mockClear();
});

afterEach(() => {
  window.location.hash = "";
});

describe("time point in the header", () => {
  it("defaults to the latest time point and does not send asOf", async () => {
    window.location.hash = "#/products";
    render(<App />);
    await act(async () => {});
    expect((screen.getByLabelText("時点") as HTMLSelectElement).value).toBe("");
    expect(clientMock.setSelectedAsOf).toHaveBeenLastCalledWith(null);
  });

  it("restores the time point from the URL on reload", async () => {
    window.location.hash = "#/products?asOf=2025-06-30";
    render(<App />);
    await act(async () => {});
    expect((screen.getByLabelText("時点") as HTMLSelectElement).value).toBe(
      "2025-06-30",
    );
    expect(clientMock.setSelectedAsOf).toHaveBeenLastCalledWith("2025-06-30");
    expect(screen.getByText("products-screen")).toBeTruthy();
  });

  it("shows a time point from the URL that is not a month-end choice", async () => {
    window.location.hash = "#/products?asOf=2026-12-20";
    render(<App />);
    await act(async () => {});
    const select = screen.getByLabelText("時点") as HTMLSelectElement;
    expect(select.value).toBe("2026-12-20");
    expect(select.selectedOptions[0]?.textContent).toBe("2026-12-20");
  });

  it("writes the chosen time point into the URL and keeps the screen", async () => {
    window.location.hash = "#/products";
    render(<App />);
    await act(async () => {});
    fireEvent.change(screen.getByLabelText("時点"), {
      target: { value: "2025-06-30" },
    });
    expect(window.location.hash).toBe("#/products?asOf=2025-06-30");
    expect(clientMock.setSelectedAsOf).toHaveBeenLastCalledWith("2025-06-30");
  });

  it("returns to the latest time point by removing asOf from the URL", async () => {
    window.location.hash = "#/alerts?asOf=2025-06-30";
    render(<App />);
    await act(async () => {});
    fireEvent.change(screen.getByLabelText("時点"), { target: { value: "" } });
    expect(window.location.hash).toBe("#/alerts");
  });

  it("renders every screen at the selected time point without an unsupported-screen notice", async () => {
    window.location.hash = "#/dashboard?asOf=2025-06-30";
    render(<App />);
    await act(async () => {});
    expect(screen.getByText("dashboard-screen")).toBeTruthy();
    expect(
      screen.queryByText("この画面は選んだ時点に対応していないため", {
        exact: false,
        selector: '[role="status"]',
      }),
    ).toBeNull();
  });

  it("keeps the time point when the menu moves to another screen", async () => {
    window.location.hash = "#/products?asOf=2025-06-30";
    render(<App />);
    await act(async () => {});
    fireEvent.click(screen.getAllByRole("button", { name: "アラート" })[0]!);
    expect(window.location.hash).toBe("#/alerts?asOf=2025-06-30");
  });

  it("hides the time point and ignores asOf in the URL when the feature is off", async () => {
    apiMock.me.mockResolvedValueOnce({
      userId: "user-1",
      displayName: "利用者",
      permissions: [],
      roleId: "staff",
      tenantId: "tenant-1",
      tenantName: "SAMPLE",
      timePointEnabled: false,
    });
    window.location.hash = "#/products?asOf=2025-06-30";
    render(<App />);
    await act(async () => {});
    expect(screen.queryByLabelText("時点")).toBeNull();
    expect(screen.getByText("products-screen")).toBeTruthy();
    expect(clientMock.setSelectedAsOf).toHaveBeenLastCalledWith(null);
  });
});
